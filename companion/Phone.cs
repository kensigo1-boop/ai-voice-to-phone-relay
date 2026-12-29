using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;

namespace Asa
{
    // Calls are synchronous. Use one adapter instance per session on a worker thread.
    public interface IPhone
    {
        void Check(string name);
        string Dial(string name, DateTime expiresUtc, Func<bool> cancelled);
        string Status(string name, string handle);
        void Hangup(string name, string handle);
    }

    public sealed partial class Linphone : IPhone
    {
        const string CallTitle = "Linphone - Call with ";
        const string Unknown = "電話の状態を確認できません。Linphoneで通話を確認してください。";
        static readonly int Session = SessionId();
        readonly object sync = new object();
        Ownership active;
        bool unresolved;
        Selection pinned;
        bool invalidated;
        const string Changed = "確認した履歴の行またはLinphoneが変わりました。本人の連絡先を再確認し、補助ツールで接続し直してください。";
        internal const string ContactRequired = "履歴は表示名を照合する予行専用です。実発信には Linphone の Contacts で自分の連絡先の詳細を開き、もう一度「候補を探す」を押してください。";

        public Linphone() { }

        public Linphone(HistoryChoice chosen)
        {
            if (chosen == null) throw new ArgumentNullException("chosen");
            pinned = chosen.Pin;
        }

        // A history snapshot is useful for read-only checks only. A Qt row can
        // be recycled with identical labels, time, position and runtime IDs.
        public sealed class HistoryChoice
        {
            internal readonly Selection Pin;
            readonly string label;
            internal HistoryChoice(Selection pin, string stamp)
            {
                Pin = pin;
                label = String.Format("上から{0}件目　{1}　{2}", pin.Ordinal, stamp, pin.Row.Name);
            }
            public string Name { get { return Pin.Row.Name; } }
            public override string ToString() { return label; }
        }

        // Never accept a window handle supplied by a client. The caller only gets a local token.
        sealed class Ownership
        {
            public string Token = Guid.NewGuid().ToString("N");
            public string Name;
            public int Pid, Hwnd;
            public long Started;
            public int[] RuntimeId;
            public bool EndRequested;
        }

        [DllImport("user32.dll")]
        static extern bool IsWindow(IntPtr hWnd);

        static int SessionId()
        {
            using (var self = Process.GetCurrentProcess()) return self.SessionId;
        }

        sealed class Problem : InvalidOperationException
        {
            public readonly bool MayHaveClosed;
            public Problem(string message, bool mayHaveClosed = false) : base(message) { MayHaveClosed = mayHaveClosed; }
        }

        static T Read<T>(Func<T> action)
        {
            try { return action(); }
            catch (Problem) { throw; }
            catch (Exception) { throw new Problem("Linphoneの画面を読み取れません。画面を開き直して確認してください。"); }
        }

        sealed class Desktop
        {
            public int Pid;
            public long Started;
            public AutomationElement[] Windows;

            public Desktop(Ownership expected = null)
            {
                string[] roots = { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                                   Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86) };
                foreach (var p in Process.GetProcessesByName("linphone"))
                using (p)
                {
                    if (p.SessionId != Session) continue;
                    string path = p.MainModule.FileName;
                    if (!roots.Any(r => r.Length > 0 && String.Equals(path,
                        Path.Combine(r, @"Linphone\bin\linphone.exe"), StringComparison.OrdinalIgnoreCase)))
                        throw new Problem("標準のインストール先と異なるLinphoneを検出しました。");
                    if (Pid != 0) throw new Problem("Linphoneが複数起動しています。");
                    Pid = p.Id;
                    Started = p.StartTime.ToUniversalTime().Ticks;
                }
                if (Pid == 0) throw new Problem("Linphoneを起動して本人の連絡先か履歴を開いてください。");
                if (expected != null && (expected.Pid != Pid || expected.Started != Started))
                    throw new Problem("Linphoneのプロセスが変わりました。終話を確認できません。");
                Windows = AutomationElement.RootElement.FindAll(TreeScope.Children,
                    new PropertyCondition(AutomationElement.ProcessIdProperty, Pid)).Cast<AutomationElement>().ToArray();
            }

            public AutomationElement Main()
            {
                var m = Windows.Where(w => w.Current.Name == "Linphone").ToArray();
                if (m.Length != 1 || m[0].Current.NativeWindowHandle == 0)
                    throw new Problem("Linphoneのメイン画面を1つだけ開いてください。");
                return m[0];
            }

