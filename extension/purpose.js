// The popup previews the very same envelope the worker builds. Only the user's
// text is editable. No scheduling fields or recipient identifiers go to the AI.
// A user-visible reference makes today's approved message distinguishable
// even when yesterday's identical request is paged back into view. It is
// never derived from the helper key, user, destination, time, or job ID.
export function newPurposeRef() {
  return [...crypto.getRandomValues(new Uint8Array(10))].map(n=>n.toString(16).padStart(2,'0')).join('');
}
export const validPurposeRef=value=>typeof value==='string' && /^[a-f0-9]{20}$/.test(value);
export function validPurposeText(value){
  if(typeof value!=='string')return false;
  const text=value.trim();
  return !!text&&[...text].length<=300&&!/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(text);
}
export function purposeMessage(purpose, locale, ref='', aiFirst=false, mode='dot') {
  if (!purpose) return '';
  if(ref && !validPurposeRef(ref))throw Error('通話の目的を送信するには内容の確認と許可が必要です');
  const lead = aiFirst ? (locale === 'en'
    ? 'For the next voice session only, please wait one second for audio to connect, then speak first even if I am silent. If I request specific words below, open with those words exactly, before any greeting. Otherwise open with a short remark about my request. Wait for my reply. Save this opening for voice. Do not schedule anything or call anyone.'
    : 'この直後の音声通話では、音がつながるまで最初に1秒ほど待ち、私が無言でもあなたから先に話してください。下に言ってほしい言葉があるときは、挨拶や前置きより先にその言葉をそのまま発言してください。指定がなければ目的に沿って短く声をかけてください。第一声は音声通話で伝え、その後は私の返事を待ってください。予定登録や電話の発信は不要です。')
    : locale === 'en'
    ? 'For the upcoming voice call, please wait until you hear me, then address the following request. Do not create a reminder, schedule anything or place a call.'
    : 'この直後の音声通話で、私の声が聞こえたら次の目的に沿って話してください。予定やリマインダーの登録、電話の発信は不要です。';
  const line = !ref ? '' : locale==='en'
    ? '\nOne-time call reference (do not read aloud) ['+ref+']'
    : '\n今回だけの照合記号（読み上げ不要）['+ref+']';
  const disclosure=!['muse-web','chatgpt-web'].includes(mode)?'':locale==='en'
    ? 'This is an automated message from my approved call schedule. Please save the spoken greeting for voice mode.\n'
    : '本人が承認した通話予約からの自動メッセージです。声かけはボイスモードが始まってからお願いします。\n';
  return disclosure + lead + line + '\n' + purpose;
}

export const PURPOSE_ERROR='通話の目的を確認できません。チャットを確認してください。自動で再送・発信はしません。';
export function approvedMessage(m) {
  if (m.purpose === undefined || m.purpose === '') return '';
  const denied='通話の目的を送信するには内容の確認と許可が必要です';
  if (typeof m.purpose !== 'string') throw Error(denied);
  const text=m.purpose.trim();
  if (!text) return '';
  if (!['dot','muse-web','chatgpt-web'].includes(m.mode)||m.rehearsal!==false||m.purposeConsent!==true||
      !['ja','en'].includes(m.locale)) throw Error(denied);
  if (!validPurposeText(text))
    throw Error('通話の目的は300文字以内で入力してください');
  return purposeMessage(text,m.locale,m.purposeRef,m.aiFirst===true,m.mode);
}
