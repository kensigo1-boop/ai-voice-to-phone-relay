import {validToken, validTab, validTime, virtualLabel, virtualDefault} from './core.js';
import {createLanguage, diagnostic} from './ui-i18n.js';
import {traceRows,timing} from './trace.js';
import {purposeMessage,newPurposeRef,validPurposeText} from './purpose.js';
import {formKey,bindingKey} from './panels.js';

const $ = id => document.getElementById(id);
const language=createLanguage();
const {t}=language;
const isWeb=mode=>['muse-web','chatgpt-web'].includes(mode);
const automatic=mode=>mode==='dot'||isWeb(mode);
const service=mode=>isWeb(mode)?mode.slice(0,-4):mode;
const nameOf=mode=>({dot:'Dots',chatgpt:'ChatGPT',muse:'Muse',other:t('その他のAI','Other AI')})[service(mode)];
// Keep display-only names out of job state, outgoing messages and diagnostics.
const nickKey=mode=>'asacall.nickname.'+service(mode);
const validName=value=>typeof value==='string'&&value.length<=48&&
  !/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value);
function nickname(mode){
  try{
    const value=localStorage.getItem(nickKey(mode));
    return validName(value)?value.trim():'';
  }catch{return '';}
}
function loadName(){
  $('nickname').value=nickname($('mode').value);
  $('names').open=false;
  announce('nicknameIssue','');
}
function saveName(){
  const key=nickKey($('mode').value), value=$('nickname').value.trim();
  if(!validName(value)){
    announce('nicknameIssue',t('呼び名を保存できません。短くするか、特殊な制御文字を除いてください。','Name not saved. Shorten it or remove control characters.'));
    return;
  }
  try{
    if(value)localStorage.setItem(key,value);else localStorage.removeItem(key);
    announce('nicknameIssue','');
  }catch{announce('nicknameIssue',t('このプロフィールに呼び名を保存できません。','Could not save the name in this profile.'));}
}
let probeResult=null;
function renderProbe(visible,okTab){
  $('museWeb').hidden=!visible;
  $('inspectMuse').disabled=!visible||!okTab||!available||!!busy;
  announce('inspectMuse',busy==='inspectMuse'?t('操作欄を確認中…','Checking controls…'):t('操作欄を確認（通話・送信なし）','Check controls without calling or sending'));
  const r=visible&&probeResult;
  $('museResult').classList.toggle('invalid',!!r&&(r.activeCall||!r.voiceReady||!r.composerReady||r.sendReady));
  if(r&&$('mode').value==='dot'){
    announce('museResult',[
      r.voiceReady?t('通話開始ボタンを確認しました。','Start call button detected.'):'',
      r.composerReady?t('空のチャット欄と無効な送信ボタンを確認しました。','Found an empty chat box and a disabled Send button.'):'',
      diagnostic(r.problem,language.locale)||(!r.voiceReady||!r.composerReady?t('Dotsの操作欄を確認できませんでした。','Could not verify Dots controls.'):''),
      t('入力・送信・通話操作はしていません。','No typing, sending or call actions.')
    ].filter(Boolean).join('\n'));
    return;
  }
  if(r?.problem&&!r.activeCall){
    announce('museResult',diagnostic(r.problem,language.locale));
    return;
  }
  announce('museResult',!r?'':[
    r.activeCall?t('通話中のため開始できません。','A call appears active. Do not start another.')
      :r.voiceReady?t('通話開始ボタンを確認しました。','Start call button detected.')
      :t('通話開始ボタンを特定できません。通話中の場合も終了ボタンは未確認です。','Could not identify a Start call button. If a call is active, its End button is unverified.'),
    r.sendReady?t('下書きの送信ボタンを確認しました。送信していません。予約前に下書きを消してください。','Send button detected for your draft. Nothing was sent. Clear your draft before scheduling.')
      :r.composerReady?t('空の入力欄を確認しました。','Empty composer detected.')
      :t('空の入力欄を確認できません。','Could not verify an empty composer.'),
    r.activeCall?(r.endReady?t('終了ボタンを検出しました。操作はしていません。','End call button detected. No action taken.')
      :t('終了ボタンを特定できません。','Could not identify an End call button.')):'',
    r.sendReady?t('送信操作・終話操作・第一声は未確認です。','Sending, hangup and the first greeting remain untested.')
      :t('送信ボタン・終話操作・第一声は未確認です。','Send button, hangup and the first greeting remain untested.')
  ].filter(Boolean).join('\n'));
}
const phases = {idle:'予約なし', arming:'準備中', armed:'予約待機中', retry:'かけ直し待ち',
  starting:'開始準備中', calling:'呼び出し中', connected:'通話中', manual:'音声中継中',
  done:'終了', error:'要確認'};
const englishPhases = {idle:'No schedule',arming:'Setting up',armed:'Scheduled',retry:'Retry pending',
  starting:'Starting',calling:'Ringing',connected:'Connected',manual:'Relaying audio',
  done:'Finished',error:'Check status'};
const timeLabel = value => new Date(value).toLocaleString(t('ja-JP','en-GB'), {
  month:'numeric', day:'numeric', weekday:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23'
});
const send = async data => {
  const generic=t('補助ツールまたは拡張機能の応答を確認できません。','The extension or helper did not respond.');
  let r;
  try { r=await chrome.runtime.sendMessage({to:'worker', ...data}); }
  catch { throw Error(generic); }
  if (!r?.ok) {
    // Do not surface a payload echoed by a failed transport in a diagnostic.
    const detail=typeof r?.error==='string' ? r.error : '';
    if((data.purpose&&detail.includes(data.purpose))||(data.purposeRef&&detail.includes(data.purposeRef)))throw Error(generic);
    throw Error(diagnostic(detail,language.locale) || generic);
  }
  return r;
};
let tab, state, paired, editing = false, busy = '', revision = 0, polling = false, available = false;
const running = () => !!state && !['idle','done','error'].includes(state.phase);
const manual = () => !editing && !automatic($('mode').value);
const dry = () => editing ? state.rehearsal === true : !manual() && $('action').value === 'dry';
const immediate = () => !editing && (manual() || $('now').checked);
const retry = () => !manual() && !dry() && $('retry').checked;
const selectedTime = () => new Date($('when').value).getTime();
const purposeText = () => editing || manual() ? '' : $('purpose').value.trim();
const livePurpose = () => dry() ? '' : purposeText();
const aiFirst = () => !editing && automatic($('mode').value) && $('action').value==='live' &&
  !$('aiFirst').disabled && $('aiFirst').checked && !!livePurpose();
