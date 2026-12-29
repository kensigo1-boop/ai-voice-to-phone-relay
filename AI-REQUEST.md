# AIからの呼び鈴 0.6.5 で AI に予約を任せる

**PC を離れる前に**、本人が専用 Chrome と Windows 補助ツールで1件分の範囲を決めておきます。その後は、拡張の画面を操作できる AI に依頼すれば、本人がもう一度 PC で確定しなくても予約できます。最初は予行で試してください。 **0.6.2〜0.6.5 の委任から実際の着信・通話までは未検証です。** 予行ではチャットへの入力・送信・発信は行いません。

> AIからの呼び鈴で、明日の朝7時に、9時の会議に間に合うよう起こして。Dots から先に話しかけて。事前に許可した範囲で予約を確定して、日時と予約結果を教えて。

「下書きまで」と伝えたときは保存で止めます。AI は利用者が会話で頼んだ内容を読み取って画面を操作します。拡張はチャットを監視せず、依頼者の声や操作者の本人性を判定できません。事前許可が有効な間は、下書きページを操作できる人も条件内の予約を1件確定できます。PC 操作を任せる相手を限定してください。

## 本人の準備

1. [初回の準備](Guide.html) に従い、普段の環境から分離した Chrome で会話を開きます。パネルと下書きの「通話予約」は Dots です。「試験機能」では Muse のメインチャットか、ChatGPT の既存の個人チャットを使います。Muse で会話を特定できないときは左の一覧を開き、メインチャットを選び直します。本人のアカウントと会話を確認し、そのタブで呼び鈴のアイコンを押します。
2. Linphone の Contacts で本人用の登録済み連絡先を展開し、表示名と1件だけの SIP アドレスを照合します。補助ツールで「候補を探す」を押すと、認識できた連絡先の「予行専用」が選ばれます。履歴は予行の表示名照合と結果確認にのみ使えます。**実発信には「登録済み連絡先」を選び、本人が SIP アドレスを確認して許可します。**
   **解除キーは Windows 補助ツールへの接続後に表示されます。** 「AIに1件任せる」では発行されません。新しいキーを専用パネルに貼り付けると宛先だけを自動照合します。手動の「照合する」も使えます。サービス、動作、宛先、仮想出力、呼び出し時間、通話上限を確認して再試行をオフにします。キーを AI に送らないでください。
3. **AIに1件任せる** を開き、表示されたサービスと宛先、時間制限を確認します。最初は「予行」を選び、本人がチェックして **この条件で1件だけ許可** を押します。実発信を選んだ場合は、AI が後で目的を付けた場合の送信、共有、本人への実発信を事前に許可することになります。AI が内容を確定した後の再確認はありません。留守番電話に内容が残る可能性もあります。
4. 許可中の表示と期限を確認します。予約確定も開始時刻も、許可から24時間以内です。開始は30秒以上先に設定します。パネルは閉じても構いません。AI の会話タブ、専用 Chrome、Windows 補助ツール、Voicemeeter、Linphone をそのままにし、PC のスリープを避けます。実発信では必ず本人の連絡先の詳細を開いたままにし、最小化やトレイ格納は避けてください。
5. 委任をやめるときはパネルの **許可を取り消す** を押します。予約が確定済みなら予約を取り消します。タブの閉鎖・移動・再読み込みやブラウザーの再起動後は、再確認が必要です。キー使用後は「次の接続を準備」で切断と再検索を行い、次の実発信の許可を取り直します。

## 操作を頼まれた AI へ

