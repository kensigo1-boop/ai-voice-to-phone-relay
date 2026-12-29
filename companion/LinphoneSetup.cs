using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;

namespace Asa
{
    // Setup only. The call adapter independently verifies process, history
    // and call identity. A running process alone never authorizes a call.
    internal sealed class LinphoneSetup
    {
        [DllImport("user32.dll")]
        static extern bool IsIconic(IntPtr handle);

        public readonly string Hint;
        readonly string executable;
        public bool CanLaunch { get { return executable != null; } }

        LinphoneSetup(string hint, string path = null)
        {
            Hint = hint;
            executable = path;
        }

        static bool LocalFile(string path)
        {
            if (!File.Exists(path)) return false;
            for (string part = path; part != null; part = Path.GetDirectoryName(part))
                if ((File.GetAttributes(part) & FileAttributes.ReparsePoint) != 0) return false;
            return true;
        }

        public static LinphoneSetup Inspect()
        {
            try
            {
                var paths = new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 }
                    .Select(x => Environment.GetFolderPath(x)).Where(x => !String.IsNullOrEmpty(x))
                    .Select(x => Path.Combine(x, @"Linphone\bin\linphone.exe"))
                    .Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
                int session;
                using (var self = Process.GetCurrentProcess()) session = self.SessionId;
                var all = Process.GetProcessesByName("linphone");
                try
                {
                    var running = all.Where(p => p.SessionId == session).ToArray();
                    if (running.Length > 1) return new LinphoneSetup("Linphoneが複数起動しています。");
                    if (running.Length == 1)
                    {
                        var p = running[0];
                        if (!paths.Contains(p.MainModule.FileName, StringComparer.OrdinalIgnoreCase))
                            return new LinphoneSetup("標準のインストール先と異なるLinphoneを検出しました。");
                        var handle = p.MainWindowHandle;
                        if (handle == IntPtr.Zero || IsIconic(handle))
                            return new LinphoneSetup("Linphoneを最小化せず、本人の連絡先か履歴を開いてください。");
                        return new LinphoneSetup("Linphone 起動中。本人の連絡先か履歴を開き、最小化せずに待機します。");
                    }
                }
                finally { foreach (var process in all) process.Dispose(); }
                var installed = paths.Where(LocalFile).ToArray();
                if (installed.Length == 1)
                    return new LinphoneSetup("Linphone を検出しました。起動後、本人の連絡先か履歴を開いてください。", installed[0]);
                return new LinphoneSetup(installed.Length == 0
                    ? "標準の場所に Linphone がありません。インストール先を確認してください。"
                    : "Linphone が複数あります。使用するものを手動で起動してください。");
            }
            catch (Exception) { return new LinphoneSetup("Linphone の起動状態を確認できません。手動で確認してください。"); }
        }

        // Only reached from an explicit Start Linphone click while disconnected.
        // No URI, arguments, shell, elevation, PATH search or retry.
        public bool TryLaunch()
        {
            if (!CanLaunch || !String.Equals(Inspect().executable, executable, StringComparison.OrdinalIgnoreCase))
                return false;
            try
            {
                using (var p = Process.Start(new ProcessStartInfo(executable)
                {
                    UseShellExecute = false,
                    WorkingDirectory = Path.GetDirectoryName(executable)
                })) return p != null;
            }
            catch (Exception) { return false; }
        }
    }
}