let reviewedMessage='', purposeRef='', imported=null;
let rememberedSink='',restored=false;
const session=chrome.storage?.session;
const sourceId=Number(new URLSearchParams(globalThis.location?.search||'').get('source'));
const savedKey=formKey(sourceId);
// Keep credentials in the extension session, never in an on-disk draft or URL.
// No check mark granting a call, message or delegation survives a reopen.
function remember(){
  if(!session||!tab||editing||running()||!available||!sourceId)return;
  const form={url:tab.url,mode:$('mode').value,action:$('action').value,when:$('when').value,
    purpose:$('purpose').value,aiFirst:$('aiFirst').checked,imported,
    ring:$('ring').value,minutes:$('minutes').value,retry:$('retry').checked,
    sink:$('sink').value||rememberedSink,token:$('token').value};
  session.set({[savedKey]:form}).catch(()=>announce('recovery',t('入力を保持できませんでした。','Fields could not be saved.')));
}
async function restore(){
  if(!session||!tab||running()||!sourceId)return;
  const form=(await session.get(savedKey))[savedKey];
  if(!form||form.url!==tab.url)return;
  if(form.imported&&state?.draft?.id!==form.imported.id){
    await session.remove(savedKey);return;
  }
  for(const k of ['mode','action','when','purpose','ring','minutes','token'])$(k).value=form[k];
  rememberedSink=form.sink;imported=form.imported||null;
  $('retry').checked=!!form.retry;$('aiFirst').checked=!!form.aiFirst;
  $('later').checked=true;$('now').checked=false;
  clearApproval();loadName();restored=true;render();
}
function forgetFields(){
  restored=false;rememberedSink='';
  if(session&&sourceId)session.remove(savedKey).catch(()=>{});
}
const previewMessage = text => purposeMessage(text,language.locale,purposeRef,aiFirst(),$('mode').value);
function clearApproval(){
  reviewedMessage='';
  $('grantConsent').checked=false;
  $('purposeConsent').checked=$('confirm').checked=false;
}
function reviewMatches(text){
  return !text || !!(purposeRef && $('purposeConsent').checked &&
    reviewedMessage===previewMessage(text) &&
    $('purposePreview').textContent===reviewedMessage);
}
function purposeFields(){
  const text=purposeText();
  const length=[...text].length;
  const invalid=!!text && !validPurposeText(text);
  const show=$('action').value==='live' && !!text && !invalid;
  $('purposeSection').hidden=manual()||editing;
  $('purpose').disabled=manual()||editing;
  $('purposeCount').textContent=length+' / 300';
  $('purposeCount').classList.toggle('invalid',invalid);
  $('purpose').setAttribute('aria-invalid',String(invalid));
  $('purposeHint').textContent=length>300 ? t('通話の目的は300文字以内で入力してください。','Keep the purpose to 300 characters or fewer.')
    : invalid ? t('使用できない文字があります。通話の目的を入力し直してください。','Please retype the purpose to remove unsupported characters.')
    : dry() && isWeb($('mode').value) ? t('予行では空のチャット欄を確認します。入力・送信はせず、送信ボタンは未確認です。','Practice checks the empty composer. No typing or sending. The Send button remains untested.')
    : dry() ? t('入力すると予行でチャット欄と送信ボタンの有無も確認します。文章はこの画面に留まり、チャットへの入力も送信もしません。','Type here to check whether the chat box and Send button can be found in practice. The text stays here. Nothing is typed into chat or sent.')
    : t('空欄なら送信しません。過去の投稿と区別するため、目的と使い捨ての照合記号が会話履歴に残ります。','Leave blank to skip sending. Your purpose and a one-time reference stay in chat history to distinguish this post from earlier ones.');
  $('previewArea').hidden=$('purposeAgreement').hidden=!show;
  $('purposeConsent').disabled=!show;
  $('aiFirstArea').hidden=$('aiFirst').disabled=!show;
  if(!show)$('aiFirst').checked=false;
  if(!show)purposeRef='';
  else if(!purposeRef)purposeRef=newPurposeRef();
  const preview=show ? previewMessage(text) : '';
  announce('purposePreview',preview);
  if (!show || reviewedMessage!==preview) {
    reviewedMessage='';
    $('purposeConsent').checked=false;
  }
  $('purposeConsentText').textContent=immediate()
    ? t('上の全文を確認しました。開始時にこのチャットへ1回だけ送ることを許可します。','I reviewed the message above. Send it once to this chat when I start the call.')
    : t('上の全文を確認しました。予約時刻にこのチャットへ1回だけ送ることを許可します。','I reviewed the message above. Send it once to this chat at the scheduled time.');
  return !invalid && reviewMatches(livePurpose());
}
function announce(id, text) {
  if ($(id).textContent !== text) $(id).textContent = text;
}

