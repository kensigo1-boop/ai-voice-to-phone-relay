import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';

const html=readFileSync(new URL('../extension/devices.html',import.meta.url),'utf8');
const output={deviceId:'aux',kind:'audiooutput',label:'Voicemeeter AUX Input (VB-Audio Voicemeeter VAIO)'};
const input={deviceId:'b1',kind:'audioinput',label:'Voicemeeter Out B1 (VB-Audio Voicemeeter VAIO)'};
let sequence=0;
async function page(t,initial='prompt',locale='ja'){
  const el={},events={},record=[];
  const state={permission:initial,streamAlive:false,record,el,events,list:[output,input]};
  for(const [,id] of html.matchAll(/ id="([^"]+)"/g))el[id]={dataset:{}};
  const labels=[...html.matchAll(/ id="([^"]+)"[^>]* data-en="([^"]+)">([^<]*)</g)].map(([,id,en,ja])=>{
    el[id].dataset.en=en; el[id].textContent=ja;
    return el[id];
  });
  const mock=(key,value)=>{
    const prior=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{if(prior)Object.defineProperty(globalThis,key,prior);else delete globalThis[key];});
  };
  const addEventListener=(type,fn)=>events[type]=fn;
  mock('window',{addEventListener});
  mock('document',{getElementById:id=>el[id],visibilityState:'visible',body:{dataset:{}},addEventListener,
    documentElement:{lang:'ja'},querySelectorAll:q=>q==='[data-en]'?labels:[]});
  mock('localStorage',{getItem:()=>null,setItem(k,v){
    assert.equal(k,'asacall.uiLanguage');assert.ok(['ja','en'].includes(v));
  }});
  state.language=value=>{el.language.value=value;el.language.onchange();};
  mock('navigator',{
    language:locale,
    permissions:{query:async({name})=>{assert.equal(name,'microphone');return {
      state:state.permission,addEventListener(type,fn){assert.equal(type,'change');events.permissionchange=fn;}
    };}},
    mediaDevices:{
      addEventListener,
      async getUserMedia(opts){
        record.push('request');
        assert.deepEqual(opts,{audio:true,video:false});
        if(state.denied)throw state.denied;
        if(state.before)await state.before;
        state.permission='granted';state.streamAlive=true;
        return {getTracks:()=>[{stop(){record.push('stop');state.streamAlive=false;}}]};
      },
      async enumerateDevices(){
        record.push('scan');
        assert.equal(state.streamAlive,false,'microphone must already be stopped');
        if(state.error)throw new Error('enumeration error');
        return state.labelsVisible||state.permission==='granted'?state.list:[{kind:'audiooutput',label:'',deviceId:''}];
      }
    }
  });
  await import('../extension/devices.js?run='+ ++sequence);
  return state;
}
test('設定タブは開くだけではマイクを要求しない。本人のクリック後、取得したトラックを列挙より先に止める',async t=>{
  const s=await page(t);
  assert.deepEqual(s.record,['scan']);
  assert.equal(s.el.permission.textContent,'未許可');
  await s.el.refresh.onclick();
  assert.deepEqual(s.record,['scan','scan']);
  await s.el.request.onclick();
  assert.deepEqual(s.record,['scan','scan','request','stop','scan']);
  assert.equal(s.el.permission.textContent,'許可済み');
  assert.equal(s.el.aux.dataset.ok,'true');
  assert.equal(s.el.b1.dataset.ok,'true');
  assert.equal(s.el.request.hidden,true);
  assert.equal(s.el.heading.textContent,'設定が完了しました。このタブは閉じても大丈夫です');
  assert.equal(document.body.dataset.result,'ready');
  assert(!html.includes('Keep this page open'));
  assert(!html.includes('このタブを開いたまま'));
});
test('Permission dismissed と明示的なブロックを区別し、再試行を強制しない',async t=>{
  const s=await page(t);
  s.denied=new DOMException('Permission dismissed','NotAllowedError');
  await s.el.request.onclick();
  assert.match(s.el.heading.textContent,/完了していません/);
  assert.equal(s.el.request.hidden,false);
  s.permission='denied';
  await s.el.refresh.onclick();
  assert.match(s.el.heading.textContent,/ブロック/);
  assert.equal(s.el.request.hidden,true);
  assert.deepEqual(s.record,['scan','request','scan']);
});
test('許可済みの再表示ではマイクに触れず、物理・既定・別の出力を使わない',async t=>{
  const s=await page(t,'granted');
  assert.equal(s.el.aux.dataset.ok,'true');
  s.list=[{...output,deviceId:'default'},{...output,deviceId:'communications'},{...output,label:'Voicemeeter Input'},input];
  await s.el.refresh.onclick();
  assert.equal(s.el.aux.dataset.ok,'false');
  assert.match(s.el.heading.textContent,/見つかりません/);
  assert.deepEqual(s.record,['scan','scan']);
});
test('デバイス列挙の失敗でもマイクを停止し、通話開始は行わない',async t=>{
  const s=await page(t);
  s.error=true;
  await s.el.request.onclick();
  assert.equal(s.streamAlive,false);
  assert.equal(s.el.aux.dataset.ok,'false');
  assert.match(s.el.heading.textContent,/取得できません/);
  assert.deepEqual(s.record,['scan','request','stop','scan']);
});
test('連打やタブ離脱があっても、許可後のストリームは必ず解放',async t=>{
  const s=await page(t);
  let complete;
  s.before=new Promise(r=>complete=r);
  const pending=s.el.request.onclick();
  await s.el.request.onclick();
  s.events.pagehide();
  complete();
  await pending;
  assert.equal(s.streamAlive,false);
  assert.deepEqual(s.record,['scan','request','stop']);
});
test('英語の許可案内と結果を日本語に切り替えても、再検索やマイクの再要求はしない',async t=>{
  const s=await page(t,'prompt','en-US');
  assert.equal(s.el.permission.textContent,'Not yet granted');
  assert.equal(s.el.heading.textContent,'Microphone permission required');
  s.language('ja');
  assert.equal(s.el.permission.textContent,'未許可');
  assert.deepEqual(s.record,['scan']);
  await s.el.request.onclick();
  s.language('en');
  assert.equal(s.el.aux.textContent,'Detected');
  assert.equal(s.el.permission.textContent,'Granted');
  assert.equal(s.el.heading.textContent,'Setup is complete. You can close this tab.');
  assert.match(s.el.message.textContent,/microphone is off/);
  assert.deepEqual(s.record,['scan','request','stop','scan']);
});
test('英語のブロック表示と許可拒否からの復帰手順でもマイクは起動しない',async t=>{
  const s=await page(t,'denied','en');
  assert.equal(s.el.permission.textContent,'Blocked');
  assert.match(s.el.heading.textContent,/blocked/);
  assert.match(s.el.tip.textContent,/dedicated Chrome/);
  assert.equal(s.el.request.hidden,true);
  await s.el.refresh.onclick();
  assert.deepEqual(s.record,['scan','scan']);
});
test('Chromeが既定として示すVoicemeeterの入力・出力のみ日英で注意し、名前を表示しない',async t=>{
  const s=await page(t,'granted');
  const notice=s.el.defaultNotice;
  assert.equal(notice.hidden,true);
  for(const kind of ['audioinput','audiooutput']){
    s.list=[output,input,{kind,deviceId:'default',label:'Default - Voicemeeter private-test'}];
    await s.el.refresh.onclick();
    assert.equal(notice.hidden,false);
    assert.match(notice.textContent,/Chrome から見える/);
    assert.ok(!notice.textContent.includes('private-test'));
    assert.equal(s.el.aux.dataset.ok,'true');
    assert.equal(s.el.b1.dataset.ok,'true');
  }
  s.language('en');
  assert.match(notice.textContent,/Chrome lists a virtual device/);
  assert.ok(!notice.textContent.includes('private-test'));
  assert.deepEqual(s.record,['scan','scan','scan']);
  s.events.pagehide();
  assert.equal(notice.hidden,true);
});

