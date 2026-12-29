// The session trace and clipboard export share the same fixed vocabulary.
// Never put error text, URLs, contact details or DOM values in a trace.
const voice=new Map(Object.entries({
  moved:['通話の対象ページが変わりました。','The AI call page changed.'],
  'muse-route':['Muse: チャット表示の構造が変わりました。','Muse: Chat route or pane changed.'],
  'muse-log':['Muse: 会話ログの要素が入れ替わりました。','Muse: Chat transcript element changed.'],
  'muse-marker':['Muse: メインチャットの識別要素が変わりました。','Muse: Main chat marker changed.'],
  'muse-panel':['Muse: 通話コントロールの所在が一致しません。','Muse: Call panel location could not be matched.'],
  'main-thread':['Muse: メインチャットの確認が外れました。','Muse: Main chat identification lost.'],
  'thread-ambiguous':['Muse: チャット候補が複数あります。','Muse: Multiple chat candidates.'],
  'thread-other':['Muse: 別のチャットの表示を検出しました。','Muse: Other chat detected.'],
  'log-unavailable':['Muse: 会話ログを確認できません。','Muse: Chat transcript unavailable.'],
  'voice-unverified':['Muse: 通話操作欄を照合できません。','Muse: Could not verify voice controls.'],
  owner:['この予約とAI通話の対応を確認できません。','Could not match the AI call to this booking.'],
  missing:['通話開始ボタンが見つかりません。','Start call button not found.'],
  busy:['AIの通話がすでに開いています。','An AI call is already open.'],
  multiple:['通話ボタンの候補が複数あります。','Multiple possible call controls found.'],
  conflict:['通話ボタンの表示と機能を照合できません。','Call button indicators do not agree.'],
  disabled:['通話ボタンが操作できない状態です。','The call button is unavailable.'],
  manual:['通話ボタンの手動操作を検出しました。','Manual call control activity detected.'],
  transition:['通話の状態が変わり、同じ通話か確認できません。','Call state changed. Continuity could not be verified.'],
  replaced:['追跡中の通話ボタンが消えたか、入れ替わりました。','The tracked call button disappeared or was replaced.'],
  session:['AI通話の識別情報が変わりました。','AI call identity changed.'],
  'start-timeout':['制限時間内にAI通話の開始を確認できませんでした。','Timed out verifying AI call start.'],
  'end-timeout':['制限時間内にAI通話の終了を確認できませんでした。','Timed out verifying AI call end.'],
  unconfirmed:['開始を確認できないため、AI通話の終了操作を控えました。','Start unconfirmed. Automatic hangup withheld.'],
  exception:['AIの通話画面を確認できませんでした。','Could not check the AI call controls.']
}));
const composer=new Map(Object.entries({
  'draft-active':['前の目的文の処理が残っています。しばらく待ってください。','A previous purpose message is still being processed. Please wait.'],
  'dialog-open':['Dotsのダイアログを閉じてください。','Close the dialog in Dots.'],
  generating:['Dotsが応答中です。完了を待ってください。','Wait for Dots to finish responding.'],
  'editor-missing':['Dotsで入力できるチャット欄が見つかりません。','Could not find an editable chat box in Dots.'],
  'editor-ambiguous':['Dotsにチャット入力欄の候補が複数あります。','More than one possible chat box in Dots.'],
  'editor-not-empty':['Dotsのチャット欄が空ではありません。未送信の内容を確認してください。','The Dots chat box is not empty. Check for unsent content.'],
  'composer-extra':['Dotsの添付・編集中の内容・処理状況を確認してください。','Check Dots for attachments, edits or pending work.'],
  'send-missing':['Dotsのチャット欄に対応する送信ボタンが見つかりません。','Could not find a matching Send button in Dots.'],
  'send-ambiguous':['Dotsの送信ボタンの候補が複数あります。','Multiple possible Send buttons in Dots.'],
  'send-conflict':['Dotsの送信ボタンの表示と機能を照合できません。','Dots Send button indicators do not agree.'],
  'send-enabled':['Dotsの入力欄が空でも送信ボタンが有効です。添付や下書きを確認してください。','Send is enabled on an empty Dots chat box. Check attachments and drafts.'],
  'history-ambiguous':['Dotsの過去の発言と新しい発言を安全に区別できません。','Cannot reliably distinguish new messages from Dots history.'],
  moved:['Dotsの対象ページが変わりました。','The selected Dots page changed.'],
  expired:['Dotsのチャット欄の確認が時間切れになりました。','Timed out checking the Dots chat box.'],
  blocked:['Dotsのチャット欄を確認できません。対象タブからパネルを開き直してください。','Cannot inspect the Dots chat box. Reopen the panel from the selected tab.']
}));
export const voiceProblem=code=>(voice.get(code)||voice.get('exception'))[0];
export const composerProblem=code=>(composer.get(code)||composer.get('blocked'))[0];
export const problemTranslations=[...voice.values(),...composer.values()];
const steps=new Map(Object.entries({
  preflight:['登録の確認を開始','Booking checks started'],
  armed:['登録完了','Booking accepted'],
  due:['指定時刻に向けた処理を開始','Scheduled task started'],
  'ready-request':['Windowsに宛先の再照合を要求','Windows contact verification requested'],
  composer:['チャット欄の確認完了','Composer checked'],
  sharing:['タブ共有を開始','Tab sharing started'],
  ready:['Windows側で発信前の照合完了','Windows preflight passed'],
  purpose:['目的文の表示を確認','Purpose message appeared'],
  'start-request':['AIの開始操作へ進行','AI start requested'],
  'start-click':['AIの開始ボタンを操作','AI start clicked'],
  owned:['この予約のAI通話を識別','AI call matched to booking'],
  'dial-request':['Windowsに発信要求を試行','Dial request attempted'],
  ringing:['Linphoneで呼び出し中の状態を確認','Linphone reported ringing'],
  answered:['Linphoneで応答を検出','Linphone reported an answer'],
  relay:['音声中継を開始','Audio relay enabled'],
  signal:['タブの音声を検出','Tab audio detected'],
  'ai-idle':['AIの待機を確認','AI idle confirmed'],
  'ai-unconfirmed':['AIの終了未確認','AI end unconfirmed'],
  'phone-idle':['Windows側の予約または通話の終了を確認','Windows booking or call ended'],
  'phone-unconfirmed':['Windows側の終了未確認','Windows cleanup unconfirmed'],
  'sharing-off':['タブ共有の停止を確認','Tab sharing off'],
  'sharing-unconfirmed':['タブ共有の停止未確認','Tab sharing stop unconfirmed'],
  retry:['再試行待ち','Waiting for retry'],
  ended:['処理終了','Finished'],
  issue:['要確認','Check required']
}));
for(const [key,label] of voice)steps.set('voice-'+key,label);
for(const [key,label] of composer)steps.set('composer-'+key,label);