function alertText(s = '') {
  $('message').textContent = s;
  $('message').hidden = !s;
}
function setTime(ms = Math.ceil((Date.now()+120000)/60000)*60000) {
  const d = new Date(ms);
  $('when').value = new Date(ms-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
function resetPair() {
  paired = null;
  $('recipient').className = 'hint';
  $('recipient').textContent = t('新しい解除キーを貼り付けると、このPCで宛先だけを照合します。発信はしません。','Paste a fresh key to verify the contact on this PC. This does not place a call.');
}
function showRecipient() {
  if(!paired)return resetPair();
  $('recipient').className = 'hint verified';
  $('recipient').textContent = t('照合済み　','Verified · ') + paired.recipient +
    (paired.live ? t('（発信許可あり）Linphoneでご自身の宛先か確認してください。',' · Calls enabled. Check this is your contact in Linphone.')
                 : t('（予行専用）',' · Practice only'));
}
function resetForm() {
  editing = false;
  imported=null;
  probeResult=null;
  purposeRef='';
  $('token').value = '';
  $('purpose').value = '';
  $('purposePreview').textContent = '';
  $('aiFirst').checked = false;
  clearApproval();
  $('retry').checked = false;
  $('later').checked = true;
  $('action').value = 'dry';
  $('ring').value = 45;
  $('minutes').value = 5;
  $('advanced').open = false;
  setTime();
  resetPair();
}
function settingsSummary() {
  const limit = $('minutes').value + t('分まで',' min max');
  if (manual()) return limit;
  return t('呼出 ','Ring ') + $('ring').value + t('秒 ・ ',' s · ') + limit +
    (retry() ? t(' ・ 再試行1回',' · Retry once') : t(' ・ 再試行なし',' · No retry'));
}
function draftReady(){
  return available&&!running()&&!editing&&!busy;
}
function renderDraft(){
  $('draftArea').hidden=running()||editing;
  const d=state?.draft;
  const correctTab=d&&tab&&validTab(tab.url,d.mode);
  $('draftOpen').disabled=!draftReady();
  $('draftBox').hidden=!d&&!imported;
  $('draftControls').hidden=!d;
  $('draftApply').disabled=!draftReady()||!correctTab||!!$('purpose').value;
  $('draftApply').hidden=!!imported&&d?.id===imported.id;
  $('draftRemove').disabled=!draftReady()||!d;
  announce('draftLabel',d&&!imported?t('下書きあり・未予約','Draft ready · Not booked'):
    imported?t('反映済み・未予約','Applied · Not booked'):t('日時と目的をまとめて入力','Enter time and purpose'));
  if(!d){
    announce('draftSummary',!imported?'':t('下書きを反映しました。まだ予約されていません。','Draft applied. Nothing scheduled yet.'));
    announce('draftHint','');
    return;
  }
  const at=new Date(d.when).toLocaleString(t('ja-JP','en-GB'),{dateStyle:'medium',timeStyle:'short',timeZone:d.zone});
  announce('draftSummary',nameOf(d.mode)+' · '+at+' · '+d.zone+
    (d.aiFirst?t(' ・ AIから先に',' · AI first'):t(' ・ 本人から先に',' · You first')));
  announce('draftHint',!correctTab?t(nameOf(d.mode)+' の待機タブでパネルを開き直してください。','Reopen on the idle '+nameOf(d.mode)+' tab.'):
    imported?t('反映済み。下書きは実発信の予約確定または削除まで残ります。','Applied. The draft stays until you book a real call or delete it.'):
    $('purpose').value?t('入力済みの目的は上書きしません。反映するには先に目的を空にしてください。','Clear the current purpose before applying a draft.'):
    t('反映すると予行・再試行なしに戻ります。下書きは残ります。','Apply in practice mode with no retry. The draft is kept.'));
}
function renderGrant(okTab,live){
  const g=state?.grant, mode=$('mode').value;
  $('memoryRow').hidden=editing;
  announce('recovery',restored?t('入力を復元しました。発信先と許可を再確認してください。','Fields restored. Recheck contact and permissions.'):
    t('同じAIタブから入力を再開できます。','Reopen from this AI tab to resume.'));
  $('delegateArea').hidden=running()||editing||(!g&&manual());
  $('grantTick').hidden=$('grantAllow').hidden=!!g;
  $('grantRevoke').hidden=!g;
  $('delegateArea').dataset && ($('delegateArea').dataset.live=(g?.live??live)?'yes':'no');
  $('grantAllow').disabled=!okTab||!!g||!draftReady()||!$('grantConsent').checked||
    !paired||!$('sink').value||!automatic(mode)||!!retry()||(live&&!paired.live);
  if(g){
    $('delegateDetails').open=true;
    announce('grantScope',nameOf(g.mode)+' · '+(g.live?t('実発信・目的送信','Real call and message'):t('予行のみ','Practice only'))+
      t('を1件許可中。期限 ',' · One booking until ')+timeLabel(g.expires)+t('。まだ予約されていません。',' · Not yet scheduled.'));
    return;
  }
  announce('grantScope',!okTab?t('対象のAIタブから開いてください。','Open from the chosen AI tab.'):
    !paired?t('Windows補助ツールで接続を開始し、解除キーをコピーして「発信先の確認」で照合してください。「AIに1件任せる」からはキーを発行しません。','Connect in the Windows helper. Copy the key and use Verify recipient. Delegation does not issue a key.'):
    !$('sink').value?t('仮想出力を選択してください。','Choose a virtual output.'):
    live&&!paired.live?t('Windows側の実発信許可が必要です。','Enable calling in the Windows helper first.'):
    retry()?t('委任する場合は、再試行をオフにしてください。','Turn off retries to delegate.'):
    nameOf(mode)+' → '+paired.recipient+' · '+settingsSummary());
  announce('grantTerms',live?
    t('24時間以内にこのタブと宛先で1件、音声共有と予約発信を許可します。目的がある場合はチャット送信も許可します。本人の再確認なしで電話がかかります。','Allow one call within 24 hours on this tab and contact, with tab sharing and a chat message if a purpose is provided. The call will not ask for another confirmation.'):
    t('24時間以内に、このタブの音声共有を含む予行予約を1件許可します。送信・発信なし。','Allow one practice booking with tab sharing within 24 hours. No message or call.'));
}
function renderTrace(){
  const rows=traceRows(state.trace,language.locale);
  $('jobTrace').hidden=!rows.length;
  if(!rows.length)return;
  const has=code=>rows.some(r=>r.code===code);
  const dialing=has('dial-request');
  const outcome=has('answered')?t('Linphoneで応答を検出','Linphone detected an answer')
    :has('ringing')?t('Linphoneで呼び出しを確認','Linphone reported ringing')
    :dialing?t('発信要求を試行・呼び出し未確認','Dial requested, ringing unconfirmed')
    :t('発信要求の記録なし','No dial request recorded');
  announce('traceSummary',t('診断記録 · ','Diagnostics · ')+outcome);
  const times=timing(rows,state.attempt||1);
  const immediate=state.immediate&&state.attempt!==2;
  const seconds=ms=>(ms/1000).toFixed(3)+t('秒',' s');
  const concise=[
    !immediate&&times.wait!==null?t('登録後の待機 ','Time waiting ')+seconds(times.wait):'',
    !immediate&&times.start!==null?t('指定時刻から処理開始まで ','Start after scheduled time ')+seconds(times.start):'',
    times.check!==null?t('Windowsの照合（通信込み） ','Windows check incl. transport ')+seconds(times.check):'',
    times.dial!==null?(immediate?t('操作から発信要求まで ','Request to dial '):t('指定時刻から発信要求まで ','Dial request after scheduled time '))+seconds(times.dial):'',
    times.ringing!==null?(immediate?t('操作から呼出確認まで ','Request to ringing '):t('指定時刻から呼出確認まで ','Ringing after scheduled time '))+seconds(times.ringing):'',
    state.aiFirst&&times.opening!==undefined?t('AIの開始操作から中継開始まで ','AI start request to audio relay ')+seconds(times.opening):''
  ].filter(Boolean);
  announce('traceTiming',concise.join('\n'));
  announce('traceRows',t('登録開始からの累計（待機を含む）','Elapsed since registration, including wait')+'\n'+
    rows.map(r=>(state.attempt===2?'#'+r.attempt+'  ':'')+'+'+seconds(r.ms)+'　'+r.label).join('\n'));
  announce('traceHint',dialing?t('iPhoneへの着信と双方向の音声は、実際の端末で確認してください。','Verify ringing and two-way audio on the iPhone itself.'):'');
}
$('copyTrace').onclick=async()=>{
  // Rebuild from the allowlist. UI text, helper errors and job fields can contain private data.
  const rows=traceRows(state?.trace,'en');
  if(!rows.length)return;
  const kind=!automatic(state.mode)?'manual':state.rehearsal?'practice':'live';
  const timing=state.immediate?'immediate':'scheduled';
  const lines=rows.map(r=>'#'+r.attempt+' registered+'+r.ms+'ms '+r.code+
    (r.offsetMs===undefined?'':' target+'+r.offsetMs+'ms'));
  try{
    await navigator.clipboard.writeText(['AI Voice-to-Phone Relay '+kind+' '+timing,...lines].join('\n'));
    announce('traceNotice',t('診断記録をコピーしました。','Diagnostics copied.'));
  }catch{
    announce('traceNotice',t('診断記録をコピーできませんでした。','Could not copy diagnostics.'));
  }
};
function progress(phase) {
  const manualJob = state.mode && !automatic(state.mode);
  $('jobTitle').textContent = phase==='error' ? t('確認が必要です','Check the issue below')
    : phase==='done' ? t('前回の結果','Last result')
    : manualJob ? t('手動中継','Manual relay')
    : state.rehearsal ? t('予行練習 ・ 発信なし','Practice · No call') : t('実際に電話をかけます','Real phone call');
  $('attempt').textContent = state.attempt > 1 ? t('再試行','Retry') : '';
  $('jobTime').textContent = state.when ? timeLabel(state.when) : '';
  announce('jobKind',!state.mode||manualJob?'':[
    state.rehearsal?t('予行','Practice'):t('実発信モード','Real call mode'),
    state.immediate?t('今すぐ','Immediate'):t('時刻予約','Scheduled')
  ].join(' · '));
  const alias=running()?nickname(state.mode):'';
  const serviceLabel=nameOf(state.mode);
  $('jobRoute').textContent = [alias?serviceLabel+' · '+alias:serviceLabel, state.recipient].filter(Boolean).join(' → ');
  $('jobOptions').textContent = state.limit ? (manualJob ? '' : t('呼出 ','Ring ') + state.ring + t('秒 ・ ',' s · ')) +
    t('上限 ','Limit ') + state.limit/60 + t('分',' min') + (state.retry ? t(' ・ 再試行1回',' · One retry') : '') : '';
  $('jobPurpose').textContent = state.purposeSent ? t('目的が自分の発言としてチャットに表示されました。','Your purpose appeared in the chat as your message.')
    : !state.hasPurpose ? '' : phase==='armed' ? t('通話の目的は予約時刻に1回だけ送信します。','The purpose will be sent once at the scheduled time.')
    : phase==='error' ? t('目的の送信状況はチャットでご確認ください。','Check the chat to see whether the purpose was sent.')
    : phase==='done' ? t('目的がチャットに表示されたことは確認していません。','The purpose was not confirmed in the chat.')
    : t('通話の目的あり','Call purpose included');
  const opening = !state.aiFirst ? ''
    : phase==='calling' ? t('電話の応答を待ち、つながってからAI通話を始めます。最初は少し無音になることがあります。','Waiting for an answer before starting the AI call. You may hear a short pause.')
    : phase==='connected' ? t('AIに先に話すよう依頼しました。第一声が届いたかは確認できません。','The AI was asked to speak first. The greeting cannot be verified.')
    : phase==='done'||phase==='error' ? t('AIから先に話す設定でした。第一声が届いたかは確認できません。','You chose to have the AI speak first. The greeting cannot be verified.')
    : t('応答後にAIから先に話す設定です。AIの起動中は少し無音になることがあります。','The AI will be asked to speak first after you answer. There may be a short pause while it starts.');
  announce('jobOpening',opening);
  $('signal').textContent = diagnostic(state.signal,language.locale);
  const tip = editing ? t('確定するまで元の予約が有効です。AI・発信先・通話の目的・話す順番を変えるには取り消して新しく予約してください。','The original schedule remains active until you save. Cancel and create a new schedule to change the AI, recipient, purpose or who speaks first.')
    : manualJob ? t('電話・AIの通話は手動で終了してください。','End both calls manually.')
    : phase==='armed'||phase==='retry' ? t('タブの音声は送信を止めて待機中です。PCをスリープさせず、対象タブと補助ツールを開いたままにしてください。','Audio is muted while waiting. Keep the PC awake and leave the selected tab and Windows helper open.')
    : phase==='done'||phase==='error' ? t('電話とAIの通話、音声共有が終了しているか確認してください。','Verify that the phone call, AI call and audio sharing have all ended.') : '';
  const keyTip=phase==='done'&&!state.rehearsal&&state.trace?.some(r=>r.code==='ringing')
    ?t('次は補助ツールで「次の接続を準備」を押し、宛先を確認して再接続後、新しい解除キーを貼り付けてください。',
       'Choose “Prepare next session” in the helper. Verify your contact, reconnect and paste the new key.'):'';
  announce('jobNote', [diagnostic(state.note,language.locale), tip,keyTip].filter(Boolean).join('\n'));
  renderTrace();
}
function render() {
  $('automaticGroup').label=t('通話予約','Scheduled calling');
  $('experimentalGroup').label=t('試験機能','Experimental');
  $('manualGroup').label=t('手動中継のみ・予約なし','Manual relay only · No scheduling');
  const active = running();
  const form = !active || editing;
  const live = !manual() && !dry();
  const wantsJob = busy === 'arm' || busy === 'edit';
  const phase = state?.phase;
  const okTab = tab && validTab(tab.url, $('mode').value);
  const muse = !active && !editing && $('mode').value==='muse';
  const web = !active && !editing && isWeb($('mode').value);
  const simOnly = muse && !okTab;
  document.body.dataset.state = !available || phase === 'error' ? 'error' : active ? 'working' : 'idle';
  announce('phase', wantsJob ? t('設定を確認中…','Checking settings…')
    : !state ? t('状態を確認中…','Checking status…')
    : !available ? t('接続を確認中','Reconnecting') : t(phases[phase],englishPhases[phase]));
  $('check').textContent = busy==='check' ? t('照合中…','Checking…') : t('照合する','Verify');
  $('language').disabled=!!busy;
  const isLive = active ? phase!=='manual' && automatic(state.mode) && !state.rehearsal : live;
  const badge=simOnly ? t('模擬試験','Simulator') : isLive ? t('実発信','Real call')
    : (active ? !automatic(state.mode) : manual()) ? t('手動','Manual') : t('発信なし','No call');
  announce('badge', (phase==='done'||phase==='error'?t('次の設定 · ','Next · '):'')+badge);
  $('badge').classList.toggle('live', isLive);
  $('settings').hidden = !form || wantsJob;
  $('consent').hidden = $('actions').hidden = !form || wantsJob || simOnly;
  $('museLab').hidden = !muse;
  if(!muse)$('museLab').open=false;
  $('capability').hidden=active||editing||manual();
  announce('capability',web?($('mode').value==='muse-web'?t('作者環境で目的なしの実通話を確認。他環境と目的文は未検証。まず予行をお試しください。','Purpose-free live calls confirmed in the author’s setup. Other setups and purpose messages unverified. Start with practice.'):t('試験機能です。操作欄は確認済みですが実通話は未検証です。まず予行をお試しください。','Experimental. Controls detected; live calls unverified. Start with practice.')):
    t('作者環境でDotsのiPhone着信・双方向会話を確認。他環境は未検証です。','Dots iPhone calls and two-way speech confirmed in the author’s setup. Other setups unverified.'));
  $('museSim').disabled = !muse || !available || !!busy;
  renderProbe(web||(!active&&!editing&&$('mode').value==='dot'&&okTab),okTab);
  renderDraft();
  renderGrant(okTab,live);
  const purposeReady=purposeFields();
  $('settings').disabled = !available || !!busy;
  $('confirm').disabled = !available || !!busy || !purposeReady || simOnly || (web&&!okTab);
  $('arm').disabled = $('confirm').disabled || !$('confirm').checked;
  $('discard').hidden = !editing;
  $('discard').disabled = !!busy;
  $('stop').hidden = !active && !wantsJob && available;
  $('stop').disabled = busy === 'stop';
  $('stop').textContent = busy === 'stop' ? t('停止を確認中…','Stopping…')
    : phase === 'manual' ? t('手動中継を停止','Stop manual relay')
    : phase === 'armed' || phase === 'retry' ? t('予約を取り消して共有を停止','Cancel schedule and stop sharing')
    : t('予約・通話・中継を停止','Stop schedule, call and relay');
  $('progress').hidden = !state || phase === 'idle';
  $('edit').hidden = editing || phase !== 'armed';
  $('edit').disabled = !available || !!busy;
  if (!$('progress').hidden) progress(phase);
  if (!form) return;
  $('source').hidden = editing;
  const alias=nickname($('mode').value);
  announce('nicknameCaption',alias?t('呼び名　','Nickname · ')+alias:t('呼び名を設定（任意）','Set a nickname (optional)'));
  const serviceLabel=nameOf($('mode').value);
  announce('nicknameLabel',t(serviceLabel+' の呼び名','Nickname for '+serviceLabel));
  $('audio').hidden = editing || simOnly;
  $('callSettings').hidden = $('notice').hidden = simOnly;
  $('kind').hidden = $('schedule').hidden = manual();
  $('manualNote').hidden = !manual() || simOnly;
  $('manualLabel').hidden = !manual();
  announce('manualKind', simOnly ? t('オフライン模擬試験','Offline simulator')
    : muse ? t('模擬試験・手動中継','Simulator · Manual relay') : t('手動で音声中継','Manual audio relay'));
  $('pairing').hidden = manual() || editing;
  $('dateRow').hidden = immediate();
  $('timing').hidden = editing;
  $('target').classList.toggle('invalid', !okTab && !simOnly);
  $('target').textContent = okTab ? t('対象タブ　','Selected tab · ') + new URL(tab.url).hostname + '　' + (tab.title || '')
    : web&&$('mode').value==='chatgpt-web'?t('ChatGPT の既存の個人チャット（/c/…）で拡張アイコンを押してください。','Click the extension icon on an existing personal ChatGPT conversation (/c/…).')
    : web ? t('専用 Chrome で https://muse.ai/ のメイン画面を開き、このパネルを開き直してください。','Open https://muse.ai/ in your dedicated Chrome profile and reopen the panel on the main screen.')
    : muse ? t('実際の手動中継を使うときだけ、https://muse.ai のタブで開き直してください。','For live manual audio relay, reopen AI Voice-to-Phone Relay on your https://muse.ai tab.')
    : $('mode').value==='chatgpt' ? t('ChatGPT の https://chatgpt.com のタブで開き直してください。','Reopen AI Voice-to-Phone Relay on your https://chatgpt.com tab.')
    : manual() ? t('対象AIのHTTPSタブで開き直してください。','Reopen AI Voice-to-Phone Relay on the AI’s HTTPS tab.')
    : t('Dots の待機画面で開き直してください。','Reopen AI Voice-to-Phone Relay on an idle Dots tab.');
  $('target').title = $('target').textContent;
  $('ringRow').hidden = manual();
  $('retryRow').hidden = !live;
  $('range').textContent = manual() ? t('中継は1〜30分で停止します。','The relay stops after 1–30 minutes.')
    : t('呼び出しは15〜90秒。応答後の会話は1〜30分です。','Ring for 15–90 seconds. Talk for 1–30 minutes after the answer.');
  $('optionsSummary').textContent = settingsSummary();
  $('notice').textContent = manual() ? t('終了時は電話とAIの両方を切り、タブの共有も停止してください。','End both calls and stop sharing the tab when finished.')
    : (immediate() ? '' : t('30秒後から30日先まで。待機中はタブ音声の送信を止めます。','Schedule 30 seconds to 30 days ahead. The tab is muted while waiting. ')) +
      t('専用Chromeのマイクが Voicemeeter Out B1 か確認し、対象タブと補助ツールを開いたままにしてください。','Check that the dedicated Chrome profile uses Voicemeeter Out B1 as its microphone. Leave the AI tab and helper open.');
  $('arm').classList.toggle('live', live);
  $('arm').textContent = editing ? t('予約の変更を確定','Save changes') : manual() ? t('音声中継を開始','Start audio relay')
    : dry() ? immediate() ? t('今すぐ予行する','Practice now') : t('予行を予約','Schedule practice')
    : immediate() ? t('今すぐ発信','Call now') : t('電話を予約','Schedule call');
  const when = immediate() ? t('今すぐ','now') : Number.isFinite(selectedTime()) ? timeLabel(selectedTime())+t('に','') : t('指定時刻に','at the selected time');
  const recipient = (editing ? state.recipient : paired?.recipient) || t('照合した本人の連絡先','my verified contact');
  $('consentText').textContent = !purposeReady ? $('purposeConsent').disabled
    ? $('purposeHint').textContent
    : t('「通話の目的」で送信内容を確認し、送信を許可してください。','Review and approve the message in Call purpose first.')
    : manual() ? t('選択したタブの音声を今すぐ仮想出力へ中継します。','Relay the selected tab’s audio to the virtual output now.')
    : dry() ? t('タブの音声共有を許可し、'+when+'発信せずに予行します。','Share tab audio and practice '+when+' without placing a call.')
    : (aiFirst() ? t('AIに先に話すよう依頼します。','Ask the AI to speak first. ') : '')+
      t('タブの音声共有と、'+when+'「'+recipient+'」への発信を許可します。','Allow tab audio sharing and a call to '+recipient+' '+when+'. ')+
      (retry() ? t('応答なしの場合のみ60秒後に1回かけ直します。','If unanswered, retry once after 60 seconds.') : t('かけ直しはしません。','No retry.'));
}

function applyStatus(next) {
  if (!Object.hasOwn(phases, next.phase)) throw Error(t('現在の状態を確認できません。','Could not confirm the current status.'));
  if(next.phase!==state?.phase||next.when!==state?.when){
    $('jobTrace').open=next.phase==='error';
    announce('traceNotice','');
  }
  if (!available || next.phase !== state?.phase||next.grant?.id!==state?.grant?.id) clearApproval();
  if(imported&&!running()&&!['armed','arming','starting','calling','connected','retry'].includes(next.phase)&&next.draft?.id!==imported.id){
    resetForm();forgetFields();
  }
  if (editing && next.phase !== 'armed') resetForm();
  if (state && next.phase !== state.phase) {
    if(next.phase==='armed'&&!next.rehearsal){forgetFields();resetForm();}
    if (running() && ['done','error','idle'].includes(next.phase)) resetForm();
    $('scroll').scrollTop = 0;
  }
  state = next;
  available = true;
}
async function refresh() {
  if (busy || polling) return;
  const v = revision;
  polling = true;
  try {
    const next = await send({type:'status'});
    if (v !== revision) return;
    if (!available) alertText();
    const afterPractice=running()&&state.rehearsal&&['done','error','idle'].includes(next.phase);
    applyStatus(next);
    if(afterPractice&&session)await restore();
    render();
  } catch (e) {
    if (v !== revision) return;
    available = false;
    probeResult=null;
    clearApproval();
    render();
    alertText(e.message + t(' 通話と共有の状態を手動で確認してください。',' Check both calls and audio sharing manually.'));
  } finally { polling = false; }
}

// A stop invalidates every earlier request, including a pending device check.
async function run(kind, task) {
  if (busy && kind !== 'stop') return;
  const v = ++revision;
  const current = () => v === revision;
  busy = kind;
  if (kind==='arm'||kind==='edit') $('confirm').checked = false;
  else clearApproval();
  alertText();
  render();
  try {
    await task(current);
  } catch (e) {
    if (current()) alertText(e.message);
  } finally {
    if (current()) {
      if(kind==='arm'){purposeRef='';clearApproval();}
      busy = '';
      render();
      if (['arm','edit','stop','grant'].includes(kind)) await refresh();
    }
  }
}
function isAux(d) {
  return d.kind === 'audiooutput' && d.deviceId && !['default','communications'].includes(d.deviceId) &&
    virtualLabel(d.label);
}
async function scan(current) {
  const sink=$('sink');
  const previous=sink.value||rememberedSink;
  sink.disabled=true;
  sink.replaceChildren(new Option(t('確認中…','Checking…'), ''));
  $('probeArea').hidden=true;
  $('defaultNotice').hidden=true;
  try {
    const list = await navigator.mediaDevices.enumerateDevices();
    if (!current()) return;
    $('defaultNotice').hidden=!virtualDefault(list);
    const devices = list.filter(isAux);
    if (devices.length) {
      sink.replaceChildren(new Option(t('仮想出力を選択','Choose a virtual output'), ''));
      devices.forEach(d => sink.append(new Option(d.label, d.deviceId)));
      sink.disabled=false;
        if(previous&&devices.filter(d=>d.deviceId===previous).length===1)sink.value=previous;
        else if(!previous&&devices.length===1)sink.value=devices[0].deviceId;
      return;
    }
    sink.replaceChildren(new Option(t('仮想出力が見えません','Virtual output not visible'), ''));
    $('probeArea').hidden=false;
  } catch(e) {
    if(!current()) return;
    sink.replaceChildren(new Option(t('機器の取得に失敗しました','Device check failed'), ''));
    $('probeArea').hidden=false;
    throw Error(t('機器の一覧を読み取れません。「音声機器の設定を開く」で状態を確認してください。','Could not list devices. Open audio device setup to check them.'));
  }
}
$('scan').onclick = () => run('scan', scan);
$('draftOpen').onclick=()=>{
  if(!draftReady())return;
  return run('draftOpen',()=>chrome.tabs.create({url:chrome.runtime.getURL('request.html')}));
};
async function draftAction(take){
  const d=state?.draft;
  if(!draftReady()||!d||take&&(!tab||!validTab(tab.url,d.mode)||$('purpose').value))return;
  await run('draft',async current=>{
    let result;
    try{
      result=await send(take?{type:'draftTake',id:d.id,tabId:tab.id,url:tab.url}:{type:'draftDelete',id:d.id});
    }catch{
      throw Error(t('下書きの期限、対象タブ、予約状況を確認してください。','Check draft expiry, the active tab and existing schedules.'));
    }
    if(!current())return;
    if(!take){
      state.draft=null;
      if(imported?.id===d.id){resetForm();forgetFields();}
      return;
    }
    const r=result.draft;
    if(!r||!['id','when','mode','aiFirst','zone'].every(k=>r[k]===d[k])||
       !automatic(r.mode)||!validTab(tab.url,r.mode)||(!validPurposeText(r.purpose)&&!(r.purpose===''&&r.aiFirst===false))||
       !Number.isSafeInteger(r.when))
      throw Error(t('下書きを確認できません。日時と目的を再確認してください。','Draft unavailable. Check the date and purpose.'));
    const oldToken=$('token').value;
    resetForm();$('token').value=oldToken;
    $('mode').value=r.mode;loadName();
    $('now').checked=false;
    setTime(r.when);
    $('purpose').value=r.purpose;
    imported={id:r.id,aiFirst:r.aiFirst,zone:r.zone};
    remember();
    if(!validTime(r.when)||r.zone!==Intl.DateTimeFormat().resolvedOptions().timeZone)
      alertText(t('下書きの日時を現在のPC時刻に合わせて修正してください。','Update the date and time in the current PC time zone.'));
    $('scroll').scrollTop=0;
  });
  await refresh();
}
$('draftApply').onclick=()=>draftAction(true);
$('draftRemove').onclick=()=>draftAction(false);
$('inspectMuse').onclick = () => {
  const mode=$('mode').value;
  if(!available||running()||editing||busy||!automatic(mode)||!tab||!validTab(tab.url,mode))return;
  probeResult=null;
  return run('inspectMuse',async current=>{
    const r=await send({type:'probe',mode,url:tab.url,tabId:tab.id});
    if(!current()||mode!==$('mode').value)return;
    const {voiceReady,composerReady,activeCall}=r;
    if(![voiceReady,composerReady,activeCall].every(flag=>typeof flag==='boolean'))
      throw Error(t('AI の操作欄を確認できませんでした。','Could not verify the AI controls.'));
    probeResult={voiceReady,composerReady,activeCall,endReady:r.endReady===true,sendReady:r.sendReady===true,problem:r.problem};
  });
};
$('museSim').onclick = () => {
  if (!available || running() || editing || busy || $('mode').value!=='muse') return;
  // run() clears relay approval before opening the isolated page. No data is passed.
  return run('museSim', async () => {
    try { await chrome.tabs.create({url:chrome.runtime.getURL('muse-sim.html')}); }
    catch { throw Error(t('模擬試験のタブを開けませんでした。','Could not open the simulator tab.')); }
  });
};
// A Chrome action popup can dismiss the permission prompt before showing it.
// A separate same-origin extension tab owns permission requests. Do not pass the key or tab URL.
$('probe').onclick = () => run('probe', async () => {
  try { await chrome.tabs.create({url:chrome.runtime.getURL('devices.html')}); }
  catch { throw Error(t('音声設定タブが開けません。専用Chromeで拡張機能を再読み込みしてください。','Could not open setup. Reload the extension in the dedicated Chrome profile.')); }
});
$('setup').onclick=$('probe').onclick;
$('clearForm').onclick=()=>{
  if(!draftReady())return;
  forgetFields();resetForm();$('now').checked=false;$('sink').value='';render();
};
$('grantAllow').onclick=()=>{
  if(!draftReady()||$('grantAllow').disabled||!$('grantConsent').checked||!paired)return;
  const sink=$('sink').value,label=$('sink').selectedOptions[0]?.textContent;
  const grant={type:'delegateAllow',mode:$('mode').value,tabId:tab.id,url:tab.url,
    token:paired.token,recipient:paired.recipient,locale:language.locale,live:!dry(),
    sink,label,ring:Number($('ring').value),limit:Number($('minutes').value)*60,retry:false,approve:true};
  return run('grant',async current=>{
    const list=await navigator.mediaDevices.enumerateDevices();
    if(!current()||!list.some(d=>isAux(d)&&d.deviceId===sink&&d.label===label))
      throw Error(t('仮想出力を確認してください。','Check the selected output.'));
    const r=await send(grant);
    if(current()){state.grant=r.grant;remember();}
  });
};
$('grantRevoke').onclick=()=>{
  if(!draftReady()||!state?.grant)return;
  return run('grant',async()=>{await send({type:'delegateRevoke',id:state.grant.id});});
};
$('idToggle').onclick = () => {
  $('idArea').hidden = !$('idArea').hidden;
  $('idToggle').setAttribute('aria-expanded', String(!$('idArea').hidden));
};
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(chrome.runtime.id);
    $('copy').textContent = t('コピー済','Copied');
    setTimeout(() => $('copy').textContent = t('コピー','Copy'), 2000);
  } catch {
    $('extensionId').select();
    alertText(t('選択されたIDをコピーしてください。','Copy the selected ID.'));
  }
};
$('check').onclick = () => run('check', async current => {
  resetPair();
  const token = $('token').value.trim();
  if (!validToken(token)) throw Error(t('補助ツールに表示された解除キーを貼り付けてください。','Paste the key displayed by the Windows helper.'));
  const {recipient, live} = await send({type:'check', token});
  if (!current() || token !== $('token').value.trim()) return;
  if (!recipient || typeof live !== 'boolean') throw Error(t('発信先または発信の許可を照合できません。','Could not verify the recipient or call permission.'));
  paired = {token, recipient, live};
  showRecipient();
});