1. 本人が頼んだサービス、日付と時刻、目的の有無、第一声、下書きまでか確定までかを確認します。不明な点があれば本人に確認します。委任の許可を AI 自身で発行しないでください。
2. 専用 Chrome の「AIからの呼び鈴」の **オプション** または通話パネルの **AIと予約の下書き** を開きます。既存の下書きや予約を勝手に取り消さないでください。
3. 本人が選んだサービスを指定し、PC の現地時刻で入力します。**通話だけなら `明日7時` または `YYYY-MM-DD HH:mm`** と日時だけを入力します。「なし（チャット送信なし）」、本人から話す設定を確認してください。目的があるときは `明日7時に、9時の会議に間に合うよう起こして` のように続けます。AI の第一声を依頼するには目的が必要です。通話確認の間に冒頭が欠けたり、通常の挨拶になったりすることがあります。年月日、時刻、タイムゾーン、目的、第一声を照合し、**下書きを保存** を押します。ここでは未予約です。
4. 本人が予約を頼んだときだけ「事前許可で予約」に進みます。必要なら **許可を再確認** を押します。予行か実発信か、許可期限、時間制限、チャット送信の有無と送信する場合の全文を確認します。意図と違うときや許可がないときは下書きを残し、本人に状況を伝えます。
5. 依頼内容とすべて一致したら、本人の依頼があったことにチェックを入れ、**予行を予約** または **この内容で予約を確定** を1回押します。「予行を予約しました」または「電話の予約が確定しました」と表示されてから、本人にサービス、日時、予行か実発信かを報告します。応答を確認できない場合は再操作せず、通話パネルの予約状態を確認してください。

## 下書きと入力の保存

保存した下書きは、目的文を含めて専用プロフィール内に1件保存され、反映・予行・ブラウザー再起動でも残ります。その下書きから実発信を予約したとき、または明示的に削除したときに消えます。日時が過ぎていても手動で反映し、時刻を修正できます。

途中の入力と解除キーはブラウザーのセッションメモリだけに保持します。同じ会話タブのアイコンからパネルを開き直します。復元後は発信先を再照合してください。発信許可や「今すぐ」は復元しません。「入力をクリア」と「下書きを削除」は別の操作です。

## English

**Before leaving the PC**, open the chosen conversation in dedicated Chrome and click the bell icon. Both the panel and draft page list Dots under Scheduled calling. Muse Web and ChatGPT Web appear under Experimental. Use Main Chat in Muse or an existing personal chat in ChatGPT. If the extension cannot identify the Muse chat, open the list on the left and select Main Chat again. For live calls, leave your own saved contact expanded in Linphone with exactly one verified SIP address. The owner must approve it in the helper. History is for checking display names in practice and reviewing results only. See the [setup guide](Guide.html). Only the Windows helper issues the session key when it connects. Paste a new key in the dedicated panel for an automatic recipient check or select **Verify**. Review the service, audio, recipient and limits. Keep the key out of chat. Turn retries off. Open **Delegate one booking to an AI** and select **Enable one booking** after reviewing the scope. Start with practice. A live grant includes any purpose message added later, audio sharing and one real call without another approval. The extension cannot identify the operator or verify a spoken instruction. Allow only trusted computer access.

Keep the source tab, browser, helper, Voicemeeter and Linphone open and the PC awake. Both registration and scheduled start must fall within 24 hours of the grant. Revoke unused permission in the panel. Cancel already scheduled calls separately. Once a key is spent, **Prepare next session** disconnects and searches again. Permission does not carry over.

An authorized AI operator can open **Draft with AI** or the extension options, enter `tomorrow at 7 am wake me for my meeting`, review the service, PC time zone, purpose and first speaker, then save. For a call alone, enter only `tomorrow at 7 am` or `YYYY-MM-DD HH:mm`. Check for **None · No chat message**. The user speaks first. Asking the AI to speak first requires a purpose. Verification may clip the opening words, and the AI can still give its usual greeting. Only if the user requested a booking, review the permission and any message, acknowledge the instruction, then select **Schedule practice** or **Confirm scheduled call** once. Confirm success from the receipt. Never retry an uncertain registration. The operator must not issue its own permission.

Saved drafts remain local until used for a real booking or explicitly deleted. Practice preserves them. In-progress panel fields and the key are restored only within the same browser session and source tab. Check the recipient again. Consent and immediate calling are never restored.

**Live calls from delegated bookings remain unverified on 0.6.2 through 0.6.5.**

Practice never enters a chat message, sends it or places a call.
