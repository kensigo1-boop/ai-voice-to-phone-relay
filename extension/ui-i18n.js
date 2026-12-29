import {problemTranslations} from './trace.js';
// Display language is shared by the extension pages. Popup nicknames are separate.
// Re-render labels in place so changing language never requests a device.
export function createLanguage() {
  const key='asacall.uiLanguage';
  const select=document.getElementById('language');
  const labels=Array.from(document.querySelectorAll('[data-en]'), el=>[el,el.textContent]);
  let locale=/^en(?:-|$)/i.test(navigator.language||'') ? 'en' : 'ja';
  try {
    const saved=localStorage.getItem(key);
    if (saved==='en'||saved==='ja') locale=saved;
  } catch { /* Keep this page usable even when storage is unavailable. */ }
  const t=(ja,en)=>locale==='en' ? en : ja;
  function apply() {
    document.documentElement.lang=locale;
    select.value=locale;
    for(const [el,ja] of labels) el.textContent=t(ja,el.dataset.en);
  }
  apply();
  return {
    get locale(){return locale;}, t,
    onChange(render) {
      select.onchange=()=>{
        locale=select.value==='en'?'en':'ja';
        try{localStorage.setItem(key,locale);}catch{}
        apply();
        render();
      };
    }
  };
}

const webProblems=new Map([
  ['muse-web/main-thread',[
    'Museの左側のチャット一覧を開き、メインチャットを選んでから再確認してください。',
    'Open the chat list on the left in Muse, select Main Chat and check again.']],
  ['muse-web/thread-other',[
    'Museでメインチャット以外の選択を検出しました。左の一覧からメインチャットを選び直してください。',
    'Muse indicates a different chat. Select Main Chat in the list on the left.']],
  ['muse-web/thread-ambiguous',[
    'Museで複数の会話が選択中に見えます。切り替えが終わるまで待ち、メインチャットで再確認してください。',
    'Multiple Muse chats appear selected. Wait for the transition to finish and check Main Chat again.']],
  ['muse-web/log-unavailable',[
    'Museのメインチャットと会話欄の対応を確認できません。会話の読み込みが終わってから再確認してください。',
    'The Muse conversation area could not be matched to Main Chat. Wait for it to load and check again.']],
  ['muse-web/dialog-open',[
    'Museにダイアログが開いています。内容を確認し、閉じてから再確認してください。',
    'A dialog is open in Muse. Review and close it, then check again.']],
  ['muse-web/voice-disabled',[
    'Museの通話ボタンはありますが、現在は無効です。画面の案内を確認し、ボタンが有効になってから再確認してください。',
    'The Muse call button is disabled. Check for notices and try again when it is enabled.']],
  ['muse-web/voice-missing',[
    'Museの通話ボタンが見つかりません。メインチャット上部に通話ボタンが表示されているか確認してください。',
    'Muse call button not found. Check for the call button at the top of Main Chat.']],
  ['muse-web/voice-unverified',[
    'Museの通話ボタンを一つに特定できません。別の通話がないか確認し、メインチャットの表示が落ち着いてから再確認してください。',
    'Could not identify a unique Muse call button. Check for another call and wait for Main Chat to finish loading.']],
  ['chatgpt-web/voice-limit',[
    'ChatGPTの無効な音声会話ボタンに利用上限の案内があります。ChatGPTで利用再開の案内を確認してください。',
    'The disabled ChatGPT voice button reports a usage limit. Check ChatGPT for availability.']],
  ['chatgpt-web/voice-disabled',[
    'ChatGPTの音声会話ボタンはありますが、現在は無効です。原因は確認できません。画面の案内を確認し、有効になってから再確認してください。',
    'The ChatGPT voice button is disabled. The cause is unknown. Check for notices and try again when the button is enabled.']],
  ['chatgpt-web/voice-unverified',[
    'ChatGPTの音声開始の表示はありますが、ボタンの識別情報や配置を確認できません。誤操作を防ぐため自動通話を止めました。',
    'A ChatGPT voice label is visible, but the button identity or location could not be verified. Automatic calling is blocked.']],
  ['chatgpt-web/voice-composer',[
    'ChatGPTの開始ボタンはありますが、会話と入力欄の対応が不明です。下書きや添付を保護し、ダイアログを閉じてから空の入力欄で再確認してください。',
    'The ChatGPT voice button was found, but the chat and composer could not be verified. Save drafts and attachments, close dialogs and check again with an empty composer.']],
  ['chatgpt-web/voice-missing',[
    'ChatGPTの音声会話ボタンが見つかりません。既存の個人チャットを開き、入力欄を空にして再確認してください。',
    'ChatGPT voice button not found. Open an existing personal chat, clear the composer and check again.']]
]);
export function webProblem(mode,reason){
  if(typeof mode!=='string'||typeof reason!=='string')return '';
  return webProblems.get(mode+'/'+reason)?.[0]||'';
}

