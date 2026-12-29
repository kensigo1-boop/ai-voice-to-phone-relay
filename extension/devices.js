import {virtualLabel,virtualDefault} from './core.js';
import {createLanguage} from './ui-i18n.js';

const $ = id => document.getElementById(id);
const language=createLanguage();
const english=new Map([
  ['未許可','Not yet granted'],['許可済み','Granted'],['ブロック中','Blocked'],['判定できません','Unknown'],
  ['未確認','Not checked'],['確認中','Checking…'],['検出しました','Detected'],['見つかりません','Not found'],['機器名は非表示','Names hidden'],
  ['専用 Chrome の「拡張機能を管理」から「AIからの呼び鈴」の詳細とサイト設定を確認し、マイクがブロックされていないか確認してください。通常の Chrome の設定は変更しません。',
   'In the dedicated Chrome profile, open Manage extensions and check the AI Voice-to-Phone Relay details and microphone settings. Leave your everyday profile unchanged.'],
  ['マイクがブロックされています','Microphone access is blocked'],
  ['この拡張から許可画面を表示できません。','This extension cannot open a permission prompt while access is blocked.'],
  ['マイクが見つかりません','No microphone found'],
  ['Voicemeeter を起動し、Windows で入力機器が認識されているか確認してください。','Start Voicemeeter and check that Windows recognizes an input device.'],
  ['マイクを開けませんでした','Could not open the microphone'],
  ['通話や録音を終えてから、もう一度試してください。','Finish any calls or recordings and try again.'],
  ['ほかのアプリで機器が使用中の場合や、Windows で Chrome のマイク利用が制限されている場合があります。','Another app may be using the microphone or Windows may be restricting microphone access for Chrome.'],
  ['許可が完了していません','Permission request was dismissed'],
  ['このタブを前面にして、アドレスバーのマイク表示に確認が残っていないか見てください。','Keep this tab in front and check the microphone icon in the address bar for a pending request.'],
  ['許可の案内がないときは、専用 Chrome でこの拡張のマイク権限を確認してください。','If no request appears, check microphone access for this extension in the dedicated Chrome profile.'],
  ['マイクへのアクセスを確認できません','Could not verify microphone access'],
  ['この拡張と Windows のマイク許可を確認してください。','Check microphone access in Windows and for this extension.'],
  ['機器情報を取得できません','Unable to list audio devices'],
  ['このタブを前面にして「機器を再確認」を押してください。','Keep this tab in front and select “Check devices again”.'],
  ['音声機器を利用できません','Audio devices unavailable'],
  ['専用 Chrome の「AIからの呼び鈴」からこの画面を開き直してください。','Reopen this page from AI Voice-to-Phone Relay in the dedicated Chrome profile.'],
  ['Chrome の許可を待っています','Waiting for permission'],
  ['このタブでマイクの利用を許可してください。録音や通話は開始しません。','Allow microphone access on this tab. No call or recording will start.'],
  ['機器の状態を確認中…','Checking devices…'],
  ['設定が完了しました。このタブは閉じても大丈夫です','Setup is complete. You can close this tab.'],
  ['拡張のマイク許可と仮想入出力を確認しました。通話前に下の確認事項もご覧ください。','Microphone permission and both virtual devices are confirmed for this extension. Check the items below before calling.'],
  ['仮想入力が見つかりません','Virtual input not found'],
  ['Voicemeeter を起動し、Windows の入力機器に Voicemeeter Out B1 があるか確認してください。','Start Voicemeeter and look for Voicemeeter Out B1 in your Windows input devices.'],
  ['複数の候補','Multiple matches'],
  ['同じ名前の仮想機器が複数あります','More than one matching virtual device'],
  ['Voicemeeter の機器が重複していないかご確認ください。自動選択は行いません。','Check for duplicate Voicemeeter devices. No device was selected automatically.'],
  ['マイクの許可を判定できません','Could not confirm microphone permission'],
  ['専用 Chrome で拡張のマイク許可を確認し、「機器を再確認」を押してください。','Check microphone access for this extension in dedicated Chrome, then select “Check devices again”.'],
  ['仮想出力が見つかりません','Virtual output not found'],
  ['Voicemeeter Banana の起動と、Windows の出力機器に AUX Input があるか確認してください。','Check that Voicemeeter Banana is running and that Windows lists AUX Input as an output device.'],
  ['機器を確認したら「機器を再確認」を押してください。既定のスピーカーには切り替えません。','Then select “Check devices again”. Your default speakers will stay unchanged.'],
  ['マイクの許可が必要です','Microphone permission required'],
  ['Chrome で仮想出力の名前を見るため、下のボタンを押し、表示される許可画面で選択してください。','To let Chrome show the virtual output name, use the button below and choose whether to grant access.']
]);
const displayed=new Map();
function show(id,text) {
  displayed.set(id,text);
  const stopped='マイクを停止しました。';
  const hasPrefix=text.startsWith(stopped);
  const detail=hasPrefix ? text.slice(stopped.length) : text;
  $(id).textContent=language.t(text,(hasPrefix ? 'The microphone is off. ' : '')+(english.get(detail)??detail));
}
// Do not repeat a permission request (or dismiss its result) when changing language.
language.onChange(()=>displayed.forEach((text,id)=>show(id,text)));
for(const id of ['permission','aux','b1'])show(id,'確認中');
const media=navigator.mediaDevices;
const permissionLabels={prompt:'未許可',granted:'許可済み',denied:'ブロック中',unknown:'判定できません'};
let busy=false,disposed=false,requestPending=false,recheck=false,permissionStatus;
function row(id,text,ok=false){
  show(id,text);
  $(id).dataset.ok=String(ok);
}
function report(result,heading,message,tip=''){
  document.body.dataset.result=result;
  show('heading',heading);
  show('message',message);
  show('tip',tip);
  $('tip').hidden=!tip;
}
async function permission(){
  try{
    const status=await navigator.permissions.query({name:'microphone'});
    if(permissionStatus!==status){
      permissionStatus?.removeEventListener?.('change',changed);
      permissionStatus=status;
      status.addEventListener?.('change',changed);
    }
    return status.state;
  }
  catch{return 'unknown';}
}
function checking(){
  report('waiting','機器の状態を確認中…','');
  for(const id of ['permission','aux','b1'])row(id,'確認中');
}
function changed(){
  if(disposed||requestPending)return;
  checking();
  if(busy){recheck=true;return;}
  if(document.visibilityState==='visible')return inspect(false);
}
const deniedGuide='専用 Chrome の「拡張機能を管理」から「AIからの呼び鈴」の詳細とサイト設定を確認し、マイクがブロックされていないか確認してください。通常の Chrome の設定は変更しません。';
function failure(e,p){
  if(p==='denied')return report('error','マイクがブロックされています','この拡張から許可画面を表示できません。',deniedGuide);
  if(e?.name==='NotFoundError')return report('error','マイクが見つかりません','Voicemeeter を起動し、Windows で入力機器が認識されているか確認してください。');
  if(e?.name==='NotReadableError'||e?.name==='AbortError')return report('error','マイクを開けませんでした','通話や録音を終えてから、もう一度試してください。','ほかのアプリで機器が使用中の場合や、Windows で Chrome のマイク利用が制限されている場合があります。');
  if(/dismiss/i.test(e?.message||''))return report('error','許可が完了していません','このタブを前面にして、アドレスバーのマイク表示に確認が残っていないか見てください。','許可の案内がないときは、専用 Chrome でこの拡張のマイク権限を確認してください。');
  if(e?.name==='NotAllowedError'||e?.name==='SecurityError')return report('error','マイクへのアクセスを確認できません','この拡張と Windows のマイク許可を確認してください。',deniedGuide);
  return report('error','機器情報を取得できません','このタブを前面にして「機器を再確認」を押してください。');
}
async function inspect(ask=false){
  if(busy||disposed)return;
  busy=true;
  checking();
  $('defaultNotice').hidden=true;
  $('request').disabled=$('refresh').disabled=true;
  $('request').hidden=false;
  let error;
  try{
    if(!media?.enumerateDevices||!media?.getUserMedia){
      report('error','音声機器を利用できません','専用 Chrome の「AIからの呼び鈴」からこの画面を開き直してください。');
      $('request').hidden=true;
      return;
    }
    if(ask){
      report('waiting','Chrome の許可を待っています','このタブでマイクの利用を許可してください。録音や通話は開始しません。');
      requestPending=true;
      try{
        // First await after an explicit button click. Never requested by a popup, timer or page load.
        const stream=await media.getUserMedia({audio:true,video:false});
        for(const track of stream.getTracks())track.stop();
      }catch(e){error=e;}
      finally{requestPending=false;}
    }
    if(disposed)return;
    const p=await permission();
    if(disposed)return;
    row('permission',permissionLabels[p]||permissionLabels.unknown,p==='granted');
    $('request').hidden=p==='denied'||p==='granted';
    $('explain').hidden=$('request').hidden;
    if(error){
      row('aux','未確認');row('b1','未確認');
      failure(error,p);return;
    }
    const list=await media.enumerateDevices();
    if(disposed)return;
    // Chrome's current labels are a hint only. Never retain them or infer OS settings.
    $('defaultNotice').hidden=!virtualDefault(list);
    const devices=list.filter(d=>d.deviceId&&!['default','communications'].includes(d.deviceId));
    function count(id,kind,match){
      const named=devices.filter(d=>d.kind===kind&&d.label);
      const n=new Set(named.filter(d=>match(d.label)).map(d=>d.deviceId)).size;
      row(id,n>1?'複数の候補':n===1?'検出しました':named.length?'見つかりません':'機器名は非表示',n===1);
      return n;
    }
    const aux=count('aux','audiooutput',virtualLabel);
    const b1=count('b1','audioinput',label=>/^Voicemeeter Out B1(?: \(VB-Audio[^)]*\))?$/i.test(label.trim()));
    const stopped=ask?'マイクを停止しました。':'';
    const retry='機器を確認したら「機器を再確認」を押してください。既定のスピーカーには切り替えません。';
    if(p==='denied')failure(null,p);
    else if(p==='prompt')report('waiting','マイクの許可が必要です','Chrome で仮想出力の名前を見るため、下のボタンを押し、表示される許可画面で選択してください。');
    else if(p!=='granted')report('error','マイクの許可を判定できません',stopped+'専用 Chrome で拡張のマイク許可を確認し、「機器を再確認」を押してください。');
    else if(aux>1||b1>1)report('error','同じ名前の仮想機器が複数あります',stopped+'Voicemeeter の機器が重複していないかご確認ください。自動選択は行いません。');
    else if(!aux)report('error','仮想出力が見つかりません',stopped+'Voicemeeter Banana の起動と、Windows の出力機器に AUX Input があるか確認してください。',retry);
    else if(!b1)report('error','仮想入力が見つかりません',stopped+'Voicemeeter を起動し、Windows の入力機器に Voicemeeter Out B1 があるか確認してください。',retry);
    else report('ready','設定が完了しました。このタブは閉じても大丈夫です',stopped+'拡張のマイク許可と仮想入出力を確認しました。通話前に下の確認事項もご覧ください。');
  }catch(e){row('aux','未確認');row('b1','未確認');failure(e,await permission());}
  finally{
    busy=false;
    $('request').disabled=$('refresh').disabled=false;
    if(recheck){recheck=false;changed();}
  }
}
$('request').onclick=()=>inspect(true);
$('refresh').onclick=()=>inspect(false);
media?.addEventListener?.('devicechange',changed);
window.addEventListener('pagehide',()=>{disposed=true;$('defaultNotice').hidden=true;});
window.addEventListener('pageshow',e=>{if(e.persisted){disposed=false;void inspect(false);}});
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'&&!requestPending&&!busy&&!disposed)void inspect(false);
});
await inspect(false);

