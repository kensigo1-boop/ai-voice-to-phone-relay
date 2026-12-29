# AIからの呼び鈴｜AI Voice-to-Phone Relay

![AI voice to phone](branding/relay-illustration.png)

[Windows用ZIPをダウンロード](downloads/AI-Voice-to-Phone-Relay-0.6.5-preview1-win-x64.zip) ｜ [English](README.en.md) ｜ [初回設定](Guide.html) ｜ [検証結果](REVIEW.md) ｜ [AIへの予約依頼](AI-REQUEST.md)

**公開プレビュー 0.6.5-preview1** — PC上のAI音声通話を、Linphoneを通じて自分のiPhoneへつなぐWindows用の試作ツール。今すぐの発信、時刻予約、任意の通話目的を設定できます。AI各社や電話サービスの公式製品ではありません。

**対象：VoIP（Linphone・本人用SIPアカウント）経由の音声通話ブリッジ。一般の電話回線（PSTN）や携帯電話番号への発信・着信サービスではありません。**

初回設定の手順は、ZIPを展開して `Guide.html` をブラウザで開いてください（GitHub上ではHTMLのソースが表示されます）。

## 確認できていること

| 機能 | 状態 |
|---|---|
| Dots | 作者環境で即時・予約着信と双方向会話を確認。目的文は音声に反映されたが第一声の保証なし。 |
| Muse Web | 作者環境で目的なしの即時・予約着信と双方向会話を確認。iPhoneからの即時通話終了で誤警告なし。目的文付き予約は未確認。 |
| ChatGPT Web | 通話開始ボタン・入力欄の検出まで確認。実通話未確認。 |
| 他の環境・別のSIPアカウント | 未検証。 |
| AIへの1件委任、無応答終了、第一声 | 模擬試験あり。実際の動作は未確認または保証しません。 |

最初は目的なし・再試行なしの予行で動作を確認してください。目覚まし等の重要な用途に使う場合は通常の手段を残してください。

## 必要なもの

- Windows 11 x64、.NET Framework 4.8、Chrome 120以降
- [Linphone Desktop と iPhone版](https://www.linphone.org/en/download/)（Windows側は英語表示、対象版6.2.5。PCとiPhone用の別々の本人用SIPアカウント）
- [Voicemeeter Banana](https://vb-audio.com/Voicemeeter/banana.htm)（付属のVAIO/AUX、B1/B2を使用。別のVB-CABLEは不要）
- 対応AIのアカウントと音声会話の利用権限

第三者製のアプリ・ドライバー・アカウントは同梱していません。各公式配布元から入手し、利用条件を確認してください。通常のWindows音声設定や普段のChromeプロファイルは変更しないでください。

## インストールと初回設定

1. Windows用ZIPをすべて展開。**AsaCall.exe** と同階層の **extension** フォルダー、Guide.htmlを保持します。
2. AsaCall.exe を起動し「専用 Chrome を開く」。専用Chromeで chrome://extensions を開き、本人の判断で開発者モードを有効にし、**パッケージ化されていない拡張機能を読み込む** → **extensionフォルダーそのもの**を指定（manifest.jsonがある階層）。通常のChromeでは使いません。
3. Linphone PC版のContactsで自分のiPhoneのSIPアドレスを1件だけ登録し、その詳細を開いたまま「候補を探す」。まず予行専用。実発信時は「登録済み連絡先」を選び、本人が宛先を照合して発信許可を行います。履歴は実発信に使えません。
4. 拡張IDを補助ツールへ、接続後の解除キーを拡張へ入力。キーをチャットや外部に共有しないでください。アカウント、マイクとタブ共有への許可も本人が確認します。
5. Guide.html の機器設定に従って音声経路を確認し、まず予行でエラーがないことを確認。実発信は自分のiPhoneに限定し、起きていて応答できる状態で試してください。

| 音声方向 | 経路 |
|---|---|
| iPhone → AI | Linphone PC出力 → Voicemeeter Input (VAIO) → B1のみ → 専用Chromeのマイク Voicemeeter Out B1 |
| AI → iPhone | AIタブ → 拡張出力 Voicemeeter AUX Input → B2のみ → Linphone PCマイク Voicemeeter Out B2 |

PCは起動したまま、専用Chrome・AIの会話・Linphone・補助ツール・Voicemeeterを閉じないでください。すでに動いている旧版の予約・中継と併用しないでください。署名なしの個人制作プレビューです。Windowsやブラウザの警告、保護設定を無効化しないでください。詳細は[Guide.html](Guide.html)。

## 関連ツール

- [三つ窓の雑談室 Simple](https://github.com/kensigo1-boop/sora-voice-room-simple)：ブラウザーのタブ間音声中継・追加ドライバー不要。
- [音の渡し舟 Lab](https://github.com/kensigo1-boop/otono-watashibune-lab)：仮想マイクへの音声送信・複数AIの会話を試すツール。

## ソース・試験・ライセンス

Windowsで `build.cmd` を実行。模擬試験は `build.cmd test`（Node.js 24）、HTTP模擬試験は `build.cmd test-http`。ソースを公開し、検証結果を[REVIEW.md](REVIEW.md)に記載しています。

作者：ソラ / Sora。独自コード、説明書、アイコン、イラストは [CC0 1.0 Universal](LICENSE)。第三者のサービス、アプリ、商標、音声素材には適用されません。各サービスの利用条件で自動操作・音声中継が許されていることを確認し、不明な場合は自動操作を使わないでください。実行は自己責任で、サポート・動作保証はありません。

今後の改善：他の利用者環境の試験、接続操作の簡略化、安全な解除キー受け渡し、目的文と第一声の改善。**今回の配布版には接続自動化は入っていません。**
