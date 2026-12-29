using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyVersion("0.6.5.5")]
[assembly: System.Reflection.AssemblyFileVersion("0.6.5.5")]
[assembly: System.Reflection.AssemblyProduct("AI Voice-to-Phone Relay")]

namespace Asa
{
    // A setup check never receives any reference capable of making a call.
    // Re-read all matching visible controls; do not select the first duplicate.
    internal sealed class PreviewPhone : IPhone
    {
        public readonly string Name;
        readonly Linphone.ContactChoice contact;
        internal PreviewPhone(Linphone.ContactChoice card) { Name = card.Name; contact = card; }
        public PreviewPhone(string name) { Name = name; }
        public override string ToString() { return (contact == null ? "予行専用 ・ 履歴の表示名　" : "予行専用 ・ 登録済み連絡先　") + Name; }
        internal string EnglishLabel { get { return (contact == null ? "Rehearsal only · History name · " : "Rehearsal only · Saved contact · ") + Name; } }
        public void Check(string name)
        {
            if (contact != null)
            {
                if (name != Name || !contact.Matches(Linphone.CurrentContact()))
                    throw new InvalidOperationException("連絡先の画面か宛先が変わりました。本人の連絡先を開き、補助ツールで再接続してください。");
                return;
            }
            if (name != Name || !Linphone.Choices().Any(c => c.Name == name))
                throw new InvalidOperationException("同じ表示名の履歴を確認できません。もう一度候補を探してください。");
        }
        static Exception Blocked() { return new InvalidOperationException("この接続は予行専用です。電話を操作できません。"); }
        public string Dial(string name, DateTime expires, Func<bool> cancelled) { throw Blocked(); }
        public string Status(string name, string handle) { throw Blocked(); }
        public void Hangup(string name, string handle) { throw Blocked(); }
    }
    static class App
    {
        [STAThread]
        static int Main(string[] args)
        {
            if (args.Length == 1 && args[0] == "--profile") return Profile.Open();
            if (args.Length == 1 && args[0] == "--diagnose")
            {
                try
                {
                    Console.OutputEncoding = new UTF8Encoding(false);
                    Console.WriteLine(Task.Run(() => Linphone.Diagnostics()).GetAwaiter().GetResult());
                    return 0;
                }
                catch (Exception ex) { Console.Error.WriteLine(ex.Message); return 1; }
            }
            if (args.Length != 0) return 2;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new CompanionForm());
            return 0;
        }
    }

    sealed class CompanionForm : Form
    {
        static readonly Color Ink = Color.FromArgb(21, 61, 62);
        static readonly Color Teal = Color.FromArgb(16, 105, 94);
        static readonly Color Muted = Color.FromArgb(68, 95, 96);
        static readonly Color Mist = Color.FromArgb(227, 242, 237);
        static readonly Color Alert = Color.FromArgb(155, 52, 33);
        readonly Font Small = new Font("Yu Gothic UI", 9.5f);
        readonly Font Bold = new Font("Yu Gothic UI", 10.5f, FontStyle.Bold);
        readonly Label diagnostic, status, logState;
        readonly ToolTip detail = new ToolTip { AutoPopDelay = 12000 };
        readonly TextBox extension, key;
        readonly ComboBox recipient;
        readonly CheckBox consent, live, record;
        readonly Button rescan, start, stop, copy, language, pasteId, phoneSetup;
        LinphoneSetup phoneState;
        readonly Panel banner;
        readonly WindowsText words = new WindowsText();
        Diagnostics log;
        LogIssue logIssue;
        Engine engine;
        LocalHttp server;
        System.Threading.Timer timer;
        int ticking;
        bool stopping, scanning, failedStop;
        string warning;

        public CompanionForm()
        {
            Text = "AIからの呼び鈴　｜　Windows 補助ツール";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            AutoScaleDimensions = new SizeF(96f, 96f);
            AutoScaleMode = AutoScaleMode.Dpi;
            Font = new Font("Yu Gothic UI", 10.5f);
            ForeColor = Ink;
            BackColor = Color.FromArgb(246, 249, 247);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            AutoScroll = true;
            int height = Math.Min(708, Screen.PrimaryScreen.WorkingArea.Height - 55);
            ClientSize = new Size(576 + (height < 708 ? SystemInformation.VerticalScrollBarWidth : 0), height);
            AutoScrollMinSize = new Size(576, 708);
            banner = Add(this, new Panel(), 0, 0, 576, 82);
            banner.Paint += PaintBanner;
            language = Command(banner, "English", 408, 4, 84, 28, Mist, Teal);
            var browser = Command(banner, "専用 Chrome を開く", 400, 37, 166, 34, Teal, Color.White);
            browser.Click += delegate { Profile.Open(); };

            var config = Card(96, 338);
            Caption(config, "1　専用 Chrome の拡張機能 ID", 16, 11, 505, 24, Bold, Ink);
            extension = Add(config, new TextBox { AccessibleName = "拡張機能 ID", MaxLength = 128,
                ImeMode = ImeMode.Disable, Font = new Font("Consolas", 12f) }, 18, 40, 370, 28);
            pasteId = Command(config, "ID を貼付", 398, 35, 122, 32, Mist, Teal);
            Caption(config, "専用拡張の ID または設定タブのアドレスをコピーし、右のボタンで貼付します。", 16, 69, 510, 23, Small, Muted);
            Caption(config, "2　自分のスマートフォン", 16, 102, 350, 24, Bold, Ink);
            phoneSetup = Command(config, "起動を確認", 398, 93, 122, 31, Mist, Teal);
            recipient = Add(config, new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList,
                DropDownWidth = 510, IntegralHeight = true, MaxDropDownItems = 12,
                AccessibleName = "Linphone の登録済み連絡先・予行専用の表示名" }, 18, 132, 370, 32);
            rescan = Command(config, "候補を探す", 398, 128, 122, 36, Mist, Teal);
            diagnostic = Caption(config, "Linphone で本人の連絡先か履歴を開いてください。", 16, 166, 508, 21, Small, Muted);
            Caption(config, "実発信は Contacts で本人の詳細を開き「候補を探す」。\n履歴は予行専用です。接続すると解除キーが発行されます。",
                16, 187, 508, 40, Small, Muted);
            consent = Add(config, new CheckBox { Text = "Linphone で表示名と自分の SIP アドレスを照合しました" }, 18, 228, 505, 29);
            live = Add(config, new CheckBox { Text = "電話をかける予約も許可する", ForeColor = Alert, Font = Bold }, 18, 261, 505, 28);
            Caption(config, "通常は予行専用です。実際の発信には拡張側でも確認が必要です。", 16, 290, 508, 29, Small, Muted);

            record = Add(this, new CheckBox { Text = "この接続だけ診断を記録", Font = Small }, 23, 440, 210, 30);
            logState = Caption(this, "", 234, 440, 231, 30, Small, Muted);
            var about = Command(this, "保存先", 467, 439, 89, 31, Mist, Teal);
            about.Click += delegate { AboutLog(); };
            start = Command(this, "予行専用で接続を開始", 20, 482, 350, 43, Teal, Color.White);
            stop = Command(this, "停止して解除", 380, 482, 176, 43, Color.FromArgb(255, 232, 222), Alert);
            var pairing = Card(537, 90);
            Caption(pairing, "3　解除キーをこの PC の専用拡張にだけ貼り付けます", 16, 8, 505, 26, Bold, Ink);
            key = Add(pairing, new TextBox { ReadOnly = true, UseSystemPasswordChar = true, TabStop = false,
                AccessibleName = "今回の解除キー", Font = new Font("Consolas", 11f), BackColor = BackColor },
                18, 43, 370, 30);
            copy = Command(pairing, "コピー", 398, 37, 122, 36, Mist, Teal);
            status = Caption(this, "待機中　接続を開始するだけでは発信しません。", 21, 635, 534, 62, Small, Teal);
            status.TextAlign = ContentAlignment.TopLeft;
            status.AccessibleName = "接続と通話の状態";

            recipient.SelectedIndexChanged += delegate { consent.Checked = false; live.Checked = false; UpdateControls(); };
            extension.TextChanged += delegate { consent.Checked = false; live.Checked = false; };
            live.CheckedChanged += delegate { UpdateControls(); };
            record.CheckedChanged += delegate { UpdateLog(); };
            recipient.FormattingEnabled = true;
            recipient.Format += delegate(object sender, ListControlConvertEventArgs e)
            {
                if (words.English && e.ListItem is PreviewPhone)
                    e.Value = ((PreviewPhone)e.ListItem).EnglishLabel;
                else if (words.English && e.ListItem is Linphone.ContactChoice)
                    e.Value = "Saved contact  ·  " + ((Linphone.ContactChoice)e.ListItem).Name;
            };
            language.Click += delegate { ChangeLanguage(); };
            pasteId.Click += delegate { PasteId(); };
            phoneSetup.Click += delegate { CheckPhone(true); };
            Shown += delegate { CheckPhone(false); };
            rescan.Click += async delegate { await Scan(); };
            start.Click += delegate { StartSession(); };
            stop.Click += async delegate { await StopSession(); };
            copy.Click += delegate { CopyKey(); };
            FormClosing += OnClosingRequested;
            FormClosed += delegate { detail.Dispose(); };
            UpdateControls();
        }

        void ChangeLanguage()
        {
            if (engine != null || scanning || stopping || failedStop) return;
            words.English = !words.English;
            language.Text = words.English ? "日本語" : "English";
            TranslateControls(this);
            recipient.FormattingEnabled = false;
            recipient.FormattingEnabled = true;
            banner.Invalidate();
            UpdateControls();
        }

        void TranslateControls(Control root)
        {
            if (root is Label || root is Button || root is CheckBox || root == this)
                root.Text = words.Text(root.Text);
            if (!String.IsNullOrEmpty(root.AccessibleName)) root.AccessibleName = words.Text(root.AccessibleName);
            foreach (Control item in root.Controls) TranslateControls(item);
        }

        void UpdateLog()
        {
            if (log != null) logIssue = log.Issue;
            logState.ForeColor = logIssue == LogIssue.None ? Muted : Alert;
            logState.Text = words.LogState(logIssue, record.Checked, log != null);
            detail.SetToolTip(logState, LocalFiles.Location);
        }

        void AboutLog()
        {
            UpdateLog();
            MessageBox.Show(this, logState.Text + "\n\n" + LocalFiles.Location + "\n\n" + words.LogNotice,
                words.Text("ローカル診断"), MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        static T Add<T>(Control parent, T control, int x, int y, int width, int height) where T : Control
        {
            control.SetBounds(x, y, width, height);
            parent.Controls.Add(control);
            return control;
        }

        Panel Card(int y, int h)
        {
            return Add(this, new Panel { BackColor = Color.White }, 20, y, 536, h);
        }

        Label Caption(Control parent, string text, int x, int y, int w, int h, Font font, Color color)
        {
            return Add(parent, new Label { Text = text, Font = font, ForeColor = color, UseMnemonic = false,
                TextAlign = ContentAlignment.MiddleLeft, AutoEllipsis = true }, x, y, w, h);
        }

        Button Command(Control parent, string text, int x, int y, int w, int h, Color fill, Color ink)
        {
            var button = Add(parent, new Button { Text = text, FlatStyle = FlatStyle.Flat, Font = Bold,
                ForeColor = ink, BackColor = fill, Cursor = Cursors.Hand }, x, y, w, h);
            button.FlatAppearance.BorderSize = 0;
            return button;
        }

        void PaintBanner(object sender, PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            var area = ((Control)sender).ClientRectangle;
            if (area.IsEmpty) return;
            using (var sky = new LinearGradientBrush(area, Mist, Color.FromArgb(255, 239, 212), 0f))
            using (var title = new Font("Yu Gothic UI", words.English ? 13f : 18f, FontStyle.Bold))
            {
                g.FillRectangle(sky, area);
                if (Icon != null) g.DrawIcon(Icon, new Rectangle(12, 15, 48, 48));
                TextRenderer.DrawText(g, words.English ? "AI Voice-to-Phone Relay" : "AIからの呼び鈴", title, new Point(68, 9), Ink);
                TextRenderer.DrawText(g, words.English ? "AIからの呼び鈴  /  Windows helper" : "AI Voice-to-Phone Relay  /  Windows 補助ツール", Small, new Point(70, 38), Muted);
                TextRenderer.DrawText(g, "0.6.5 Fix5 · Brand preview", Small, new Point(70, 58), Muted);
            }
        }

        void UpdateControls()
        {
            bool idle = engine == null && !scanning && !stopping && !failedStop;
            phoneSetup.Enabled = pasteId.Enabled = idle;
            record.Enabled = language.Enabled = idle;
            UpdateLog();
            extension.Enabled = recipient.Enabled = rescan.Enabled = consent.Enabled = live.Enabled = start.Enabled = idle;
            consent.Enabled = idle && recipient.SelectedItem is Linphone.ContactChoice;
            live.Enabled = consent.Enabled;
            start.Enabled = idle && recipient.SelectedItem != null;
            stop.Enabled = copy.Enabled = engine != null && !stopping;
            if (engine == null || stopping) stop.Text = words.Text("停止して解除");
            start.Text = words.Text(engine != null ? (live.Checked ? "接続中 ・ 発信許可あり" : "接続中 ・ 予行専用")
                : live.Checked ? "発信の許可を確認する" : "予行専用で接続を開始");
            start.BackColor = !idle ? (live.Checked ? Color.FromArgb(255, 232, 222) : Mist)
                : (live.Checked ? Alert : Teal);
            rescan.Text = words.Text(scanning ? "確認中…" : "候補を探す");
        }

        void Report(string text, bool error)
        {
            status.ForeColor = error ? Alert : Teal;
            status.Text = words.Text(text);
        }

        void PasteId()
        {
            if (!pasteId.Enabled) return;
            string text;
            try { text = Clipboard.GetText(TextDataFormat.UnicodeText).Trim(); }
            catch (Exception) { Report("コピー内容を取得できません。拡張機能 ID を手動で入力してください。", true); return; }
            var match = Regex.Match(text, @"\A(?:([a-p]{32})|chrome-extension://([a-p]{32})/(?:popup\.html(?:\?source=[0-9]{1,10})?|(?:devices|request)\.html))\z");
            if (!match.Success)
            {
                Report("拡張機能 ID は a〜p の小文字 32 文字です。専用拡張からコピーしてください。", true);
                return;
            }
            extension.Text = match.Groups[1].Value + match.Groups[2].Value;
            Report("ID を入力しました。専用拡張の ID と一致するか確認してください。", false);
        }

        void CheckPhone(bool clicked)
        {
            if (!phoneSetup.Enabled || engine != null || scanning || stopping || failedStop) return;
            bool launch = clicked && phoneState != null && phoneState.CanLaunch;
            bool launched = launch && phoneState.TryLaunch();
            phoneState = LinphoneSetup.Inspect();
            phoneSetup.Text = words.Text(phoneState.CanLaunch && !launched ? "Linphone 起動" : "起動を確認");
            if (launched) phoneState = null; // Another click checks status only.
            if (launch || (phoneState != null && phoneState.CanLaunch))
            {
                recipient.Items.Clear();
                consent.Checked = live.Checked = false;
                UpdateControls();
            }
            string hint = launched ? "Linphone を起動しました。本人の連絡先か履歴を開いてください。" : phoneState.Hint;
            diagnostic.Text = words.Text(hint);
            detail.SetToolTip(diagnostic, diagnostic.Text);
            if (launch && !launched) Report("Linphone の起動を確認できません。手動で確認してください。", true);
        }

        async Task Scan()
        {
            if (scanning || stopping || engine != null) return;
            scanning = true;
            consent.Checked = live.Checked = false;
            UpdateControls();
            try
            {
                var result = await Task.Run(() => {
                    var card = Linphone.CurrentContact();
                    return new { Card = card, Choices = card == null ? Linphone.Choices() : new Linphone.HistoryChoice[0] };
                });
                if (IsDisposed) return;
                recipient.Items.Clear();
                if (result.Card != null)
                {
                    recipient.Items.Add(new PreviewPhone(result.Card));
                    recipient.Items.Add(result.Card);
                    recipient.SelectedIndex = 0;
                    diagnostic.Text = words.Text("登録済みの連絡先を検出。詳細を開いたままにしてください。");
                    detail.SetToolTip(diagnostic, diagnostic.Text);
                    Report("最初は「予行専用」を選択してください。発信機能は無効です。", false);
                    return;
                }
                foreach (var name in result.Choices.Select(c => c.Name).Distinct())
                    recipient.Items.Add(new PreviewPhone(name));
                recipient.SelectedIndex = -1;
                diagnostic.Text = words.Rows(result.Choices.Length);
                detail.SetToolTip(diagnostic, diagnostic.Text);
                Report(result.Choices.Length == 0 ? "候補がありません。Linphone の表示を確認してください。"
                    : Linphone.ContactRequired, result.Choices.Length == 0);
            }
            catch (Exception ex)
            {
                if (!IsDisposed)
                {
                    recipient.Items.Clear();
                    detail.SetToolTip(diagnostic, null);
                    diagnostic.Text = words.Text("本人の連絡先か履歴を開き、もう一度候補を探してください。");
                    Report(ex.Message, true);
                }
            }
            finally
            {
                scanning = false;
                if (!IsDisposed)
                {
                    UpdateControls();
                    if (recipient.Items.Count == 0) CheckPhone(false);
                    else
                    {
                        phoneState = null;
                        phoneSetup.Text = words.Text("起動を確認");
                    }
                }
            }
        }

        void StartSession()
        {
            if (scanning || stopping || engine != null || failedStop) return;
            var card = recipient.SelectedItem as Linphone.ContactChoice;
            var preview = recipient.SelectedItem as PreviewPhone;
            if (preview == null && card == null) { Report("候補を選択してください。", true); return; }
            string id = extension.Text.Trim(), name = card != null ? card.Name : preview.Name;
            if (!Regex.IsMatch(id, @"\A[a-p]{32}\z"))
            { Report("拡張機能 ID は a〜p の小文字 32 文字です。専用拡張からコピーしてください。", true); return; }
            if (name.Length == 0 || name.Length > 80 || Regex.IsMatch(name, @"[\p{Cc}\p{Cf}]"))
            { Report("Linphone の連絡先の表示名を確認してください。", true); return; }
            if (card != null && !consent.Checked) { Report("選んだ連絡先が自分の SIP アドレスと一致するか照合し、チェックしてください。", true); return; }
            if (card == null && live.Checked) { Report(Linphone.ContactRequired, true); return; }
            bool allowCall = card != null && live.Checked && consent.Checked;
            if (allowCall && MessageBox.Show(this, words.ConfirmLive(name + "\n" + card.Address),
                words.Text("発信の許可"), MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes)
            { live.Checked = false; return; }
            string token = LocalHttp.NewToken();
            IPhone adapter = allowCall ? (IPhone)new Linphone(card) : preview ?? new PreviewPhone(card);
            logIssue = LogIssue.None;
            if (record.Checked)
            {
                try { log = new Diagnostics(new LocalFiles(), DateTime.UtcNow); }
                catch (Exception) { logIssue = LogIssue.Storage; }
            }
            var next = new Engine(adapter, name, allowCall, log);
            var http = new LocalHttp(next, id, token);
            try { http.Start(); }
            catch (SocketException)
            {
                http.Dispose();
                if (log != null) { log.Dispose(); logIssue = log.Issue; log = null; }
                UpdateLog();
                Report("接続を開始できません。補助ツールを二重に開いていないか確認してください。", true);
                return;
            }
            engine = next;
            server = http;
            warning = null;
            key.Text = token;
            UpdateControls();
            Report("接続中　解除キーを専用の拡張にコピーし、発信先を照合してください。", false);
            timer = new System.Threading.Timer(MonitorEngine, next, 1000, 1000);
        }

        void CopyKey()
        {
            if (stopping || engine == null || key.Text == "") return;
            try
            {
                // Opt out of Windows clipboard history and cloud clipboard.
                var data = new DataObject();
                data.SetText(key.Text, TextDataFormat.UnicodeText);
                data.SetData("CanIncludeInClipboardHistory", false, new System.IO.MemoryStream(new byte[4]));
                data.SetData("CanUploadToCloudClipboard", false, new System.IO.MemoryStream(new byte[4]));
                data.SetData("ExcludeClipboardContentFromMonitorProcessing", false, new System.IO.MemoryStream(new byte[4]));
                Clipboard.SetDataObject(data, false, 3, 80);
                copy.Text = words.Text("コピー済み");
            }
            catch (Exception) { Report("コピーできませんでした。他のアプリのコピー操作が終わったら再度お試しください。", true); }
        }

        void MonitorEngine(object state)
        {
            if (Interlocked.Exchange(ref ticking, 1) != 0) return;
            try
            {
                var current = (Engine)state;
                string problem = null, summary = null;
                bool spent = false;
                try { current.Tick(); summary = current.Summary; spent = current.Spent; }
                catch (Exception ex) { problem = ex.Message; }
                BeginInvoke((Action)delegate
                {
                    if (engine != current || stopping) return;
                    UpdateLog();
                    if (problem != null) warning = problem;
                    if (spent && copy.Enabled)
                    {
                        copy.Enabled = false;
                        key.Clear();
                        start.Text = words.Text("発信許可は使用済みです");
                        stop.Text = words.Text("次の接続を準備");
                        diagnostic.Text = words.Text("「次の接続を準備」で接続を解除し、宛先の候補を探し直します。");
                        detail.SetToolTip(diagnostic, diagnostic.Text);
                    }
                    if (summary == "接続待ち") summary = "接続中　解除キーを専用の拡張にコピーし、発信先を照合してください。";
                    Report(warning == null ? summary : String.IsNullOrEmpty(summary) || summary == warning
                        ? warning : words.Text(warning) + "　" + words.Text(summary),
                        warning != null || Regex.IsMatch(summary ?? "", "エラー|未確認|期限切れ|途絶|不明"));
                });
            }
            catch (InvalidOperationException) { }
            finally { Interlocked.Exchange(ref ticking, 0); }
        }

        async Task StopSession()
        {
            if (stopping || engine == null) return;
            stopping = true;
            UpdateControls();
            Report("発信を停止し、電話の終了を確認しています。", false);
            timer.Dispose();
            key.Clear();
            copy.Text = words.Text("コピー");
            var current = engine;
            var http = server;
            var pendingLog = log;
            try
            {
                // Set the engine's cancellation flag before waiting for pending network I/O.
                await Task.Factory.StartNew(() => {
                    try { current.Shutdown(); }
                    finally { http.Dispose(); if (pendingLog != null) pendingLog.Dispose(); }
                },
                    CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
                Report("補助ツールを停止しました。専用の拡張でも中継が止まっているか確認してください。", false);
            }
            catch (Exception ex)
            {
                failedStop = true;
                string problem = words.Text(ex.Message) + "\n" + words.Text("Linphone・AI 通話・音声共有を手動で確認してください。");
                Report(problem, true);
                MessageBox.Show(this, problem, words.Text("停止を確認できません"), MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
            finally
            {
                engine = null;
                server = null;
                if (log != null) logIssue = log.Issue;
                log = null;
                record.Checked = false;
                stopping = false;
                consent.Checked = live.Checked = false;
                // Never reuse a stale list after a call. Refresh only after the
                // old engine and its HTTP listener are fully stopped.
                recipient.Items.Clear();
                UpdateControls();
            }
            if (!failedStop && !IsDisposed && !closingRequested) await Scan();
        }

        bool closingRequested;
        async void OnClosingRequested(object sender, FormClosingEventArgs e)
        {
            if (engine == null) return;
            e.Cancel = true;
            if (stopping) return;
            closingRequested = true;
            await StopSession();
            if (!failedStop) BeginInvoke((Action)Close);
        }
    }
}
