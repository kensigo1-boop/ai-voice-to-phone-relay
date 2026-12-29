import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {virtualLabel,validTime,validTab,validToken} from '../extension/core.js';
const code=readFileSync(new URL('../extension/offscreen.js',import.meta.url),'utf8');

function fixture(){
  let now=0, receive,deviceChange, ended;
  const m={linked:false,stopped:false,volume:0,events:[]},timers={};
  const tr={readyState:'live',stop(){m.stopped=true},addEventListener(name,cb){ended=cb}};
  class AudioContext{
    constructor(){m.ctx=this;this.state='running'}
    setSinkId(sink){this.sinkId=sink}
    resume(){}
    async close(){this.state='closed'}
    createMediaStreamSource(){return {connect:t=>t,disconnect(){}}}
    createGain(){return {connect:t=>t,gain:{setValueAtTime:n=>m.volume=n},disconnect(){}}}
    createAnalyser(){return {connect(){m.linked=true},disconnect(){m.linked=false},getFloatTimeDomainData:b=>b.fill(.1)}}
  }
  vm.runInNewContext(code,{AudioContext,Date:{now:()=>now},setInterval:(cb,ms)=>{timers[ms]=cb;return ms},
    clearInterval:ms=>delete timers[ms],navigator:{mediaDevices:{
      addEventListener:(n,cb)=>deviceChange=cb,
      getUserMedia:async opt=>{assert.equal(opt.audio.mandatory.chromeMediaSource,'tab');assert.equal(opt.video,false);
        return {getAudioTracks:()=>[tr],getTracks:()=>[tr]};}}},
    chrome:{runtime:{id:'test',onMessage:{addListener:fn=>receive=fn},
      sendMessage:async msg=>{m.events.push(msg.type);return {ok:true}}}}});
  m.send=(type,args={},sender={})=>new Promise(r=>receive({to:'offscreen',id:'1',type,...args},{id:'test',...sender},r));
  m.start=(sinkId='aux')=>m.send('start',{streamId:'mock',sinkId,until:120000});
  m.advance=ms=>{now+=ms;timers[150]?.();timers[1000]?.()};
  m.unplug=()=>deviceChange();m.end=()=>ended();
  return m;
}
test('予約待機中は出力先に未接続。応答後だけ中継し停止時に破棄',async()=>{
  const m=fixture();assert((await m.start()).ok);
  m.advance(1000);assert(!m.linked);assert.equal((await m.send('status')).lastSignal,0);
  assert(!(await m.send('gate',{id:'other',open:true})).ok);assert(!m.linked);
  await m.send('gate',{open:true});m.advance(1000);assert(m.linked);assert(m.volume>0);
  assert.equal((await m.send('status')).lastSignal,2000);
  await m.send('gate',{open:false});assert(!m.linked);assert.equal(m.volume,0);
  await m.send('stop');assert(m.stopped);assert.equal(m.ctx.state,'closed');
});
test('通話中に監視が15秒止まると音声を遮断',async()=>{
  const m=fixture();await m.start();await m.send('gate',{open:true});m.advance(15000);
  assert(m.stopped&&!m.linked);assert(m.events.includes('bridgeLost'));
});
test('手動中継の上限・機器変更・取り消し・出力逸脱で停止',async()=>{
  for(const action of [m=>m.advance(120000),m=>m.unplug(),m=>m.end(),m=>{m.ctx.sinkId='default';m.advance(1000)}]){
    const m=fixture();await m.start();await m.send('gate',{open:true,manual:true});
    m.advance(16000);assert(m.linked);action(m);assert(m.stopped&&!m.linked);
  }
});
test('日時変更で待機期限が更新され、監視が途絶えたら解放',async()=>{
  const m=fixture();await m.start();assert((await m.send('extend',{until:180000})).ok);
  for(let i=0;i<32;i++){m.advance(4000);await Promise.resolve();await Promise.resolve();await Promise.resolve();await Promise.resolve();}
  assert(!m.stopped);m.advance(46000);assert(m.stopped);
});
test('仮想機器、日時、HTTPS、鍵の範囲',async()=>{
  for(const d of ['','default','communications'])assert(!(await fixture().start(d)).ok);
  assert(virtualLabel('Voicemeeter AUX Input (VB-Audio Voicemeeter VAIO)'));
  for(const d of ['CABLE Input','Default - Voicemeeter AUX Input','Speakers','Voicemeeter Input'])assert(!virtualLabel(d));
  assert(validTime(30000,0)&&validTime(30*86400000,0));assert(!validTime(29999,0)&&!validTime(30*86400000+1,0));
  assert(validTab('https://chatgpt.com/dots/demo','dot'));assert(!validTab('https://chatgpt.com.example.com/dots/demo','dot'));
  assert(!validTab('file:///local','other'));assert(!validTab('https://someone@example.org/','muse'));
  assert(validTab('https://muse.ai/','muse'));assert(!validTab('https://muse.ai.example.test','muse'));
  assert(!validTab('https://muse.ai:8080','muse'));assert(!validTab('https://example.org/','muse'));
  assert(validToken('a'.repeat(64))&&!validToken('a'.repeat(63)));
});

test('通話目的は同じ予約のワーカーにだけ一度渡す。状態確認と停止後には残らない',async()=>{
  for(const finish of ['send','cancel','devicechange']){
    const m=fixture();
    assert((await m.send('start',{streamId:'s',sinkId:'aux',until:20000,envelope:'private fixture'})).ok);
    assert(!JSON.stringify(await m.send('status')).includes('private'));
    assert(!(await m.send('takePurpose',{id:'other'})).ok);
    assert(!(await m.send('takePurpose',{},{tab:{id:1}})).ok);
    if(finish==='send')assert.equal((await m.send('takePurpose')).envelope,'private fixture');
    if(finish==='cancel')await m.send('stop');
    if(finish==='devicechange')m.unplug();
    assert(!(await m.send('takePurpose')).ok);
    assert(!m.linked);
  }
});