// Worker and Windows helper diagnostics stay local. Only known sentences are
// translated; preserve detailed diagnostics from other versions of the helper.
const messages=new Map([
  ...problemTranslations,
  ...webProblems.values(),
  ['発信許可は使用済みです。補助ツールで停止後、新しく接続してください','This call permission is spent. Disconnect and reconnect the helper.'],
  ['同じ表示名の履歴を確認できません。もう一度候補を探してください。','No history matches the name. Search again in the helper.'],
  ['Linphone の Contacts で自分の連絡先を開き、SIP アドレスが1件だけ表示されているか確認してください。','Select your own Linphone contact with one SIP address.'],
  ['連絡先の画面か宛先が変わりました。本人の連絡先を開き、補助ツールで再接続してください。','The contact card or address changed. Reopen your own contact and reconnect the helper.'],
  ['音声中継を始める前に電話が切れたか、応答を確認できなくなりました。','The phone disconnected or the answer could no longer be verified before audio relay began.'],
  ['AIから先に話すには、実発信で通話の目的と送信許可が必要です。','To ask the AI to speak first, choose a real call and approve the purpose message.'],
  ['AI の操作欄を確認できませんでした。','Could not verify the AI controls.'],
  ['下書きを確認してください','Check the saved draft.'],
  ['Muse の操作欄を確認できませんでした。','Could not verify the Muse controls.'],
  ['対象の会話で、添付や下書きのない空の入力欄を確認してください。','Open the selected conversation. Clear drafts and remove attachments before scheduling.'],
  ['予行完了。待機画面・タブ共有・発信先・空の入力欄を確認しました。送信ボタンは未確認です。入力・送信・発信なし。','Practice complete. Verified idle view, tab sharing, recipient and empty composer. Send button untested. No typing, message or call.'],
  ['予約したAI通話を特定できません。別の通話を切らないよう終了操作を止めました。対象タブで今回の通話が続いていれば手動で終了してください。','The scheduled AI call could not be identified. Automatic hangup was stopped to protect other calls. If this call is still active in the target tab, end it manually.'],
  ['予行完了。待機画面・タブ共有・発信先・空のチャット欄・送信ボタンを確認しました。入力・送信・発信なし。','Practice complete. Verified the idle AI, tab sharing, recipient, empty chat box and Send button. No typing, message or call.'],
  ['目的の予行でチャット欄または送信ボタンを確認できません。入力・送信・発信はありません。','Could not verify the chat box or Send button during practice. No typing, message or call.'],
  ['Linphoneで通話終了を確認','Call end detected in Linphone.'],
  ['メッセージ欄が空か、添付や編集中の内容がないか確認してください。対応した入力欄と送信ボタンが必要です。','Check that the chat box is empty and has no attachments or edits. The input and Send button must be supported.'],
  ['目的を変更する場合は予約を取り消してください','Cancel and create a new schedule to change the purpose.'],
  ['通話の目的を確認できません。チャットを確認してください。自動で再送・発信はしません。','Could not verify the call purpose. Check the chat. No automatic resend or call will follow.'],
  ['通話の目的を送信するには内容の確認と許可が必要です','Review the call purpose and allow it to be sent.'],
  ['通話の目的は300文字以内で入力してください','Keep the purpose to 300 characters or fewer.'],
  ['予行完了。待機画面・タブ共有・発信先を確認しました。発信なし。','Practice complete. The AI screen, tab sharing and recipient were verified. No call was made.'],
  ['手動中継の上限です。電話とAIの終話も確認してください','Manual relay time limit reached. Check that the phone and AI calls have ended.'],
  ['操作により停止しました','Stopped by the user.'],
  ['相手側で通話終了','The other side hung up.'],
  ['Linphoneで通話終了を確認','Linphone showed the call had ended.'],
  ['会話の上限で終話','The call ended at the talk limit.'],
  ['応答確認前に通話が終了しました','The call ended before an answer was confirmed.'],
  ['応答なし。呼び出しを終了しました','No answer. Ringing stopped.'],
  ['応答なし。終話を確認し、最後の1回を待機中','No answer. The first call ended. Waiting for the final retry.'],
  ['応答と時間切れが重なったため終話しました','The call was answered at the time limit and ended.'],
  ['電話の状態を取得できず終話しました','Phone status was unavailable. The call was ended.'],
  ['監視が途絶えたため終話しました','Monitoring was interrupted. The call was ended.'],
  ['補助ツールで停止しました','Stopped in the Windows helper.'],
  ['予期しない通話終了','The call ended unexpectedly.'],
  ['再試行条件が不明です','Retry conditions could not be verified.'],
  ['通話の状態が不明です','Call status is unknown.'],
  ['停止・共有解除のため中止しました','Stopped or sharing ended.'],
  ['解除キーが無効です','Invalid key.'],
  ['Windows補助ツールと通信できません。起動・拡張ID・接続許可を確認してください','Cannot reach the Windows helper. Check that it is running and verify the extension ID and permission.'],
  ['補助ツールの応答が不正です','Unexpected helper response.'],
  ['対象タブが移動しました','The selected tab navigated away.'],
  ['対象タブが閉じられたか、移動しました','The selected tab was closed or navigated away.'],
  ['共有開始の時間切れ','Timed out starting tab sharing.'],
  ['音声共有を開始できません','Could not start audio sharing.'],
  ['音声中継を確認できません','Could not verify the audio relay.'],
  ['AIの終了未確認。対象タブを確認してください','Could not confirm that the AI ended. Check the selected tab.'],
  ['音声共有の停止未確認。Chromeの共有表示を確認してください','Could not confirm audio sharing stopped. Check the sharing indicator in Chrome.'],
  ['通話の終了を確認できません','Could not confirm that the call ended.'],
  ['先に現在の予約を停止してください','Cancel the existing schedule first.'],
  ['AIと対象タブを確認してください','Check the AI and the selected tab.'],
  ['実行方法を指定してください','Choose a mode.'],
  ['Voicemeeter AUX Input を選んでください','Select Voicemeeter AUX Input.'],
  ['本人の発信先を照合してください','Verify your own contact first.'],
  ['30秒後から30日以内を指定してください','Choose a time between 30 seconds and 30 days from now.'],
  ['手動中継のみ利用できます','Only manual relay is available.'],
  ['AIの待機画面で、開始ボタンが1つだけ見えるか確認してください','Check that exactly one Start call button is visible on the idle AI screen.'],
  ['発信先または動作モードが一致しません','The recipient or calling mode does not match.'],
  ['待機中の予約だけ変更できます','Only pending calls can be changed.'],
  ['日時の変更を確認できません','Could not confirm the new time.'],
  ['音声待機の更新に失敗しました','Could not update the audio relay.'],
  ['2分以上遅れたため発信しません','At least two minutes late. No call was made.'],
  ['AIが通話中、または待機画面が不明です','The AI is busy or its call screen is unavailable.'],
  ['発信先が変わりました','The recipient changed.'],
  ['本番発信の許可がありません','The helper has not authorized real calls.'],
  ['AIの通話を開始できません','Could not start the AI call.'],
  ['AIが応答可能な状態になりませんでした','The AI was not ready in time.'],
  ['音声共有が停止しました','Audio sharing stopped.'],
  ['発信できませんでした','The call could not be placed.'],
  ['AIの通話が切断されました','The AI call disconnected.'],
  ['応答後に通話状態が変わりました','Call status changed after the answer.'],
  ['準備処理が中断されました','Setup was interrupted.'],
  ['音声共有が途切れました','Audio sharing was interrupted.'],
  ['補助ツールの予約が解除されました','The Windows helper no longer has this schedule.'],
  ['共有を確認できません','Sharing could not be verified.'],
  ['タブの音声を待っています','Waiting for audio from the tab.'],
  ['タブ共有が終了しました','Tab sharing ended.'],
  ['音声機器が変わりました','The audio devices changed.'],
  ['音声の接続・監視または中継期限が切れました','The audio connection, monitoring or relay time expired.'],
  ['仮想出力を確認できません','Unable to verify the virtual output.'],
  ['Linphoneを起動して本人の連絡先か履歴を開いてください。','Start Linphone and open your contact or history.'],
  ['Linphoneを最小化せず、本人の連絡先か履歴を開いてください。','Keep Linphone visible with your contact or history open.'],
  ['Linphoneで本人の履歴を1件だけ選択してください。発信ボタンは押さないでください。','Select a single history entry for yourself in Linphone. Leave the call button untouched.'],
  ['前の通話の終了が未確認です。','Verify that the previous call ended.'],
  ['同名の発信ボタンと履歴の対応を確認できません。本人の履歴だけを表示してください。','Duplicate names make the call buttons ambiguous. Show only your own history.']
]);
const prefixes=[
  ['変更失敗。予約を解除しました。','Change failed. The schedule was cancelled. '],
  ['AI側を手動確認。','Check the AI tab manually. '],
  ['電話側を手動確認。','Check the phone manually. '],
  ['タイマー解除エラー。','Timer cancellation failed. ']
];
export function diagnostic(text,locale) {
  if(typeof text!=='string')return '';
  if(locale!=='en')return text;
  return text.split(' ／ ').map(part=>{
    const pulse=/^タブの音声を検出（(\d+)秒前）$/.exec(part);
    if(pulse)return 'Tab audio detected '+pulse[1]+' s ago.';
    const pair=prefixes.find(([ja])=>part.startsWith(ja));
    const detail=pair ? part.slice(pair[0].length) : part;
    return (pair?.[1]||'')+(messages.get(detail)||detail);
  }).join(' / ');
}