function options() {
  if(imported&&imported.zone!==Intl.DateTimeFormat().resolvedOptions().timeZone)
    throw Error(t('PCのタイムゾーンが変わりました。日時を設定し直してください。','The PC time zone changed. Set the date and time again.'));
  const when = immediate() ? Date.now() : selectedTime();
  if (!immediate() && !validTime(when))
    throw Error(t('日時は30秒後から30日以内で指定してください。','Choose a time between 30 seconds and 30 days from now.'));
  const ring = manual() ? 45 : Number($('ring').value);
  const minutes = Number($('minutes').value);
  if (!Number.isInteger(ring) || ring < 15 || ring > 90 ||
      !Number.isInteger(minutes) || minutes < 1 || minutes > 30) {
    $('advanced').open = true;
    throw Error(t('呼び出しは15〜90秒、上限は1〜30分の整数で指定してください。','Use whole numbers. Set ring time to 15–90 seconds and the limit to 1–30 minutes.'));
  }
  return {when, ring, limit:minutes*60, retry:retry()};
}
async function submit(current) {
  const settings = options();
  if (editing) {
    await send({type:'edit', ...settings});
  } else {
    const mode = $('mode').value;
    const token = manual() ? '' : $('token').value.trim();
    const purpose=livePurpose();
    if (purposeText() && !validPurposeText(purposeText())) throw Error($('purposeHint').textContent);
    if (!reviewMatches(purpose))
      throw Error(t('チャットに送る全文を確認し、送信を許可してください。','Review the entire message and allow it to be sent.'));
    if (!tab || !validTab(tab.url, mode)) throw Error(t('会話するAIの待機タブで開き直してください。','Open AI Voice-to-Phone Relay on the idle AI tab.'));
    if (!manual() && (!paired || paired.token !== token)) throw Error(t('解除キーを入力して発信先を照合してください。','Enter the helper key and verify the recipient.'));
    if (!manual() && !dry() && !paired.live) throw Error(t('補助ツールは予行専用です。実際の発信には本人の許可が必要です。','The helper is in practice mode. A real call needs your explicit permission.'));
    const sink = $('sink').value, label = $('sink').selectedOptions[0]?.textContent;
    if (!sink) throw Error(t('「機器を探す」で仮想出力を選択してください。','Use Find devices to select the virtual output.'));
    const request = {type:'arm', ...settings, token, recipient:manual() ? '' : paired.recipient,
        ...(imported?{draftId:imported.id}:{}),
        purpose, purposeConsent:!!purpose && $('purposeConsent').checked, locale:language.locale,
        ...(purpose ? {purposeRef} : {}),
        ...(aiFirst() ? {aiFirst:true} : {}),
        ...(mode==='muse' && manual() ? {manualRelay:true} : {}),
        probePurpose:dry() && !!purposeText(),
      mode, immediate:immediate(), rehearsal:dry(), tabId:tab.id, url:tab.url, sink, label};
    const devices = await navigator.mediaDevices.enumerateDevices();
    if (!devices.some(d => isAux(d) && d.deviceId === sink && d.label === label))
      throw Error(t('仮想出力が変わりました。機器を探し直してください。','The virtual output changed. Find devices again.'));
    if (!current() || $('mode').value!==mode || livePurpose()!==purpose || (request.aiFirst===true)!==aiFirst() || !reviewMatches(purpose) ||
        (purpose && request.purposeRef!==purposeRef)) return;
    await send(request);
  }
  if (current()) {
    resetForm();
    available = false; // Do not offer a second action until the worker has confirmed the state.
    $('scroll').scrollTop = 0;
  }
}
$('arm').onclick = () => {
  if (available && !busy && !$('arm').disabled && $('confirm').checked) return run(editing ? 'edit' : 'arm', submit);
};
$('stop').onclick = () => run('stop', async current => {
  await send({type:'stop'});
  if (current()) resetForm();
});
$('edit').onclick = () => {
  if (busy || state?.phase !== 'armed' || !available) return;
  editing = true;
  clearApproval();
  $('ring').value = state.ring;
  $('minutes').value = state.limit/60;
  $('retry').checked = !!state.retry;
  setTime(state.when);
  alertText();
  render();
  $('when').focus();
};
$('discard').onclick = () => { resetForm(); alertText(); render(); };
function changed(e) {
  const id = e.target.id;
  if(id==='grantConsent'){reviewedMessage='';$('purposeConsent').checked=$('confirm').checked=false;render();return;}
  if(id==='mode')imported=null;
  if(id==='sink')rememberedSink=$('sink').value;
  if(imported&&['when','soon'].includes(id))imported.zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  if(id==='action'&&imported&&$('action').value==='live')$('aiFirst').checked=imported.aiFirst;
  if(id==='aiFirst'&&imported)imported.aiFirst=$('aiFirst').checked;
  if (id === 'mode' || (id === 'token' && (e.type!=='change'||paired?.token!==$('token').value.trim()))) resetPair();
  if (id === 'nickname') saveName();
  if (id === 'mode') {probeResult=null;loadName();}
  if (id === 'mode') {
    if(manual())$('token').value='';
    $('purpose').value = ''; $('action').value = 'dry'; $('later').checked = true;
  }
  if (id === 'mode' || id === 'action') $('retry').checked = false;
  if(id==='purposeConsent'){
    // Keep the exact approved text only in this open form. Reject stale approvals.
    reviewedMessage=$('purposeConsent').checked ? $('purposePreview').textContent : '';
    $('confirm').checked=false;
  } else clearApproval();
  alertText();
  render();
  remember();
  // Use only the user's completed paste into the session key field. No
  // clipboard permissions, no check on form restoration, no call approval.
  if(id==='token'&&e.isTrusted===true&&e.type==='input'&&e.inputType==='insertFromPaste'&&
     e.target===$('token')&&available&&!busy&&!running()&&!editing&&!manual()&&
     validToken(e.target.value.trim()))return $('check').onclick();
}
$('settings').oninput = $('settings').onchange = changed;
$('soon').onclick = e => { setTime(); changed(e); };
$('confirm').onchange = render;