            public AutomationElement[] EnsureIdle(AutomationElement main)
            {
                foreach (var w in Windows)
                {
                    if (w == main) continue;
                    var c = w.Current;
                    if (!c.IsOffscreen || c.Name.StartsWith(CallTitle, StringComparison.OrdinalIgnoreCase) ||
                        c.Name.IndexOf("call", StringComparison.OrdinalIgnoreCase) >= 0)
                        throw new Problem("Linphoneに別の画面か通話があります。通話・着信の有無を確認してください。");
                }
                var buttons = Buttons(main);
                if (buttons.Any(b => CallControl(b.Current.Name)))
                    throw new Problem("着信または通話中の操作ボタンを検出しました。");
                return buttons;
            }
        }

        static readonly HashSet<string> Generic = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "history", "logs", "log", "a contact", "contact", "back", "transfer", "list", "options",
            "settings", "voicemail", "meeting", "details", "view", "statistics", "conference", "a number",
            "again", "forwarding", "recording", "quality", "video", "audio", "someone", "all", "group"
        };

        static bool Valid(string s)
        {
            return !String.IsNullOrWhiteSpace(s) && s.Length <= 80 && s == s.Trim() &&
                !s.Any(c => Char.IsControl(c) || Char.GetUnicodeCategory(c) == System.Globalization.UnicodeCategory.Format) &&
                !Generic.Contains(s);
        }

        static bool CallControl(string label)
        {
            return label == "End call" || label == "Pause call" || label == "Resume call" ||
                   label == "Accept call" || label == "Decline call" || label == "Answer call";
        }

        static AutomationElement[] Buttons(AutomationElement window)
        {
            int pid = window.Current.ProcessId;
            return window.FindAll(TreeScope.Descendants, new PropertyCondition(
                AutomationElement.ControlTypeProperty, ControlType.Button)).Cast<AutomationElement>()
                .Where(b => b.Current.ProcessId == pid && !b.Current.IsOffscreen).ToArray();
        }

        static InvokePattern Invoker(AutomationElement button)
        {
            object pattern;
            return button.Current.IsEnabled && !button.Current.IsOffscreen &&
                button.TryGetCurrentPattern(InvokePattern.Pattern, out pattern) ? pattern as InvokePattern : null;
        }

        sealed class Row
        {
            public string Name;
            public AutomationElement Button;
        }

        // Qt renumbers its types on different builds. Match the control hierarchy, never the suffix.
        static bool InCallHistory(AutomationElement button)
        {
            string id = "." + button.Current.AutomationId;
            int list = id.IndexOf(".CallHistoryListView_QMLTYPE_", StringComparison.Ordinal);
            return list >= 0 && id.IndexOf(".BigButton_QMLTYPE_", list, StringComparison.Ordinal) > list;
        }

        static Row[] Rows(Desktop desk)
        {
            var main = desk.Main();
            var buttons = desk.EnsureIdle(main);
            if (main.Current.IsOffscreen || !main.Current.IsEnabled)
                throw new Problem("Linphoneを最小化せず、本人の連絡先か履歴を開いてください。");
            return buttons.Select(b => new Row { Name = b.Current.Name, Button = b })
                .Where(r => r.Name.StartsWith("Call ", StringComparison.Ordinal))
                .Where(r => InCallHistory(r.Button))
                .Select(r => new Row { Name = r.Name.Substring(5), Button = r.Button })
                .Where(r => Valid(r.Name)).ToArray();
        }

        // Local name selection only. Never log or transmit this list.
        public static string[] Contacts()
        {
            return Read(() => Rows(new Desktop()).Where(r => Invoker(r.Button) != null)
                .Select(r => r.Name).Distinct(StringComparer.Ordinal).ToArray());
        }

        static string Key(string name) { return name.Normalize(NormalizationForm.FormKC).ToUpperInvariant(); }

        // These values stay in memory for this local session. Never include them in diagnostics or HTTP responses.
        internal sealed class Evidence
        {
            internal string Name, ButtonId, ItemId, ItemName, ItemHelp;
            internal bool Adjacent, Selectable, Selected, Sip, At;
            internal System.Windows.Rect ButtonBounds, ItemBounds;

            internal bool SameRow(Evidence other)
            {
                return Name == other.Name && ButtonId == other.ButtonId && ItemId == other.ItemId &&
                    ItemName == other.ItemName && ItemHelp == other.ItemHelp;
            }
        }

        internal sealed class Selection
        {
            internal int Pid;
            internal long Started;
            internal Evidence Row;
            internal bool Multiple;
            internal int Ordinal; // positive only for explicit, local panel selections
        }

        static string RuntimeKey(AutomationElement element)
        {
            int[] id = element.GetRuntimeId();
            return id == null || id.Length == 0 ? null : String.Join(".", id);
        }

        static bool LabelContains(string text, string name)
        {
            if (String.IsNullOrWhiteSpace(text) || !Valid(name)) return false;
            for (int i = text.IndexOf(name, StringComparison.Ordinal); i >= 0;
                i = text.IndexOf(name, i + 1, StringComparison.Ordinal))
            {
                int end = i + name.Length;
                if ((i == 0 || Delimiter(text[i - 1])) && (end == text.Length || Delimiter(text[end])))
                    return true;
            }
            return false;
        }

        static bool Delimiter(char c)
        {
            return Char.IsWhiteSpace(c) || "|,;:()[]<>、。：「」".IndexOf(c) >= 0;
        }

        internal static bool Aligned(System.Windows.Rect button, System.Windows.Rect item)
        {
            if (button.IsEmpty || item.IsEmpty || button.Width <= 0 || button.Height <= 0 ||
                item.Width <= 0 || item.Height <= 0) return false;
            double min = Math.Min(button.Height, item.Height);
            double gap = Math.Abs((button.Top + button.Bottom - item.Top - item.Bottom) / 2);
            double overlap = Math.Min(button.Bottom, item.Bottom) - Math.Max(button.Top, item.Top);
            return !Double.IsInfinity(min) && gap <= Math.Max(1, min * 0.4) && overlap >= min * 0.8;
        }

        static Evidence Describe(Row row, bool duplicate, bool diagnostic)
        {
            var b = row.Button;
            var info = new Evidence { Name = row.Name, ButtonId = RuntimeKey(b) };
            if (!duplicate) return info;
            info.ButtonBounds = b.Current.BoundingRectangle;
            var walker = TreeWalker.ControlViewWalker;
            var item = walker.GetNextSibling(b);
            if (item == null || item.Current.ProcessId != b.Current.ProcessId ||
                item.Current.ControlType != ControlType.ListItem || item.Current.IsOffscreen) return info;
            var prev = walker.GetPreviousSibling(item);
            info.Adjacent = prev != null && RuntimeKey(prev) == info.ButtonId;
            info.ItemBounds = item.Current.BoundingRectangle;
            info.ItemId = RuntimeKey(item);
            info.ItemName = item.Current.Name;
            info.ItemHelp = item.Current.HelpText;
            object pattern;
            if (item.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pattern))
            {
                info.Selectable = true;
                info.Selected = ((SelectionItemPattern)pattern).Current.IsSelected;
            }
            if (diagnostic)
                foreach (AutomationElement part in item.FindAll(TreeScope.Subtree, Condition.TrueCondition))
                {
                    string text = part.Current.Name + " " + part.Current.HelpText;
                    info.Sip |= text.IndexOf("sip:", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                text.IndexOf("sips:", StringComparison.OrdinalIgnoreCase) >= 0;
                    info.At |= text.Contains("@");
                }
            return info;
        }

        // Only a whitelisted date and time may be displayed from the history item. Never show its raw text.
        const string Month = @"(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
        const string Day = @"(?:0?[1-9]|[12][0-9]|3[01])";
        const string Year = @"(?:19|20)[0-9]{2}";
        const string CalendarDate = @"(?:Today|Yesterday|今日|昨日|Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?|" +
            Month + @"\.?\s+" + Day + @"(?:,?\s+" + Year + @")?|" +
            Day + @"\s+" + Month + @"\.?(?:,?\s+" + Year + @")?|" +
            @"(?:" + Year + @"年)?[01]?[0-9]月" + Day + @"日|(?:" + Year + @"[/.-])?" + Day + @"[/.-]" + Day + @"(?:[/.-]" + Year + @")?)";
        static readonly Regex Stamp = new Regex(
            @"(?:(?<![\p{L}\p{N}])(?<date>" + CalendarDate + @")\s*)?\|\s*(?<time>(?:[01]?[0-9]|2[0-3]):[0-5][0-9](?:\s*[ap]m\b)?)(?![0-9:])",
            RegexOptions.CultureInvariant | RegexOptions.IgnoreCase, TimeSpan.FromMilliseconds(100));

        internal static string VisibleStamp(Evidence row)
        {
            if (String.IsNullOrEmpty(row.ItemName) || row.ItemName.Length > 2048 || !Valid(row.Name) ||
                row.Name.Contains("|")) return null;
            var dates = Stamp.Matches(row.ItemName);
            if (dates.Count != 1) return null;
            string date = dates[0].Groups["date"].Value, time = dates[0].Groups["time"].Value;
            if (String.Equals(date, "Yesterday", StringComparison.OrdinalIgnoreCase)) date = "昨日";
            if (String.Equals(date, "Today", StringComparison.OrdinalIgnoreCase)) date = "今日";
            return Regex.Replace((date + " " + time).Trim(), @"\s+", " ");
        }

        // Recompute the vertical ordinal in addition to checking process and identity. The ordinal alone is never a key.
        internal static Selection VerifyChoice(string name, int pid, long started, Evidence[] all, Selection previous)
        {
            if (previous == null || previous.Ordinal <= 0 || previous.Ordinal > all.Length) throw new Problem(Changed);
            var at = all.OrderBy(r => r.ButtonBounds.Top).ElementAt(previous.Ordinal - 1);
            if (!previous.Row.SameRow(at)) throw new Problem(Changed);
            if (all.Count(r => r.ButtonId == at.ButtonId || r.ItemId == at.ItemId ||
                r.ButtonId == at.ItemId || r.ItemId == at.ButtonId) != 1) throw new Problem(Changed);
            if (all.Any(r => r != at && r.Selected))
                throw new Problem("Linphoneで別の履歴が選択されています。対象の履歴と照合してください。");
            if (all.Count(r => Aligned(r.ButtonBounds, at.ItemBounds)) != 1 ||
                all.Count(r => Aligned(at.ButtonBounds, r.ItemBounds)) != 1)
                throw new Problem("履歴の位置を区別できません。");
            return Choose(name, pid, started, all.Where(r => Key(r.Name) == Key(name)).ToArray(), previous);
        }

        internal static HistoryChoice[] BuildChoices(int pid, long started, Evidence[] all)
        {
            var ordered = all.OrderBy(r => r.ButtonBounds.Top).ToArray();
            var choices = new List<HistoryChoice>();
            for (int index = 0; index < ordered.Length; index++)
            {
                var row = ordered[index];
                string stamp = VisibleStamp(row);
                if (stamp == null) continue;
                var pin = new Selection { Pid = pid, Started = started, Row = row, Ordinal = index + 1,
                    Multiple = ordered.Count(r => Key(r.Name) == Key(row.Name)) > 1 };
                try
                {
                    VerifyChoice(row.Name, pid, started, ordered, pin);
                    choices.Add(new HistoryChoice(pin, stamp));
                }
                catch (Problem) { /* Never offer an ambiguous, conflicting or unverifiable row. */ }
            }
            return choices.ToArray();
        }

        public static HistoryChoice[] Choices()
        {
            return Read(() =>
            {
                var desk = new Desktop();
                var rows = Rows(desk);
                var all = rows.Select(r => Describe(r, true, false)).ToArray();
                return BuildChoices(desk.Pid, desk.Started, all)
                    .Where(choice => Invoker(rows[Array.IndexOf(all, choice.Pin.Row)].Button) != null).ToArray();
            });
        }

        // All rows belong to the normalized name group. A case/width variant is a conflict, never a match.
        internal static Selection Choose(string name, int pid, long started, Evidence[] rows, Selection previous)
        {
            bool multiple = rows.Length > 1;
            if (previous != null && (previous.Pid != pid || previous.Started != started ||
                previous.Multiple != multiple || previous.Row.Name != name)) throw new Problem(Changed);
            if (!Valid(name) || rows.Length == 0 || rows.Any(r => r.Name != name))
                throw new Problem("英語表示のLinphoneに一致する履歴がないか、表記の紛らわしい連絡先があります。");
            if (rows.Any(r => String.IsNullOrEmpty(r.ButtonId)) || rows.Select(r => r.ButtonId).Distinct().Count() != rows.Length)
                throw new Problem("履歴の発信ボタンを区別できません。");
            Evidence chosen;
            bool explicitChoice = previous != null && previous.Ordinal > 0;
            if (multiple || explicitChoice)
            {
                if (rows.Any(r => !r.Adjacent || !r.Selectable || String.IsNullOrEmpty(r.ItemId) ||
                    !Aligned(r.ButtonBounds, r.ItemBounds) || !LabelContains(r.ItemName, name)) ||
                    rows.SelectMany(r => new[] {r.ButtonId, r.ItemId}).Distinct().Count() != rows.Length * 2)
                    throw new Problem("同名の発信ボタンと履歴の対応を確認できません。本人の履歴だけを表示してください。");
                if (explicitChoice)
                {
                    var matches = rows.Where(r => r.SameRow(previous.Row)).ToArray();
                    if (matches.Length != 1 || rows.Any(r => r.Selected && r != matches[0])) throw new Problem(Changed);
                    chosen = matches[0];
                }
                else
                {
                    if (rows.Count(r => r.Selected) != 1)
                        throw new Problem("Linphoneで本人の履歴を1件だけ選択してください。発信ボタンは押さないでください。");
                    chosen = rows.Single(r => r.Selected);
                }
                if (rows.Count(r => Aligned(chosen.ButtonBounds, r.ItemBounds)) != 1 ||
                    rows.Count(r => Aligned(r.ButtonBounds, chosen.ItemBounds)) != 1)
                    throw new Problem("選択した履歴の位置が重なっています。発信を中止しました。");
            }
            else chosen = rows.Single();
            if (previous != null && !previous.Row.SameRow(chosen)) throw new Problem(Changed);
            return new Selection { Pid = pid, Started = started, Row = chosen, Multiple = multiple,
                Ordinal = explicitChoice ? previous.Ordinal : 0 };
        }

        // Aggregate only. Adjacency, selection and runtime IDs are not evidence of a SIP identity.
        static string DuplicateDiagnostics(Row[] rows, int groups)
        {
            var info = new List<Evidence>();
            foreach (var row in rows)
            {
                try { info.Add(Describe(row, true, true)); }
                catch (Exception) { /* Count as unreadable. Never expose UI text. */ }
            }
            int btn = info.GroupBy(r => r.ButtonId).Count(g => g.Key != null && g.Count() == 1);
            int items = info.GroupBy(r => r.ItemId).Count(g => g.Key != null && g.Count() == 1);
            return String.Format("同名{0}組、位置一致{1}/{2}件、選択中{3}件。", groups,
                info.Count(r => Aligned(r.ButtonBounds, r.ItemBounds)), rows.Length, info.Count(r => r.Selected)) +
                String.Format("固有ID ボタン{0}件・履歴{1}件、隣接{2}件、名前一致{3}件、選択判定{4}件、SIP表記{5}件、@表記{6}件、取得エラー{7}件。",
                    btn, items, info.Count(r => r.Adjacent), info.Count(r => LabelContains(r.ItemName, r.Name)),
                    info.Count(r => r.Selectable), info.Count(r => r.Sip), info.Count(r => r.At), rows.Length - info.Count);
        }

        public static string Diagnostics()
        {
            try
            {
                var rows = Rows(new Desktop());
                var groups = rows.GroupBy(r => Key(r.Name)).ToArray();
                int unique = groups.Count(g => g.Count() == 1 && Invoker(g.Single().Button) != null);
                int duplicates = groups.Count(g => g.Count() > 1);
                var repeated = groups.Where(g => g.Count() > 1).SelectMany(g => g)
                    .Where(r => r.Button.Current.IsEnabled).ToArray();
                return (duplicates == 0 ? "" : DuplicateDiagnostics(repeated, duplicates)) +
                    String.Format("発信ボタン{0}件、単独で操作可能{1}件。", rows.Length, unique);
            }
            catch (Problem e) { return e.Message; }
            catch (Exception) { return "Linphoneの画面を読み取れません。"; }
        }

        InvokePattern Prepare(string name, Desktop desk)
        {
            if (unresolved || active != null) throw new Problem("前の通話の終了が未確認です。");
            if (invalidated) throw new Problem(contact == null ? Changed : CardChanged);
            if (!Valid(name)) throw new Problem("本人が確認したLinphone連絡先の表示名を指定してください。");
            try
            {
                if (contact != null) return PrepareContact(name, desk);
                bool explicitChoice = pinned != null && pinned.Ordinal > 0;
                var rows = Rows(desk).Where(r => explicitChoice || Key(r.Name) == Key(name)).ToArray();
                var evidence = rows.Select(r => Describe(r, explicitChoice || rows.Length > 1, false)).ToArray();
                var selected = explicitChoice
                    ? VerifyChoice(name, desk.Pid, desk.Started, evidence, pinned)
                    : Choose(name, desk.Pid, desk.Started, evidence, pinned);
                var row = rows[Array.IndexOf(evidence, selected.Row)];
                var b = row.Button;
                var invoke = Invoker(b);
                if (invoke == null || b.Current.Name != "Call " + name || !InCallHistory(b))
                    throw new Problem("対象の発信ボタンを操作できません。");
                // A virtualized history can change while the other rows are inspected.
                bool inspectItem = selected.Multiple || explicitChoice;
                var latest = Describe(row, inspectItem, false);
                if (!selected.Row.SameRow(latest) || (inspectItem && (!latest.Adjacent || !latest.Selectable ||
                    (!explicitChoice && !latest.Selected) || selected.Row.Selected != latest.Selected ||
                    !Aligned(latest.ButtonBounds, latest.ItemBounds)))) throw new Problem(Changed);
                if (pinned == null) pinned = selected;
                // Do not return a capability to invoke a history control.
                return null;
            }
            catch
            {
                if (pinned != null || contact != null) invalidated = true;
                throw;
            }
        }

        public void Check(string name)
        {
            lock (sync) Read(() => Prepare(name, new Desktop()));
        }

        public string Dial(string name, DateTime expiresUtc, Func<bool> cancelled)
        {
            lock (sync)
            {
                // Reject even a previously checked history pin before UI access.
                // Only PrepareContact can return a callable SIP address control.
                if (contact == null) throw new Problem(ContactRequired);
                var desk = Read(() => new Desktop());
                var invoke = Read(() => Prepare(name, desk));
                if (invoke == null) throw new Problem(CardChanged);
                var pending = new Ownership { Pid = desk.Pid, Started = desk.Started, Name = name };
                if (expiresUtc.Kind != DateTimeKind.Utc || DateTime.UtcNow >= expiresUtc)
                    throw new Problem("発信期限を過ぎました。発信していません。");
                if (cancelled == null || cancelled()) throw new Problem("発信を中止しました。");
                unresolved = true;
                try
                {
                    invoke.Invoke();
                    var wait = Stopwatch.StartNew();
                    while (wait.ElapsedMilliseconds < 4500)
                    {
                        var matches = new Desktop(pending).Windows.Where(w => w.Current.Name == CallTitle + name).ToArray();
                        if (matches.Length > 1) break;
                        if (matches.Length == 1)
                        {
                            pending.Hwnd = matches[0].Current.NativeWindowHandle;
                            pending.RuntimeId = matches[0].GetRuntimeId();
                            if (pending.Hwnd == 0 || pending.RuntimeId == null || !IsWindow(new IntPtr(pending.Hwnd))) break;
                            active = pending;
                            unresolved = false;
                            return active.Token;
                        }
                        Thread.Sleep(150);
                    }
                }
                catch (Exception) { /* The call may have started. Never retry an uncertain operation. */ }
                throw new Problem("発信後の画面を確認できません。再発信せず、Linphoneで通話を確認してください。");
            }
        }

        Ownership Require(string name, string token)
        {
            if (active == null || active.Token != token || active.Name != name)
                throw new Problem("この予約の通話を特定できません。");
            return active;
        }

        static AutomationElement Owned(Ownership owner)
        {
            var desk = new Desktop(owner);
            var candidates = desk.Windows.Where(w => w.Current.NativeWindowHandle == owner.Hwnd ||
                w.Current.Name == CallTitle + owner.Name).ToArray();
            if (candidates.Length == 0)
            {
                if (IsWindow(new IntPtr(owner.Hwnd))) throw new Problem(Unknown, true);
                desk.EnsureIdle(desk.Main());
                return null;
            }
            if (candidates.Length != 1) throw new Problem(Unknown);
            var win = candidates[0];
            if (win.Current.NativeWindowHandle != owner.Hwnd || win.Current.Name != CallTitle + owner.Name ||
                !owner.RuntimeId.SequenceEqual(win.GetRuntimeId())) throw new Problem(Unknown);
            return win;
        }

        // An invisible or renamed window is not proof of disconnection.
        void ConfirmEnded(Ownership owner)
        {
            Thread.Sleep(180);
            if (Owned(owner) != null) throw new Problem(Unknown);
            active = null;
        }

        // Qt can destroy the call controls between UIA enumeration and a property
        // read, including during End.Invoke(). Never repeat an action. After a
        // read failure, require the original HWND to be gone and two consecutive
        // fresh desktop checks to agree on the same idle Linphone process.
        internal static bool ClosedAfterRefresh(Func<bool> destroyed, Func<bool> idle, Action<int> wait, int maxProbes = 5)
        {
            bool gone = false, previousIdle = false;
            for (int n = 0; n < maxProbes; n++)
            {
                if (n != 0) wait(180);
                if (!destroyed())
                {
                    if (gone) return false; // HWND may have been reused.
                    continue;
                }
                gone = true;
                try
                {
                    if (!idle() || !destroyed()) return false;
                }
                catch (Problem) { return false; } // A conflicting identity, call or window is final.
                catch (Exception e)
                {
                    if (!(e is ElementNotAvailableException) && !(e is COMException)) return false;
                    previousIdle = false;
                    continue;
                }
                if (previousIdle) return true;
                previousIdle = true;
            }
            return false;
        }

        T ReadCall<T>(string name, string token, T ended, Func<Ownership, T> once)
        {
            lock (sync) return Read(() =>
            {
                var owner = Require(name, token);
                try { return once(owner); }
                catch (Exception e)
                {
                    var failure = e as Problem;
                    if (failure != null && !failure.MayHaveClosed) throw;
                    if (active != owner || !ClosedAfterRefresh(
                        () => !IsWindow(new IntPtr(owner.Hwnd)), () => Owned(owner) == null, Thread.Sleep, 16)) throw;
                    active = null;
                    return ended;
                }
            });
        }

        static InvokePattern EndControl(AutomationElement[] buttons)
        {
            var end = buttons.Where(b => b.Current.Name == "End call").ToArray();
            var invoke = end.Length == 1 ? Invoker(end[0]) : null;
            return invoke != null && end[0].Current.Name == "End call" ? invoke : null;
        }

        public string Status(string name, string handle)
        {
            return ReadCall(name, handle, "ended", owner =>
            {
                var win = Owned(owner);
                if (win == null) { ConfirmEnded(owner); return "ended"; }
                var buttons = Buttons(win);
                if (EndControl(buttons) == null)
                    throw new Problem("終話ボタンを確認できません。Linphoneを手動で確認してください。", true);
                var pause = buttons.Where(b => b.Current.Name == "Pause call" && b.Current.IsEnabled).ToArray();
                if (pause.Length > 1 || buttons.Any(b => b.Current.Name == "Resume call"))
                    throw new Problem(Unknown);
                return pause.Length == 1 ? "connected" : "ringing";
            });
        }

        public void Hangup(string name, string handle)
        {
            ReadCall(name, handle, true, owner =>
            {
                var win = Owned(owner);
                if (win == null) { ConfirmEnded(owner); return true; }
                if (owner.EndRequested) throw new Problem("終話操作済みです。Linphoneで確認してください。");
                var invoke = EndControl(Buttons(win));
                // A stop can arrive before the new window has finished creating its controls.
                for (int n = 0; invoke == null && n < 6; n++)
                {
                    Thread.Sleep(150);
                    win = Owned(owner);
                    if (win == null) { ConfirmEnded(owner); return true; }
                    invoke = EndControl(Buttons(win));
                }
                if (invoke == null)
                    throw new Problem("終話ボタンを特定できません。Linphoneで通話を終了してください。", true);
                owner.EndRequested = true;
                try { invoke.Invoke(); } catch (Exception) { throw new Problem(Unknown, true); }
                var wait = Stopwatch.StartNew();
                while (wait.ElapsedMilliseconds < 4500)
                {
                    Thread.Sleep(150);
                    if (Owned(owner) == null) { ConfirmEnded(owner); return true; }
                }
                throw new Problem("通話画面が残っています。Linphoneで終話を確認してください。");
            });
        }
    }
}
