import {createLanguage} from './ui-i18n.js';
import {parseRequest} from './request-parse.js';

import {canBook} from './drafts.js';

const $=id=>document.getElementById(id);
const language=createLanguage(),{t}=language;
let draft=null,saved=null,grant=null,receipt=null,busy='',notice='',error='',availability='',timer;
let grantRevision=0,removed=false;
const service=mode=>({dot:'Dots','muse-web':'Muse','chatgpt-web':'ChatGPT'})[mode];
const purposeLabel=d=>d?(d.purpose||t('なし（チャット送信なし）','None · No chat message')):'';
const date=(ms,zone)=>new Intl.DateTimeFormat(t('ja-JP','en-GB'),{
  dateStyle:'full',timeStyle:'short',timeZone:zone,hourCycle:'h23'
}).format(ms);

function message(code){
  switch(code){
    case 'syntax':return t('日付と時刻を入力し、必要に応じて目的を続けてください。','Enter the day and time, followed by an optional purpose.');
    case 'time':return t('30秒後から30日以内の有効な現地日時を指定してください。','Choose a valid local time from 30 seconds to 30 days ahead.');
    case 'purpose':return t('目的は1〜300文字で入力します。送信しない場合は「明日7時」のように日時だけを入力してください。','Use 1–300 characters or enter just a date and time for a call without a message.');
    case 'ambiguous':return t('1回分の日時を明確に指定してください。','Specify a single unambiguous date and time.');
    case 'changed':return t('日時または内容が変わりました。新しい内容を確認してからもう一度保存してください。','The date or details changed. Review the updated draft before saving again.');
    case 'busy':return t('予約または通話が進行中です。','A schedule or call is active.');
    case 'exists':return t('別の下書きが残っています。操作パネルで確認してください。','Another draft exists. Check the AI Voice-to-Phone Relay panel.');
    case 'invalid':return t('保存できません。日時・目的・サービスを見直してください。','Check the time, purpose and service before saving.');
    case 'unavailable':return t('処理結果を確認できません。操作パネルを確認してください。','Could not confirm the result. Check the AI Voice-to-Phone Relay panel.');
    case 'deleted':return t('下書きを削除しました。','Draft discarded.');
    case 'gone':return t('この下書きの保存は終了しました。予約状況は操作パネルで確認してください。','This draft is no longer stored. Check the panel for the schedule status.');
    case 'expired':return t('有効な事前許可がありません。本人がパネルで予約するか、事前許可を設定してから再確認してください。','No active permission. The owner can schedule in the panel or grant permission before checking again.');
    case 'scope':return t('サービス、日時、許可期限を確認してください。パネルで下書きを反映して日時を調整できます。','Check the service, time and permission window. Apply the draft in the panel to adjust the time.');
    case 'uncertain':return t('予約結果を確認できません。再操作せず、まず通話パネルの予約状況を確認してください。','Booking result unconfirmed. Check the call panel before taking any further action.');
    case 'revoked':return t('許可が変更されました。再確認してください。','Permission changed. Check again.');
    default:return '';
  }
}

function preview(){
  const raw=$('instruction').value;
  const mode=$('mode').value;
  const selected=['dot','muse-web','chatgpt-web'].includes(mode);
  let problem='';
  draft=null;
  if(raw.trim()){
    try{
      const {when,purpose}=parseRequest(raw);
      const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
      if(!zone)throw Error('invalid');
      if(selected)draft={mode,when,purpose,aiFirst:!!purpose&&$('aiFirst').checked,zone};
    }catch(e){problem=message(e.message)||message('invalid');}
  }
  $('feedback').textContent=problem;
  $('instruction').setAttribute('aria-invalid',String(!!problem));
}

function clearReview(reason=''){
  clearTimeout(timer);
  grant=null;
  availability=reason;
  $('ack').checked=false;
}