$('extensionId').value = chrome.runtime.id;
function labels(){
  $('zone').textContent = t('PC ・ ','PC · ') + Intl.DateTimeFormat().resolvedOptions().timeZone;
  $('purpose').placeholder=t('例　7時に起こして、今日の予定を一緒に確認して。','For example, wake me up and go over my day with me.');
  $('token').placeholder=t('補助ツールの解除キー','Windows helper key');
}
language.onChange(()=>{
  clearApproval();
  alertText();
  labels();
  showRecipient();
  const option=$('sink').options?.[0];
  if(option && !option.value) option.textContent=$('sink').disabled
      ? t('仮想出力が見えません','Virtual output not visible') : t('仮想出力を選択','Choose a virtual output');
  render();
});
labels();
loadName();
resetForm();
try {
  if(sourceId&&session){
    const key=bindingKey(sourceId),binding=(await session.get(key))[key];
    const source=await chrome.tabs.get(sourceId);
    if(binding?.url&&source.url===binding.url)tab=source;
    if(tab&&validTab(tab.url,'muse-web'))$('mode').value='muse-web';
    else if(tab&&validTab(tab.url,'chatgpt-web'))$('mode').value='chatgpt-web';
    loadName();
  }else if(!session)[tab]=await chrome.tabs.query({active:true,currentWindow:true});
} catch { tab = null; }
await refresh();
await restore();
if(available&&!running())await run('scan',scan);
setInterval(refresh, 2500);
