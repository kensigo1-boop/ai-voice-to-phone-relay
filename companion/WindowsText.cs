using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace Asa
{
    // Local to the form. Switching languages never changes system settings or the wire protocol.
    internal sealed class WindowsText
    {
        public bool English;
        static readonly Dictionary<string, string> Labels = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            {"AIからの呼び鈴　｜　Windows 補助ツール", "AI Voice-to-Phone Relay  |  Windows helper"},
            {"専用 Chrome を開く", "Open call profile"},
            {"1　専用 Chrome の拡張機能 ID", "1   Extension ID in the dedicated Chrome profile"},
            {"拡張機能 ID", "Extension ID"},
            {"ID を貼付", "Paste ID"},
            {"専用拡張の ID または設定タブのアドレスをコピーし、右のボタンで貼付します。", "Copy the extension ID or its setup tab address, then click Paste ID."},
            {"コピー内容を取得できません。拡張機能 ID を手動で入力してください。", "Cannot read the clipboard. Enter the extension ID manually."},
            {"ID を入力しました。専用拡張の ID と一致するか確認してください。", "Check that the ID matches your dedicated call extension."},
            {"起動を確認", "Check app"},
            {"Linphone 起動", "Start Linphone"},
            {"Linphone 起動中。本人の連絡先か履歴を開き、最小化せずに待機します。", "Keep your card or history open. Leave Linphone unminimized."},
            {"Linphone を検出しました。起動後、本人の連絡先か履歴を開いてください。", "Start Linphone and open your contact or history."},
            {"標準の場所に Linphone がありません。インストール先を確認してください。", "Linphone not found in Program Files. Check its installation."},
            {"Linphone が複数あります。使用するものを手動で起動してください。", "Multiple installations found. Start the right Linphone manually."},
            {"Linphone の起動状態を確認できません。手動で確認してください。", "Cannot read Linphone status. Check it manually."},
            {"Linphone を起動しました。本人の連絡先か履歴を開いてください。", "Linphone launched. Open your contact or history."},
            {"Linphone の起動を確認できません。手動で確認してください。", "Could not confirm launch. Please check Linphone manually."},
            {"2　自分のスマートフォン", "2   Your phone"},
            {"Linphone の登録済み連絡先・予行専用の表示名", "Saved Linphone contact or rehearsal name"},
            {"候補を探す", "Find entries"},
            {"実発信は Contacts で本人の詳細を開き「候補を探す」。\n履歴は予行専用です。接続すると解除キーが発行されます。",
                "For calls, open your card in Contacts and click Find entries.\nHistory is for rehearsal only. Connect to get the key."},
            {"登録済みの連絡先を検出。詳細を開いたままにしてください。", "Saved contact found. Leave its details open."},
            {"Linphone の Contacts で自分の連絡先を開き、SIP アドレスが1件だけ表示されているか確認してください。", "Open your Linphone contact card with just one SIP address."},
            {"連絡先の画面か宛先が変わりました。本人の連絡先を開き、補助ツールで再接続してください。", "Contact changed. Reopen your contact card and reconnect."},
            {"確認中…", "Checking…"},
            {"Linphone で本人の連絡先か履歴を開いてください。", "Open your contact or call history in Linphone."},
            {"Linphone で表示名と自分の SIP アドレスを照合しました", "I verified the name and my SIP address in Linphone."},
            {"電話をかける予約も許可する", "Allow a real call"},
            {"通常は予行専用です。実際の発信には拡張側でも確認が必要です。", "Rehearsal is the default. Real calls also require confirmation in Chrome."},
            {"この接続だけ診断を記録", "Log this session locally"},
            {"保存先", "Details"},
            {"ローカル診断", "Local diagnostics"},
            {"予行専用で接続を開始", "Connect for rehearsal"},
            {"停止して解除", "Stop and disconnect"},
            {"発信許可は使用済みです", "Call permission used"},
            {"次の接続を準備", "Prepare next session"},
            {"「次の接続を準備」で接続を解除し、宛先の候補を探し直します。", "Prepare next session disconnects and checks contacts again."},
            {"3　解除キーをこの PC の専用拡張にだけ貼り付けます", "3   Paste the key only into this PC’s call extension"},
            {"今回の解除キー", "Session key"},
            {"コピー", "Copy"},
            {"コピー済み", "Copied"},
            {"待機中　接続を開始するだけでは発信しません。", "Ready. Connecting the helper does not place a call."},
            {"接続と通話の状態", "Connection and call status"},
            {"接続中 ・ 発信許可あり", "Connected  ·  Real call allowed"},
            {"接続中 ・ 予行専用", "Connected  ·  Rehearsal only"},
            {"発信の許可を確認する", "Review permission to call"},
            {"候補がありません。Linphone の表示を確認してください。", "No matches. Open your card in Contacts or history for rehearsal."},
            {"最初は「予行専用」を選択してください。発信機能は無効です。", "Start with Rehearsal only. It cannot place calls."},
            {"本人の連絡先か履歴を開き、もう一度候補を探してください。", "Open your contact or history and search again."},
            {"候補を選択してください。", "Select an entry."},
            {"拡張機能 ID は a〜p の小文字 32 文字です。専用拡張からコピーしてください。", "Copy the 32-character extension ID. Use only lowercase letters a through p."},
            {"Linphone の連絡先の表示名を確認してください。", "Check the contact name in Linphone."},
            {"選んだ連絡先が自分の SIP アドレスと一致するか照合し、チェックしてください。", "Verify that the entry matches your own SIP address and tick the box."},
            {Linphone.ContactRequired, "History checks the name for rehearsal only. For a real call, open your own card in Linphone Contacts and click Find entries again."},
            {"発信の許可", "Confirm a real call"},
            {"接続を開始できません。補助ツールを二重に開いていないか確認してください。", "Unable to connect. Check for another copy of the helper."},
            {"接続中　解除キーを専用の拡張にコピーし、発信先を照合してください。", "Connected. Copy the key to the dedicated extension and verify your phone."},
            {"コピーできませんでした。他のアプリのコピー操作が終わったら再度お試しください。", "Clipboard busy. Please try copying the key again."},
            {"発信を停止し、電話の終了を確認しています。", "Stopping and checking that the call has ended."},
            {"補助ツールを停止しました。専用の拡張でも中継が止まっているか確認してください。", "Helper stopped. Check the dedicated extension to confirm the relay stopped."},
            {"Linphone・AI 通話・音声共有を手動で確認してください。", "Check Linphone, the AI call and audio sharing manually."},
            {"停止を確認できません", "Stop not confirmed"},
            {"接続待ち", "Waiting for connection"},
            {"予行待機中・発信なし", "Waiting for rehearsal. No call will be placed."},
            {"予約待機中", "Scheduled"},
            {"予約を変更しました", "Schedule updated"},
            {"予約を解除しました", "Schedule cancelled"},
            {"予約解除", "Reservation cancelled"},
            {"発信前の確認完了", "Pre-call checks passed"},
            {"発信操作中", "Placing call"},
            {"呼び出し中", "Ringing"},
            {"応答を検出・通話中", "Answered. Call in progress."},
            {"応答なし・終話を確認。60秒後に最後の1回を予定", "No answer. Call ended. One final retry is scheduled in 60 seconds."},
            {"準備期限切れ。発信なし", "Preparation expired. No call placed."},
            {"停止・終話を確認", "Stopped. Call ended."},
            {"終了・終話を確認", "Shutdown complete. Call ended."},
            {"拡張機能の監視が途絶えたため終話", "Lost contact with the extension. Call ended."},
            {"Linphoneで終話を確認", "Call end detected in Linphone."},
            {"応答確認前に通話終了。再試行なし", "Call ended before an answer was confirmed. No retry."},
            {"通話状態が不明なため終話", "Call state unclear. Call ended."},
            {"通話上限に達し終話", "Call time limit reached. Call ended."},
            {"応答なし・終話を確認", "No answer. Call ended."},
            {"呼出上限時に応答を検出。終話して再試行なし", "Answered at the ringing limit. Call ended without retry."},
            {"終話ボタンを特定できません。Linphoneで通話を終了してください。", "Could not identify the end button. End the call manually in Linphone."},
            {"通話画面が残っています。Linphoneで終話を確認してください。", "The call window is still open. Check Linphone."},
            {"終話操作済みです。Linphoneで確認してください。", "Hangup was already requested. Check Linphone."},
            {"終話ボタンを確認できません。Linphoneを手動で確認してください。", "End button unavailable. Check Linphone manually."},
            {"確認した履歴の行またはLinphoneが変わりました。本人の連絡先を再確認し、補助ツールで接続し直してください。", "The selected history entry or Linphone changed. Verify your contact and reconnect the helper."},
            {"Linphoneの画面を読み取れません。画面を開き直して確認してください。", "Cannot read Linphone. Reopen its window and check again."},
            {"標準のインストール先と異なるLinphoneを検出しました。", "Linphone is running from a nonstandard location."},
            {"Linphoneが複数起動しています。", "More than one Linphone instance is running."},
            {"Linphoneを起動して本人の連絡先か履歴を開いてください。", "Start Linphone and open your contact or history."},
            {"Linphoneのプロセスが変わりました。終話を確認できません。", "Linphone restarted. Call end is unconfirmed."},
            {"Linphoneのメイン画面を1つだけ開いてください。", "Open just one Linphone main window."},
            {"Linphoneに別の画面か通話があります。通話・着信の有無を確認してください。", "Another Linphone window or call is open. Check for active and incoming calls."},
            {"着信または通話中の操作ボタンを検出しました。", "An incoming or active call was detected."},
            {"Linphoneで別の履歴が選択されています。対象の履歴と照合してください。", "A different history entry is selected. Check your entry in Linphone."},
            {"履歴の位置を区別できません。", "The history entries cannot be distinguished by position."},
            {"英語表示のLinphoneに一致する履歴がないか、表記の紛らわしい連絡先があります。", "No exact history match, or similar names exist. Check Linphone in English."},
            {"履歴の発信ボタンを区別できません。", "The call buttons in history cannot be distinguished."},
            {"同名の発信ボタンと履歴の対応を確認できません。本人の履歴だけを表示してください。", "Several call buttons share a name. Show only your own history entry."},
            {"Linphoneで本人の履歴を1件だけ選択してください。発信ボタンは押さないでください。", "Select one history row for your phone in Linphone. Do not click the call button."},
            {"選択した履歴の位置が重なっています。発信を中止しました。", "History rows overlap. The call was cancelled."},
            {"前の通話の終了が未確認です。", "The previous call may still be active."},
            {"本人が確認したLinphone連絡先の表示名を指定してください。", "Use the verified display name of your own Linphone contact."},
            {"対象の発信ボタンを操作できません。", "The selected call button cannot be used."},
            {"発信期限を過ぎました。発信していません。", "The time window expired. No call was placed."},
            {"発信を中止しました。", "The call was cancelled."},
            {"発信後の画面を確認できません。再発信せず、Linphoneで通話を確認してください。", "Call window unconfirmed. Check Linphone before trying again."},
            {"この予約の通話を特定できません。", "Cannot identify the call for this reservation."},
            {"Linphoneを最小化せず、本人の連絡先か履歴を開いてください。", "Restore Linphone and open your contact or history."},
            {"電話の状態を確認できません。Linphoneで通話を確認してください。", "Call status unknown. Check the call in Linphone."},
            {"同じ表示名の履歴を確認できません。もう一度候補を探してください。", "History no longer shows the same name. Search again."}
        };

        public string Rows(int count)
        {
            return English ? "History for rehearsal only · " + count
                : "予行専用の履歴　" + count + " 件";
        }
        public string Text(string text)
        {
            if (String.IsNullOrEmpty(text)) return "";
            string result;
            if (English)
            {
                if (Labels.TryGetValue(text, out result)) return result;
                const string unknown = "電話終了未確認。Linphoneを手動確認してください。再発信しません。";
                const string fault = "状態取得エラーで終話。";
                if (text.StartsWith(unknown, StringComparison.Ordinal))
                    return "Call end not confirmed. Check Linphone now. No retry. " + Text(text.Substring(unknown.Length));
                if (text.StartsWith(fault, StringComparison.Ordinal))
                    return "Status check failed. Call ended. " + Text(text.Substring(fault.Length));
            }
            else
            {
                foreach (var pair in Labels) if (pair.Value == text) return pair.Key;
            }
            var rows = Regex.Match(text, @"\A(?:予行専用の履歴　([0-9]+) 件|History for rehearsal only · ([0-9]+))\z");
            int count;
            if (rows.Success && Int32.TryParse(rows.Groups[1].Value + rows.Groups[2].Value, out count)) return Rows(count);
            return text;
        }
        public string LogState(LogIssue issue, bool selected, bool active)
        {
            if (issue == LogIssue.Storage) return English ? "Cannot save diagnostics" : "診断を保存できません";
            if (issue == LogIssue.Capacity) return English ? "Daily log full" : "本日の記録上限に到達";
            if (issue == LogIssue.Backlog) return English ? "Some entries may be missing" : "一部の記録を保存できない可能性";
            if (active) return English ? "Logging locally · up to 3 days" : "この PC に記録中 ・ 3 日分";
            if (selected) return English ? "Starts when connected" : "接続後に開始 ・ 3 日分";
            return English ? "Off by default" : "既定はオフ ・ この PC のみ";
        }
        public string LogNotice
        {
            get
            {
                return English
                    ? "Optional. No upload. Stores UTC event times, random local booking tags, mode, limits, retries, elapsed times and fixed event codes. No names, SIP addresses, keys, URLs, messages or audio.\n\nUp to 256 KiB per UTC day. When enabled, only today and the previous two days are kept. Cleanup runs on connection and on the next logged day. Turning logging off does not delete existing files. You can delete them manually when disconnected."
                    : "任意の記録です。外部送信はありません。UTC 時刻、匿名の予約記号、動作、上限、再試行、経過時間、定型のイベントコードのみです。名前、SIP アドレス、キー、URL、本文、音声は記録しません。\n\nUTC で 1 日 256 KiB まで。記録を有効にした接続の開始時と日付変更後の最初の記録時に、当日と前 2 日以外の診断ファイルを整理します。オフにしても既存の記録は残ります。切断後に手動で削除できます。";
            }
        }
        public string ConfirmLive(string name)
        {
            return English
                ? "Allow a real call to “" + name + "”?\n\nThis permits one booking, scheduled or immediate. If you enable retry in the extension and there is no answer, it may call once more after 60 seconds.\n\nOnly allow this if you are ready for your phone to ring."
                : "「" + name + "」を宛先に、実際の発信を許可しますか？\n\n予約は 1 件です。今すぐ発信も選べます。拡張でかけ直しを選んだ場合のみ、応答がないと 60 秒後にもう 1 回発信します。\n\n電話を鳴らす準備ができている場合だけ許可してください。";
        }
    }
}