test('既定の機器名を取得できない場合は直前の警告を消し、正常とは断定しない',async t=>{
  const s=await page(t,'granted');
  s.list=[{...output,deviceId:'default'}];
  await s.el.refresh.onclick();
  assert.equal(s.el.defaultNotice.hidden,false);
  assert.equal(s.el.aux.dataset.ok,'false');
  s.list=[{...input,deviceId:'default',label:''},{...output,deviceId:'communications'},
    {...output,deviceId:'default',kind:'videoinput'}];
  await s.el.refresh.onclick();
  assert.equal(s.el.defaultNotice.hidden,true);
  assert.equal(s.el.aux.dataset.ok,'false');
  assert.equal(s.el.b1.dataset.ok,'false');
  s.error=true;
  await s.el.refresh.onclick();
  assert.equal(s.el.defaultNotice.hidden,true);
  assert.deepEqual(s.record,['scan','scan','scan','scan']);
});
test('音声許可・一意の AUX と B1 が揃うときだけ設定完了。抜き差し時は再確認し、マイクを起動しない',async t=>{
  const s=await page(t,'granted');
  for(const list of [
    [output],[input],[output,{...input,deviceId:'communications'}],
    [output,{...input,kind:'audiooutput'}],[output,{...input,label:'Voicemeeter Out B2'}],
    [output,input,{...input,deviceId:'b1-duplicate'}],
    [output,input,{...output,deviceId:'aux-duplicate'}]
  ]){
    s.list=list;
    await s.events.devicechange();
    assert.equal(document.body.dataset.result,'error');
    assert.doesNotMatch(s.el.heading.textContent,/閉じて/);
  }
  s.list=[output,input];await s.events.devicechange();
  assert.equal(document.body.dataset.result,'ready');
  assert(s.record.every(x=>x==='scan'));
});
test('マイク権限の失効・拒否・不明は機器名が見えていても完了にしない',async t=>{
  const s=await page(t,'granted','en');
  s.labelsVisible=true;
  for(const [permission,label] of [['denied',/blocked/],['prompt',/required/],['unknown',/Could not confirm/]]){
    s.permission=permission;
    await s.events.permissionchange();
    assert.match(s.el.heading.textContent,label);
    assert.notEqual(document.body.dataset.result,'ready');
    assert.equal(s.el.request.hidden,permission==='denied');
  }
  assert(s.record.every(x=>x==='scan'));
});
test('機器交換を非表示中に受け取ると古い完了を破棄し、前面に戻るまで再列挙を待つ',async t=>{
  const s=await page(t,'granted');
  document.visibilityState='hidden';
  s.list=[output];
  s.events.devicechange();
  assert.equal(document.body.dataset.result,'waiting');
  assert.deepEqual(s.record,['scan']);
  document.visibilityState='visible';
  s.events.visibilitychange();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(document.body.dataset.result,'error');
  assert.match(s.el.heading.textContent,/仮想入力/);
  assert.deepEqual(s.record,['scan','scan']);
});