const limit=64;
export function mark(j,code){
  if(!steps.has(code))return;
  const now=Date.now();
  j.traceStart??=now;
  const rows=j.trace??=[], attempt=j.attempt===2?2:1;
  if(rows.some(r=>r.code===code&&r.attempt===attempt)||rows.length>=limit)return;
  const offsetMs=now-j.when;
  rows.push({code,attempt,ms:Math.max(0,now-j.traceStart,rows.at(-1)?.ms||0),
    ...(Number.isSafeInteger(offsetMs)&&offsetMs>=0?{offsetMs}:{})});
}
export function traceRows(rows,locale){
  if(!Array.isArray(rows))return [];
  const result=[];
  for(const row of rows.slice(0,limit)){
    if(!steps.has(row?.code)||![1,2].includes(row.attempt)||!Number.isSafeInteger(row.ms)||row.ms<0)continue;
    const {code,attempt,ms,offsetMs}=row;
    result.push({code,attempt,ms,label:steps.get(code)[locale==='en'?1:0],
      ...(Number.isSafeInteger(offsetMs)&&offsetMs>=0?{offsetMs}:{})});
  }
  return result;
}

// Derive each attempt independently. Only durations leave this module.
export function timing(rows,attempt){
  const step=key=>rows.find(r=>r.attempt===attempt&&r.code===key);
  const interval=(a,b)=>{
    const diff=step(b)?.ms-step(a)?.ms;
    return Number.isSafeInteger(diff)&&diff>=0?diff:null;
  };
  const opening=interval('start-request','relay');
  return {
    wait:interval(attempt===2?'retry':'armed','due'),
    start:step('due')?.offsetMs??null,
    check:interval('ready-request','ready'),
    ...(opening===null?{}:{opening}),
    dial:step('dial-request')?.offsetMs??null,
    ringing:step('ringing')?.offsetMs??null
  };
}
