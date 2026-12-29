using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace Asa
{
    // No string parameters for input from the caller. A job gets a fresh, local-only tag.
    // Neither the reservation ID nor the display name is ever passed to this component.
    internal enum CallEvent
    {
        ARMED, EDITED, READY, CHECK_FAILED, REJECTED, EXPIRED, CANCELLED,
        DIAL_REQUESTED, DIAL_UNCONFIRMED, RINGING, ANSWERED, END_OBSERVED, EARLY_END,
        NO_ANSWER, ANSWER_AT_LIMIT, TIME_LIMIT, MONITOR_LOST, STATE_ERROR, RETRY_QUEUED,
        HANGUP_REQUESTED, HANGUP_CONFIRMED, HANGUP_UNCONFIRMED, HELPER_STOP,
        STATUS_END_CONTROL_MISSING, HANGUP_CONTROL_MISSING, CALL_STILL_VISIBLE, HANGUP_ALREADY_REQUESTED
    }
    internal enum LogIssue { None, Storage, Capacity, Backlog }

    // Tests supply an in-memory implementation. Production always uses the fixed local directory.
    internal interface IDiagnosticFiles
    {
        IEnumerable<string> Names();
        void Remove(string leaf);
        bool Append(string leaf, byte[] line, int maxBytes);
    }

    internal sealed class LocalFiles : IDiagnosticFiles
    {
        internal const string Location = @"%LOCALAPPDATA%\AsaCallLab\Diagnostics";
        static string DirectoryPath()
        {
            string path = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData,
                Environment.SpecialFolderOption.DoNotVerify);
            if (String.IsNullOrEmpty(path) || path.StartsWith(@"\\") ||
                new DriveInfo(Path.GetPathRoot(path)).DriveType != DriveType.Fixed) throw new IOException();
            if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0) throw new IOException();
            foreach (var part in new[] { "AsaCallLab", "Diagnostics" })
            {
                path = Path.Combine(path, part);
                Directory.CreateDirectory(path);
                if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0) throw new IOException();
            }
            return path;
        }
        static string FilePath(string leaf)
        {
            if (!DailyLog.IsOurs(leaf)) throw new IOException();
            string path = Path.Combine(DirectoryPath(), leaf);
            if (File.Exists(path) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                throw new IOException();
            return path;
        }
        public IEnumerable<string> Names()
        {
            foreach (string path in Directory.EnumerateFiles(DirectoryPath(), "asa-v1-*.jsonl"))
                yield return Path.GetFileName(path);
        }
        public void Remove(string leaf) { File.Delete(FilePath(leaf)); }
        public bool Append(string leaf, byte[] line, int maxBytes)
        {
            using (var file = new FileStream(FilePath(leaf), FileMode.Append, FileAccess.Write, FileShare.Read))
            {
                if (file.Length + line.Length > maxBytes) return false;
                file.Write(line, 0, line.Length);
                return true;
            }
        }
    }

    internal sealed class DailyLog
    {
        internal const int MaxBytes = 256 * 1024;
        readonly IDiagnosticFiles files;
        DateTime day = DateTime.MinValue;
        static readonly CultureInfo Inv = CultureInfo.InvariantCulture;
        internal DailyLog(IDiagnosticFiles files) { this.files = files; }
        static bool TryDate(string name, out DateTime date)
        {
            date = DateTime.MinValue;
            return name != null && Regex.IsMatch(name, @"\Aasa-v1-[0-9]{8}\.jsonl\z")
                && DateTime.TryParseExact(name.Substring(7, 8), "yyyyMMdd", Inv, DateTimeStyles.None, out date);
        }
        internal static bool IsOurs(string name) { DateTime date; return TryDate(name, out date); }
        internal bool Write(DateTime utc, byte[] data)
        {
            if (day != utc.Date)
            {
                foreach (string name in files.Names())
                {
                    DateTime date;
                    if (TryDate(name, out date) && (date < utc.Date.AddDays(-2) || date > utc.Date))
                        files.Remove(name);
                }
                day = utc.Date;
            }
            return data == null || files.Append("asa-v1-" + utc.ToString("yyyyMMdd", Inv) + ".jsonl", data, MaxBytes);
        }
    }

    // Best effort: the phone thread never opens a file, waits for a writer, or passes arbitrary text.
    internal sealed class Diagnostics : IDisposable
    {
        sealed class Entry { public DateTime Utc; public byte[] Bytes; }
        readonly DailyLog sink;
        readonly BlockingCollection<Entry> pending = new BlockingCollection<Entry>(128);
        readonly Thread writer;
        volatile LogIssue issue;
        internal LogIssue Issue { get { return issue; } }
        internal Diagnostics(IDiagnosticFiles files, DateTime now)
        {
            sink = new DailyLog(files);
            pending.Add(new Entry { Utc = now }); // prune on opt-in, even if the user makes no reservations
            writer = new Thread(Write) { IsBackground = true, Name = "Asa.Diagnostics" };
            writer.Start();
        }

        internal void Record(long utcMs, Guid tag, CallEvent code, bool dry, int attempt,
            int ring, int limit, bool retry, long elapsed, long sinceDial, long sinceAnswer)
        {
            try
            {
                DateTime utc = DateTimeOffset.FromUnixTimeMilliseconds(utcMs).UtcDateTime;
                string line = String.Format(CultureInfo.InvariantCulture,
                    "{{\"utc\":\"{0:yyyy-MM-ddTHH:mm:ss.fffZ}\",\"job\":\"{1}\",\"event\":\"{2}\",\"mode\":\"{3}\","
                    + "\"attempt\":{4},\"ringSec\":{5},\"limitSec\":{6},\"retry\":{7},"
                    + "\"elapsedMs\":{8},\"sinceDialMs\":{9},\"talkMs\":{10}}}\n",
                    utc, tag.ToString("N").Substring(0, 12), code, dry ? "dry" : "live",
                    attempt, ring, limit, retry ? "true" : "false", Math.Max(0L, elapsed),
                    sinceDial < 0 ? "null" : sinceDial.ToString(CultureInfo.InvariantCulture),
                    sinceAnswer < 0 ? "null" : sinceAnswer.ToString(CultureInfo.InvariantCulture));
                if (!pending.TryAdd(new Entry { Utc = utc, Bytes = Encoding.UTF8.GetBytes(line) }))
                    issue = LogIssue.Backlog;
            }
            catch (Exception) { issue = LogIssue.Storage; }
        }
        void Write()
        {
            foreach (var entry in pending.GetConsumingEnumerable())
            {
                try { if (!sink.Write(entry.Utc, entry.Bytes)) issue = LogIssue.Capacity; }
                catch (Exception) { issue = LogIssue.Storage; }
            }
        }
        public void Dispose()
        {
            pending.CompleteAdding();
            if (!writer.Join(1500)) issue = LogIssue.Backlog;
        }
    }
}