function render(){
  $('automaticGroup').label=t('通話予約','Scheduled calling');
  $('experimentalGroup').label=t('試験機能','Experimental');
  const d=saved||draft;
  const locked=!!busy;
  $('editor').hidden=$('save').hidden=!!saved;
  $('editor').disabled=locked||!!saved;
  $('save').disabled=locked||!!saved||!draft;
  $('firstOption').hidden=$('aiFirst').disabled=d?.purpose==='';
  $('discard').hidden=$('delegation').hidden=!saved;
  $('discard').disabled=$('refresh').disabled=locked||!saved;
  $('language').disabled=locked;
  $('instruction').placeholder=t('明日の朝7時半に起こして','Tomorrow at 7:30 am wake me up');
  $('preview').hidden=!d;
  $('purpose').textContent=purposeLabel(d);
  $('when').textContent=d?date(d.when,d.zone):'';
  $('zone').textContent=d?.zone||'';
  $('service').textContent=d?service(d.mode):'';
  $('first').textContent=d?(d.aiFirst?t('AI に依頼','Ask the AI'):t('本人から','I speak first')):'';
  $('heading').textContent=receipt?(receipt.live?t('電話の予約が確定しました','Call scheduled'):t('予行を予約しました。下書きは残ります。','Practice scheduled. Draft retained.')):
    busy==='commit'?t('予約結果を確認中…','Checking the booking…'):
    saved?t('下書き保存済み','Draft saved'):message(notice);
  $('next').textContent=receipt?service(receipt.mode)+' · '+date(receipt.when,receipt.zone)+' · '+receipt.zone+
    t('。最新の予約状況は通話パネルで確認してください。','. Check the call panel for current status.'):
    saved?t('本人が予約する場合は、'+service(saved.mode)+' の通話パネルで「下書きを反映」を選びます。','To schedule yourself, choose “Apply draft” in the '+service(saved.mode)+' call panel.'):'';
  $('availability').textContent=busy==='preview'?t('許可を確認中…','Checking permission…'):message(availability);
  $('approval').hidden=!grant;
  $('approval').className=grant?.live?'live':'';
  $('delivery').hidden=!grant?.live||!d?.purpose;
  $('envelope').textContent=grant?.envelope||'';
  $('operation').textContent=!grant?'':!grant.live?t('予行のみ・メッセージ送信と発信なし','Practice only · No message or call'):
    d.purpose?t('実発信・目的文の送信あり','Real call · Sends one message'):t('実発信・チャット送信なし','Real call · No chat message');
  $('limits').textContent=!grant?'':t('本人が指定した宛先に限定。1回限り、再試行なし。呼び出し'+grant.ring+'秒、応答後の上限'+grant.limit+'秒。','Owner-selected recipient only. One attempt, no retries. Ring '+grant.ring+' s, limit '+grant.limit+' s after answer.');
  $('expiry').textContent=grant?t('許可期限　','Permission expires ')+date(grant.expires,saved.zone)+' · '+saved.zone:'';
  $('ack').disabled=locked||!grant;
  $('commit').disabled=locked||!grant||!$('ack').checked;
  $('commit').textContent=grant?.live?t('この内容で予約を確定','Confirm scheduled call'):t('予行を予約','Schedule practice');
  $('error').hidden=!error;
  $('error').textContent=message(error);
}

function edited(){
  if(busy||saved)return;
  notice=error='';receipt=null;
  preview();render();
}
function show(d,reason=''){
  clearReview();
  saved=d;removed=false;
  $('instruction').value=$('mode').value='';
  $('aiFirst').checked=true;
  error='';notice=reason;
  preview();render();
}

async function send(data){
  try{return await chrome.runtime.sendMessage({to:'worker',...data});}
  catch{return null;}
}

async function refreshPermission(){
  if(!saved||busy)return;
  const current=saved,rev=grantRevision;
  clearReview();error='';receipt=null;
  if(!canBook(saved)){availability='scope';render();return;}
  busy='preview';render();
  const r=await send({type:'delegatePreview',id:current.id});
  busy='';
  if(current!==saved||removed){show(null,'gone');return;}
  if(rev!==grantRevision)availability='revoked';
  else if(!r?.ok)availability=r?.error==='invalid'?'scope':['expired','busy'].includes(r?.error)?r.error:'unavailable';
  else if(typeof r.grantId==='string'&&r.grantId&&typeof r.live==='boolean'&&
      Number.isSafeInteger(r.expires)&&r.expires>=saved.when&&canBook(saved)&&
      Number.isInteger(r.ring)&&r.ring>=15&&r.ring<=90&&
      Number.isInteger(r.limit)&&r.limit>=60&&r.limit<=1800&&
      (r.live&&saved.purpose?typeof r.envelope==='string'&&r.envelope.endsWith('\n'+saved.purpose):r.envelope==='')){
    grant=r;
    timer=setTimeout(()=>{clearReview('expired');render();},
      Math.min(2147483647,r.expires-Date.now(),saved.when-Date.now()-29999));
  }else availability='unavailable';
  render();
}

$('save').onclick=async()=>{
  if(!draft||busy||saved)return;
  // A midnight rollover must display a new preview before saving.
  const shown=draft;
  preview();
  if(!draft||Object.keys(shown).some(k=>draft[k]!==shown[k])){
    error='changed';render();return;
  }
  busy='save';error='';render();
  const r=await send({type:'draftCreate',...draft});
  busy='';
  if(r?.ok===true&&typeof r.id==='string'&&r.id){
    show({...shown,id:r.id});
    $('heading').focus();
    await refreshPermission();
  }else{
    error=['busy','exists','invalid'].includes(r?.error)?r.error:'unavailable';
    render();
  }
};
$('discard').onclick=async()=>{
  if(!saved||busy)return;
  const {id}=saved;
  busy='delete';error='';clearReview();render();
  const r=await send({type:'draftDelete',id});
  busy='';receipt=null;
  if(r?.ok===true||removed)show(null,r?.ok?'deleted':'gone');
  else {error='unavailable';render();}
};
$('refresh').onclick=refreshPermission;
$('ack').onchange=()=>{$('commit').disabled=!!busy||!grant||!$('ack').checked;};
$('commit').onclick=async()=>{
  if(!saved||!grant||busy||!$('ack').checked||$('commit').disabled)return;
  const d=saved,g=grant;
  if(!canBook(d)||Date.now()>=g.expires||$('envelope').textContent!==g.envelope||
     $('purpose').textContent!==purposeLabel(d)||$('when').textContent!==date(d.when,d.zone)){
    clearReview('scope');render();return;
  }
  // Registration may consume the grant and the local draft before replying.
  // Only the worker response can confirm registration. Never retry on loss.
  busy='commit';error='';clearReview();render();
  const r=await send({type:'delegateCommit',id:d.id,grantId:g.grantId,ack:true});
  busy='';
  const ok=r?.ok===true&&r.live===g.live&&r.when===d.when;
  if(removed||(ok&&r.live))show(null);
  if(ok)receipt={mode:d.mode,when:d.when,live:r.live,zone:d.zone};
  else error='uncertain';
  render();$(ok?'heading':'error').focus();
};
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='session'&&changes.delegation&&changes.delegation.oldValue?.id!==changes.delegation.newValue?.id){
    grantRevision++;
    if(grant){clearReview('revoked');render();}
  }
  if(area==='local'&&saved&&changes.pendingDraft?.oldValue?.id===saved.id&&
     changes.pendingDraft?.newValue?.id!==saved.id){
    if(busy){removed=true;return;}
    receipt=null;show(null,'gone');
  }
});
$('mode').onchange=$('aiFirst').onchange=$('instruction').oninput=edited;
language.onChange(()=>{$('ack').checked=false;preview();render();});

busy='read';show(null);
const initial=await send({type:'draftRead'});
busy='';
if(initial?.ok&&initial.draft){
  show(initial.draft);
  await refreshPermission();
}else{
  if(!initial?.ok)error=initial?.error==='busy'?'busy':'unavailable';
  render();
}
