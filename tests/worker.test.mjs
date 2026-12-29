import test from 'node:test';
import assert from 'node:assert/strict';
import {LATE, PORT} from '../extension/core.js';
import {purposeMessage} from '../extension/purpose.js';
import {timing,traceRows} from '../extension/trace.js';

// Run the actual worker and voice adapters against in-memory browser, DOM, audio,
// clock and phone doubles. No browser, credentials or network access are needed.
let sequence = 0;
const url = 'https://chatgpt.com/dots/test';
const token = 'a'.repeat(64);
const recipient = 'fixture';
const defaults = {ring:45, limit:300, retry:false};

async function fixture(t) {
  const listeners = {}, alarms = new Map(), timers = new Map(), events = [];
  const saved = {},disk={};
  const m = {
    now:1_800_000_000_000, live:true, recipient, events, alarms, timers, saved,disk,
    ai:false, capture:false, gate:false, context:false, phone:{state:'ended'}
  };
  const listen = name => ({addListener(fn) { listeners[name] = fn; }});
  const replace = (name, value) => {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {value, configurable:true, writable:true});
    t.after(() => old ? Object.defineProperty(globalThis, name, old) : delete globalThis[name]);
  };
  t.mock.method(Date, 'now', () => m.now);
  // Short adapter waits advance by a microtask. Repeating watchdogs, the capture
  // timeout and phone polls do not run unless the test explicitly fires them.
  let timerId = 0;
  function schedule(fn, ms, repeat) {
    const id = ++timerId;
    timers.set(id, {fn, ms, repeat});
    const ringingPoll=ms===500&&saved.job?.phase==='calling'&&saved.job.aiFirst;
    if (!repeat && ms < 1000 && !ringingPoll) queueMicrotask(() => { if (timers.delete(id)) fn(); });
    return id;
  }
  replace('setTimeout', (fn, ms) => schedule(fn, ms, false));
  replace('setInterval', (fn, ms) => schedule(fn, ms, true));
  replace('clearTimeout', id => timers.delete(id));
  replace('clearInterval', id => timers.delete(id));
  replace('__asaOwner030', undefined);
  replace('__asaMuseOwner050', undefined);
  replace('__asaChatGPTOwner060', undefined);
  replace('location', {href:url});
  replace('getComputedStyle', () => ({visibility:'visible'}));
  // The same control remains in the DOM while this mock call is active.
  // Replace it explicitly only when simulating a new session or a re-render.
  const makeButton=()=>({
    get textContent(){return m.ai?'End call':'通話を開始';},
    getAttribute(k){return k==='data-call-id' ? m.sessionId??null : null;},
    getClientRects(){return [{}];},
    click(){
      events.push(m.ai?'ai:end':'ai:start');
      m.ai=!m.ai;
    }
  });
  let button=makeButton();
  m.replaceCall=()=>{button=makeButton();m.ai=true;};
  replace('document', {querySelectorAll() {
    if (m.missingControls) return [];
    return m.ambiguous ? [button, button] : [button];
  }});
  replace('chrome', {
    runtime:{
      id:'mock', onMessage:listen('message'), getURL:s => 'chrome-extension://mock/'+s,
      getContexts:async () => m.context ? [{}] : [],
      async sendMessage(message) {
        const {type, open, id} = message;
        assert.equal(message.to, 'offscreen');
        events.push('audio:' + (type === 'gate' ? String(open) : type));
        if (type === 'start') {
          m.envelope = message.envelope;
          m.capture = true; m.routeId = id; m.until = message.until;
        } else if (type === 'stop') {
          m.envelope='';
          m.capture = m.gate = false;
        } else if (!m.capture || id !== m.routeId) {
          return {ok:false};
        } else if (type === 'takePurpose') {
          const envelope=m.envelope;
          m.envelope='';
          return {ok:!!envelope,envelope};
        } else if (type === 'gate') {
          m.gate = open;
        } else if (type === 'extend') {
          if (m.rejectExtend) return {ok:false};
          m.until = message.until;
        }
        return {ok:true};
      }
    },
    storage:{local:{
      get:async key=>({[key]:structuredClone(disk[key])}),
      remove:async key=>{delete disk[key];},
      set:async values=>Object.assign(disk,structuredClone(values))
    },session:{
      get:async key => ({[key]:structuredClone(saved[key])}),
      remove:async key=>{delete saved[key];},
      set:async values => Object.assign(saved, structuredClone(values))
    }},
    tabs:{get:async id => ({id, url:location.href,active:!m.inactive}), onUpdated:listen('updated'), onRemoved:listen('removed')},
    alarms:{
      create:async (key, config) => alarms.set(key,config),
      clear:async key => alarms.delete(key), onAlarm:listen('alarm')
    },
    scripting:{
      async executeScript({target,func,args}) {
        assert.equal(target.tabId, 7);
        if(['dotPurpose','musePurpose'].includes(func.name)){
          const [action,id,expected,text]=args;
          events.push('purpose:'+action);
          assert.equal(expected,location.href);
          assert.equal(func.name,expected==='https://muse.ai/'?'musePurpose':'dotPurpose');
          if(action!=='inspect')assert.deepEqual(target.documentIds,['test-document']);
          if(action==='stage')m.stagedText=text;
          if(action==='send')m.onSend?.();
          if(action==='stage')m.onStage?.();
          const values={probe:'empty',inspect:'empty',diagnose:'empty',stage:'staged',send:'clicked',verify:'echo',release:'released'};
          return [{frameId:0,documentId:action===m.moveAt?'moved':'test-document',
            result:m.results?.[action]??values[action]}];
        }
        const response=m.onVoice?.(args[0],args,target);
        if(response)return [{frameId:0,documentId:'test-document',result:response}];
        return [{frameId:0,documentId:'test-document',result:func(...args)}];
      }
    },
    offscreen:{
      async createDocument(){m.context = true;},
      async closeDocument(){m.context = m.capture = m.gate = false;}
    },
    tabCapture:{getMediaStreamId:async () => 'test-stream'}
  });
  replace('fetch', async (address, request) => {
    const endpoint = new URL(address);
    assert.equal(endpoint.origin, 'http://127.0.0.1:'+PORT);
    assert.equal(request.method, 'POST');
    assert.equal(request.headers.Authorization, 'Bearer '+token);
    const path = endpoint.pathname.slice(1);
    const data = JSON.parse(request.body);
    (m.bodies??=[]).push(data);
    events.push('api:'+path);
    let result = {recipient:m.recipient, live:m.live};
    if (m.phoneError&&(path==='status'||path==='cancel'))
      return {ok:false,json:async()=>({ok:false,error:m.phoneError})};
    switch(path) {
      case 'check': break;
      case 'arm':
        m.phone = {state:'armed', when:data.when};
        m.reservation = data;
        break;
      case 'edit':
        m.phone.when = data.when;
        result = {...m.phone};
        break;
      case 'ready': m.onReady?.(); break;
      case 'dial':
        m.phone = {state:'ringing',attempt:data.attempt}; m.onDial?.(); result = m.phone;
        break;
      case 'status': m.onStatus?.(); result = {...m.phone}; break;
      case 'cancel':
        if (m.cancelFails) result = {state:'unconfirmed'};
        else m.phone = result = {state:'ended'};
        break;
      default: throw Error('Unexpected helper request '+path);
    }
    return {ok:true, json:async () => ({ok:true, ...result})};
  });
  await import('../extension/worker.js?test=' + ++sequence);
  m.send = (data,origin={}) => new Promise(resolve => {
    const accepted = listeners.message({to:'worker', ...data},{id:'mock',...origin},resolve);
    assert.equal(accepted,true);
  });
  m.ownershipLost=(id,origin={})=>new Promise(resolve=>{
    const sender={id:'mock',tab:{id:7},frameId:0,url,documentId:'test-document',...origin};
    assert.equal(listeners.message({to:'worker',type:'ownershipLost',id},sender,resolve),true);
  });
  m.arm = props => m.send({
    type:'arm', mode:'dot', token, recipient, url, tabId:7, when:m.now+60000,
    sink:'test-aux', label:'Voicemeeter AUX Input (VB-Audio Voicemeeter VAIO)',
    immediate:false, rehearsal:true, ...defaults, ...props
  });
  m.liveNow = props => m.arm({rehearsal:false, immediate:true, ...props});
  m.count = event => events.filter(e=>e===event).length;
  m.status = () => m.send({type:'status'});
  m.stop = () => m.send({type:'stop'});
  m.alarm = (name='asa-start') => {
    listeners.alarm({name});
    return m.status(); // Queued behind the alarm handler.
  };
  m.pulse = () => m.send({type:'pulse',id:m.routeId});
  m.fastPoll = async (ms=2000) => {
    const poll = [...timers.entries()].find(([,v]) => v.ms === ms && !v.repeat);
    assert.ok(poll, 'expected a scheduled phone poll');
    timers.delete(poll[0]);
    m.now += poll[1].ms;
    await poll[1].fn();
    return m.status();
  };
  m.assertClosed = () => {
    assert.equal(m.capture,false);
    assert.equal(m.context,false);
    assert.equal(m.gate,false);
    assert.equal(alarms.size,0);
    assert.equal(saved.job?.token,undefined);
    assert.equal(saved.job?.recipient,undefined);
    assert.equal(saved.job?.url,undefined);
    assert.ok(!m.envelope);
  };
  return m;
}

const draftPage={url:'chrome-extension://mock/request.html',frameId:0,tab:{id:19}};
const panel={url:'chrome-extension://mock/popup.html?source=7',frameId:0,tab:{id:21}};
function bindPanel(m){m.saved['source:7']={url:location.href,panel:21};}
test('Dots 接続確認は画面の読み取りだけ。失敗時は目的欄とチャット欄を区別する',async t=>{
  const m=await fixture(t);bindPanel(m);
  const request={type:'probe',tabId:7,url,mode:'dot'};
  const r=await m.send(request,panel);
  assert.ok(r.ok&&r.voiceReady&&r.composerReady&&!r.problem);
  m.results={inspect:'blocked',diagnose:'editor-not-empty'};
  assert.match((await m.send(request,panel)).problem,/Dotsのチャット欄が空ではありません/);
  assert.deepEqual(m.events,['purpose:diagnose','purpose:diagnose']);
  const grant=await m.send({type:'delegateAllow',tabId:7,url,mode:'dot',recipient,token,live:false,
    approve:true,locale:'ja',sink:'test-aux',label:'Voicemeeter AUX Input (VB-Audio Voicemeeter VAIO)',...defaults},panel);
  // Approval alone has no message yet. A purpose-bearing booking must
  // still reject the non-empty composer before registration.
  assert.ok(grant.ok);
  const d=await m.send(draftFor(m),draftPage);
  const preview=await m.send({type:'delegatePreview',id:d.id},draftPage);
  const commit=await m.send({type:'delegateCommit',id:d.id,grantId:preview.grantId,ack:true},draftPage);
  assert.equal(commit.ok,false);
  assert.ok(!m.saved.delegation);
  const dry=await m.arm({probePurpose:true,immediate:true});
  assert.match(dry.error,/Dotsのチャット欄が空ではありません/);
  assert.ok((await m.status()).trace.some(x=>x.code==='composer-editor-not-empty'));
  for(const event of ['audio:start','api:arm','api:dial','ai:start','purpose:stage'])assert.equal(m.count(event),0);
});
test('Dots の開始失敗と後始末の問題を順に残し、発信要求なしを確認できる',async t=>{
  const m=await fixture(t);m.cancelFails=true;
  m.onVoice=a=>a==='poll'?{state:'unknown',reason:'multiple'}:a==='end'?{state:'unknown',reason:'replaced'}:null;
  await m.liveNow();
  const r=await m.status();assert.equal(r.phase,'error');
  assert.ok(r.note.indexOf('応答可能')>=0&&r.note.indexOf('応答可能')<r.note.indexOf('特定できません'));
  assert.match(r.note,/手動確認/);
  const steps=r.trace.map(x=>x.code);
  for(const c of ['ready','start-click','voice-multiple','voice-replaced','ai-unconfirmed','phone-unconfirmed','sharing-off'])assert.ok(steps.includes(c),c);
  assert.equal(m.count('api:dial'),0);assert.ok(!steps.includes('dial-request'));
  for(const secret of [url,recipient,token])assert.ok(!JSON.stringify(r.trace).includes(secret));
});
test('今すぐと時刻指定の診断で AI 追跡、発信要求、呼出、応答、中継、終了を分離',async t=>{
  for(const immediate of [true,false]){
    const m=await fixture(t);await m.arm({immediate,rehearsal:false});
    if(!immediate){m.now+=60000;await m.alarm();}
    const ringing=await m.status();assert.equal(ringing.phase,'calling');
    assert.ok(!ringing.trace.some(x=>['answered','relay'].includes(x.code)));
    m.phone.state='connected';await m.fastPoll();await m.stop();
    const r=await m.status();assert.equal(r.immediate,immediate);
    const codes=r.trace.map(x=>x.code);
    const order=['start-click','owned','dial-request','ringing','answered','relay','ended'];
    assert.deepEqual(codes.filter(x=>order.includes(x)),order);
    assert.ok(['ai-idle','phone-idle','sharing-off'].every(x=>codes.includes(x)));
    assert.equal(m.count('api:dial'),1);m.assertClosed();
  }
});
function draftFor(m){
  return {type:'draftCreate',mode:'dot',when:Math.ceil((m.now+7200000)/60000)*60000,
    zone:Intl.DateTimeFormat().resolvedOptions().timeZone,purpose:'出勤に間に合うよう起こしてね',aiFirst:true};
}
test('AI draft: selected AI tab can be in the background, apply is non-consuming',async t=>{
  const m=await fixture(t), input=draftFor(m);
  bindPanel(m);
  const [a,b]=await Promise.all([m.send(input,draftPage),m.send(input,draftPage)]);
  assert(a.ok);assert.equal(b.error,'exists');assert(!a.expires);
  assert(!m.saved.job);assert.equal(m.disk.pendingDraft.purpose,input.purpose);
  const status=await m.send({type:'status'},panel);
  assert.equal(status.phase,'idle');assert.equal(status.draft.id,a.id);
  assert(!JSON.stringify(status).includes(input.purpose));
  assert.equal((await m.status()).draft,undefined);
  const take={type:'draftTake',id:a.id,tabId:7,url};
  for(const sender of [draftPage,{},{...panel,tab:{id:4}}])assert(!(await m.send(take,sender)).ok);
  assert(!(await m.send({...take,url:'https://muse.ai/'},panel)).ok);
  m.inactive=true;
  const [first,again]=await Promise.all([m.send(take,panel),m.send(take,panel)]);
  assert.equal(first.draft.purpose,input.purpose);assert(again.ok);
  assert.equal(m.disk.pendingDraft.id,a.id);assert.equal(m.alarms.size,0);assert.deepEqual(m.events,[]);
});
test('AI draft: no arbitrary parameters, real actions, automatic replacement or interference with an active job',async t=>{
  const m=await fixture(t), input=draftFor(m);
  for(const extra of [{mode:'muse'},{token},{recipient},{url},{aiFirst:1},{rehearsal:false},{immediate:true},
    {purposeConsent:true},{retry:true},{purpose:''},{when:m.now},{zone:'Unknown'},{purpose:'a'.repeat(301)}])
    assert(!(await m.send({...input,...extra},draftPage)).ok);
  for(const origin of [panel,{...draftPage,frameId:2},{...draftPage,url:draftPage.url+'?x=1'},{url:'https://muse.ai/'}])
    assert(!(await m.send(input,origin)).ok);
  assert.deepEqual(m.events,[]);assert.deepEqual(m.saved,{});
  assert((await m.arm()).ok);
  const before=structuredClone(m.saved),events=[...m.events];
  assert.equal((await m.send(input,draftPage)).error,'busy');
  for(const type of ['arm','stop','status','edit','pulse','bridgeLost','check','probe'])
    assert(!(await m.send({type},draftPage)).ok);
  assert.deepEqual(m.saved,before);assert.deepEqual(m.events,events);
  await m.stop();m.assertClosed();
});
test('AI draft: old drafts remain available for editing, stale deletion cannot clear a newer draft',async t=>{
  const m=await fixture(t), input={...draftFor(m),mode:'muse-web'};
  const a=await m.send(input,draftPage);
  assert((await m.send({type:'draftDelete',id:a.id},draftPage)).ok);
  const b=await m.send(input,draftPage);
  assert(!(await m.send({type:'draftDelete',id:a.id},panel)).ok);
  m.now=input.when+1000;location.href='https://muse.ai/';bindPanel(m);
  assert((await m.send({type:'draftTake',url:location.href,id:b.id,tabId:7},panel)).ok);
  assert.equal((await m.send({type:'status'},panel)).draft.bookable,false);
  assert.equal(m.disk.pendingDraft.id,b.id);assert.deepEqual(m.events,[]);
});

async function delegationFixture(t,live=true,fields={}){
  const m=await fixture(t);bindPanel(m);
  const permission={type:'delegateAllow',tabId:7,mode:'dot',url,recipient,token,live,approve:true,locale:'ja',
    sink:'test-aux',label:'Voicemeeter AUX Input (VB-Audio Voicemeeter VAIO)',...defaults};
  assert(!(await m.send(permission,draftPage)).ok);
  assert(!(await m.send({...permission,retry:true},panel)).ok);
  const grant=await m.send(permission,panel);assert(grant.ok);
  const d=await m.send({...draftFor(m),...fields},draftPage);assert(d.ok);
  const preview=await m.send({type:'delegatePreview',id:d.id},draftPage);assert(preview.ok);
  assert(!JSON.stringify([preview,grant,m.disk]).includes(token));
  assert.equal(m.count('api:arm'),0);
  const commit={type:'delegateCommit',id:d.id,grantId:preview.grantId,ack:true};
  return {m,commit,preview,grant:grant.grant};
}
test('目的なしの委任はチャットの下書きを残し、音声だけを予約できる',async t=>{
  for(const live of [false,true]){
    const {m,commit,preview}=await delegationFixture(t,live,{purpose:'',aiFirst:false});
    assert.equal(preview.envelope,'');
    m.results={inspect:'blocked',diagnose:'editor-not-empty'};
    const a=await m.send(commit,draftPage);assert.ok(a.ok);
    m.now=a.when;await m.alarm();
    assert.ok(m.events.every(e=>!e.startsWith('purpose:')));
    assert.equal(m.count('api:dial'),live?1:0);
    assert.equal(m.count('ai:start'),live?1:0);
    await m.stop();m.assertClosed();
  }
});
test('予約待ち156秒をWindows照合時間に含めず、二重起動を防ぐ',async t=>{
  const m=await fixture(t);
  await m.arm({when:m.now+156000,rehearsal:false});
  m.now+=100000;await m.pulse();
  const timeout=[...m.timers.values()].find(x=>x.ms===56000);
  assert.ok(timeout);
  m.onReady=()=>{m.now+=38;};
  m.now+=56009;
  await Promise.all([timeout.fn(),m.alarm(),m.pulse()]);
  const s=await m.status();
  assert.equal(m.count('api:dial'),1);
  assert.deepEqual(timing(traceRows(s.trace,'ja'),1),{wait:156009,start:9,check:38,dial:47,ringing:47});
  await m.stop();m.assertClosed();
});
test('AI delegation: single reviewed request can register exactly once, no call at registration',async t=>{
  const {m,commit,preview}=await delegationFixture(t);
  for(const extra of [{ack:false},{retry:true},{recipient},{grantId:'changed'},{id:'other'},{mode:'dot'},{purpose:'other'}])
    assert(!(await m.send({...commit,...extra},draftPage)).ok);
  assert(!(await m.send(commit,panel)).ok);
  const [a,b]=await Promise.all([m.send(commit,draftPage),m.send(commit,draftPage)]);
  assert(a.ok&&a.live&&!b.ok);assert.equal(m.saved.job.phase,'armed');
  assert.equal(m.saved.job.when,a.when);assert.equal(m.saved.job.retry,false);
  assert.equal(m.envelope,preview.envelope);assert.equal(m.count('api:arm'),1);
  assert.equal(m.count('api:dial'),0);assert.equal(m.count('purpose:send'),0);
  assert(!m.saved.delegation&&!m.disk.pendingDraft);
  await m.stop();m.assertClosed();
});
test('AI delegation: practice preserves draft, no message or call at the scheduled time',async t=>{
  const {m,commit,preview}=await delegationFixture(t,false);
  assert.equal(preview.envelope,'');
  const a=await m.send(commit,draftPage);assert(a.ok&&!a.live);
  m.now=a.when;assert.equal((await m.alarm()).phase,'done');
  assert.equal(m.disk.pendingDraft.id,commit.id);assert(!m.saved.delegation);
  for(const key of ['purpose:send','ai:start','api:dial'])assert.equal(m.count(key),0);
  m.assertClosed();
});
test('AI delegation: revoke, expiry, recipient, document or page changes prevent registration',async t=>{
  for(const fault of ['revoke','expiry','recipient','document','page','helper']){
    const {m,commit,grant}=await delegationFixture(t);
    if(fault==='revoke')assert((await m.send({type:'delegateRevoke',id:grant.id},panel)).ok);
    if(fault==='expiry')m.now=grant.expires;
    if(fault==='recipient')m.recipient='different';
    if(fault==='document')m.moveAt='inspect';
    if(fault==='page')location.href=url+'-new';
    if(fault==='helper')m.live=false;
    assert(!(await m.send(commit,draftPage)).ok,fault);
    assert(!(await m.send(commit,draftPage)).ok);
    assert(!m.capture&&!m.saved.delegation);assert.equal(m.disk.pendingDraft.id,commit.id);
    assert.equal(m.count('api:arm'),0);assert.equal(m.count('api:dial'),0);
  }
});

test('設定不足・実行時刻の範囲外・既定の音声出力は共有前に拒否', async t => {
  const m = await fixture(t);
  for (const option of [
    {rehearsal:undefined}, {immediate:null}, {token:''}, {recipient:''},
    {when:m.now+29999}, {when:m.now+30*86400000+1},
    {ring:14}, {ring:91}, {limit:59}, {limit:1801}, {retry:1},
    {url:'https://example.test/dots/abc'}, {sink:'default'}, {sink:'communications'},
    {label:'CABLE Input'}
  ]) assert.equal((await m.arm(option)).ok,false);
  assert.deepEqual(m.events,[]);
});

test('予約照合と時刻到達、重複通知でも発信は一度、応答後だけ中継、相手が終話', async t => {
  const m = await fixture(t);
  assert.equal((await m.send({type:'check',token})).recipient,recipient);
  assert.ok((await m.arm({rehearsal:false})).ok);
  const s = await m.status();
  assert.equal(s.phase,'armed');
  assert.equal(s.token,undefined);
  assert.equal(m.alarms.get('asa-start').when,s.when);
  assert.equal((await m.arm()).ok,false);
  assert.equal(m.gate,false);
  m.now = s.when-1;
  assert.equal((await m.alarm()).phase,'armed');
  assert.equal(m.count('api:dial'),0);
  m.now++;
  await Promise.all([m.alarm(),m.alarm('asa-watch'),m.pulse()]);
  assert.equal((await m.status()).phase,'calling');
  assert.equal(m.count('api:dial'),1);
  assert.equal(m.count('ai:start'),1);
  assert.ok(m.events.indexOf('ai:start')<m.events.indexOf('api:dial'));
  assert.equal(m.count('audio:true'),0);
  m.phone.state='connected';
  assert.equal((await m.fastPoll()).phase,'connected');
  assert.ok(m.gate);
  m.phone={state:'ended',reason:'remote'};
  assert.equal((await m.fastPoll()).phase,'done');
  assert.equal(m.count('ai:end'),1);
  assert.equal(m.timers.size,0);
  m.assertClosed();
});

test('今すぐ予行は電話とAIを起動せず、共有を閉じる', async t => {
  const m = await fixture(t);
  m.live=false;
  assert.ok((await m.arm({immediate:true})).ok);
  const s = await m.status();
  assert.equal(s.phase,'done');
  assert.match(s.note,/予行完了/);
  assert.equal(m.count('api:ready'),1);
  for (const name of ['api:dial','ai:start','ai:end','audio:true']) assert.equal(m.count(name),0);
  m.assertClosed();
});

test('予行専用の補助ツールでは即時の本番発信を拒否', async t => {
  const m = await fixture(t);
  m.live=false;
  assert.equal((await m.liveNow()).ok,false);
  assert.equal(m.count('ai:start'),0);
  assert.equal(m.count('api:dial'),0);
  m.assertClosed();
});

test('即時発信、応答後の会話上限で終了', async t => {
  const m = await fixture(t);
  assert.ok((await m.liveNow({ring:15,limit:60})).ok);
  assert.equal(m.reservation.ring,15);
  assert.equal(m.reservation.limit,60);
  assert.equal(m.phone.state,'ringing');
  m.phone.state='connected';
  await m.pulse();
  assert.ok(m.gate);
  m.phone={state:'ended',reason:'limit'};
  const s = await m.fastPoll();
  assert.equal(s.phase,'done');
  assert.match(s.note,/上限/);
  assert.equal(m.ai,false);
  m.assertClosed();
});

test('日時・上限・再試行を変更し、元の予約時刻には発信せず取消可能', async t => {
  const m = await fixture(t);
  await m.arm({rehearsal:false});
  const when=m.now+300000;
  assert.ok((await m.send({type:'edit',when,ring:25,limit:420,retry:true})).ok);
  const s=await m.status();
  assert.equal(s.when,when);
  assert.equal(s.ring,25);
  assert.equal(s.limit,420);
  assert.ok(s.retry);
  assert.equal(m.alarms.get('asa-start').when,when);
  assert.ok(m.until>when);
  m.now+=60000;
  assert.equal((await m.alarm()).phase,'armed');
  assert.ok((await m.stop()).ok);
  m.now=when;
  assert.equal((await m.alarm()).phase,'done');
  assert.equal(m.phone.state,'ended');
  assert.equal(m.count('api:dial'),0);
  m.assertClosed();
});

test('日時変更中に音声側の延長に失敗したら予約全体を解除', async t => {
  const m = await fixture(t);
  await m.arm();
  m.rejectExtend=true;
  assert.equal((await m.send({type:'edit',when:m.now+90000,...defaults})).ok,false);
  assert.equal((await m.status()).phase,'error');
  assert.equal(m.phone.state,'ended');
  m.assertClosed();
});

test('開始通知欠落時は音声側の監視通知でも予約を実行', async t => {
  const m = await fixture(t);
  await m.arm();
  m.now+=60000;
  await m.pulse();
  assert.equal((await m.status()).phase,'done');
  assert.equal(m.count('api:ready'),1);
  assert.equal(m.count('api:dial'),0);
  m.assertClosed();
});

test('2分遅延の境界ではAIも電話も起動しない', async t => {
  const m = await fixture(t);
  await m.arm({rehearsal:false});
  m.now+=60000+LATE;
  assert.equal((await m.alarm('asa-watch')).phase,'error');
  assert.equal(m.count('api:dial'),0);
  assert.equal(m.count('ai:start'),0);
  m.assertClosed();
});

test('発信直前に宛先が変わった場合は停止', async t => {
  const m = await fixture(t);
  await m.arm({rehearsal:false});
  m.recipient='different';
  m.now+=60000;
  assert.equal((await m.alarm()).phase,'error');
  assert.equal(m.count('api:dial'),0);
  m.assertClosed();
});

test('準備中に停止要求が届けば発信しない', async t => {
  const m = await fixture(t);
  let stopping;
  m.onReady=()=>{stopping=m.stop();};
  await m.liveNow();
  await stopping;
  assert.equal(m.count('api:dial'),0);
  assert.equal(m.count('ai:start'),0);
  m.assertClosed();
});

test('応答なしは成功表示にせず、既定では再試行しない', async t => {
  const m = await fixture(t);
  await m.liveNow();
  m.phone={state:'ended',reason:'no-answer'};
  const s=await m.fastPoll();
  assert.equal(s.phase,'error');
  assert.match(s.note,/応答なし/);
  m.now+=60000;
  await m.alarm();
  assert.equal(m.count('api:dial'),1);
  assert.equal(m.ai,false);
  assert.equal(m.count('audio:true'),0);
  m.assertClosed();
});

test('応答なしの再試行は明示時だけ1回、間隔中はAI停止、3回目は禁止', async t => {
  const m = await fixture(t);
  await m.liveNow({retry:true});
  const when=m.now+60000;
  m.phone={state:'retry',reason:'no-answer',attempt:2,when};
  await m.pulse();
  assert.equal((await m.status()).phase,'retry');
  assert.equal(m.ai,false);
  assert.equal(m.gate,false);
  m.now=when-1;
  await m.alarm();
  assert.equal(m.count('api:dial'),1);
  m.now++;
  assert.equal((await m.alarm()).attempt,2);
  assert.equal(m.count('api:dial'),2);
  assert.equal(m.count('ai:start'),2);
  m.phone={state:'retry',reason:'no-answer',attempt:3,when:m.now+60000};
  assert.equal((await m.fastPoll()).phase,'error');
  m.now+=60000;
  await m.alarm();
  assert.equal(m.count('api:dial'),2);
  assert.equal(m.ai,false);
  m.assertClosed();
});

test('再試行の許可がなければ補助側の再試行要求も拒否', async t => {
  const m = await fixture(t);
  await m.liveNow();
  m.phone={state:'retry',reason:'no-answer',attempt:2,when:m.now+60000};
  assert.equal((await m.fastPoll()).phase,'error');
  assert.equal(m.count('api:dial'),1);
  m.assertClosed();
});

test('既に通話中のAIは操作しない', async t => {
  const m = await fixture(t);
  m.ai=true;
  assert.equal((await m.liveNow()).ok,false);
  assert.equal(m.ai,true);
  assert.equal(m.count('api:dial'),0);
  assert.equal(m.count('ai:end'),0);
  m.assertClosed();
});

test('AI切断で電話と共有を閉じる', async t => {
  const m = await fixture(t);
  await m.liveNow();
  m.phone.state='connected';
  await m.fastPoll();
  m.ai=false;
  const s=await m.fastPoll();
  assert.equal(s.phase,'error');
  assert.match(s.note,/AI/);
  assert.equal(m.phone.state,'ended');
  m.assertClosed();
});

test('待機中のタブ共有消失で発信禁止', async t => {
  const m = await fixture(t);
  await m.arm({rehearsal:false});
  m.capture=false;
  m.now+=60000;
  assert.equal((await m.alarm()).phase,'error');
  assert.equal(m.count('api:dial'),0);
  m.assertClosed();
});

test('共有喪失通知は予約IDを照合し、通話中の障害ならAIと電話を終了', async t => {
  const m = await fixture(t);
  await m.liveNow();
  m.phone.state='connected';
  await m.fastPoll();
  await m.send({type:'bridgeLost',id:'other',reason:'unrelated'});
  assert.equal((await m.status()).phase,'connected');
  m.capture=false;
  await m.send({type:'bridgeLost',id:m.routeId,reason:'共有が切断されました'});
  assert.equal((await m.status()).phase,'error');
  assert.equal(m.phone.state,'ended');
  assert.equal(m.ai,false);
  m.assertClosed();
});

test('停止時の電話終了未確認は失敗、AIと共有は独立して停止', async t => {
  const m = await fixture(t);
  await m.liveNow();
  m.cancelFails=true;
  assert.equal((await m.stop()).ok,false);
  const s=await m.status();
  assert.equal(s.phase,'error');
  assert.match(s.note,/電話側/);
  assert.equal(m.ai,false);
  m.assertClosed();
});

test('AIの終話ボタンが消えた場合も成功とせず電話を停止', async t => {
  const m = await fixture(t);
  await m.liveNow();
  m.missingControls=true;
  assert.equal((await m.stop()).ok,false);
  const s=await m.status();
  assert.equal(s.phase,'error');
  assert.match(s.note,/AI側/);
  assert.equal(m.phone.state,'ended');
  m.assertClosed();
});

test('Muse手動モードの中継は明示した手動だけ。模擬試験や予約の指定が混ざったら共有前に拒否',async t=>{
  const m=await fixture(t);
  location.href='https://muse.ai/';
  const manual={mode:'muse',url:location.href,manualRelay:true,recipient:'',token:''};
  for(const extra of [
    {manualRelay:undefined},{manualRelay:false},{manualRelay:'true'},
    {mode:'muse-sim'},{mode:'museMock'},{simulation:true},{simulation:false},{mock:true},{mock:'0'},
    {probePurpose:true},{rehearsal:true},{immediate:false},{retry:true},
    {purpose:'wake up'},{purposeConsent:true},{purposeRef:'11223344556677889900'},{aiFirst:true},
    {purpose:'wake up',purposeRef:'11223344556677889900',purposeConsent:true,aiFirst:true,locale:'en'},
    {recipient},{token},{url:'https://muse.ai.example.org/'}
  ]){
    assert.equal((await m.liveNow({...manual,...extra})).ok,false,Object.keys(extra).join(','));
  }
  assert.equal((await m.status()).phase,'idle');
  assert.deepEqual(m.events,[]);
  assert.ok(!m.capture&&!m.context&&!m.gate&&!m.ai);
  assert.equal(m.alarms.size,0);
});

test('手動中継は補助ツールもAIの操作も不要、時間上限で共有を終了', async t => {
  const m = await fixture(t);
  for (const mode of ['chatgpt','muse','other']) {
    if(mode==='muse') location.href='https://muse.ai/';
    assert.ok((await m.liveNow({url:location.href,mode,token:'',recipient:'',limit:60,
      ...(mode==='muse'?{manualRelay:true}:{})})).ok);
    assert.equal((await m.status()).phase,'manual');
    assert.equal(m.gate,true);
    m.now+=60000;
    assert.equal((await m.alarm('asa-watch')).phase,'done');
    m.assertClosed();
  }
  assert.equal(m.events.filter(e=>/^(api|ai):/.test(e)).length,0);
});


const withPurpose = {rehearsal:false, purpose:'朝の挨拶\nsend test #21', locale:'ja', purposeConsent:true, purposeRef:'11223344556677889900'};
test('Dots目的の送信は本人の明示許可がある本番だけ。予行・手動・不正入力は一切送らない',async t=>{
  const m=await fixture(t);
  for(const arg of [{purposeConsent:false},{purposeConsent:'true'},{locale:'xx'},{rehearsal:true},
    {mode:'chatgpt',immediate:true},{purpose:'x'.repeat(301)},{purpose:'test\u0000here'},{purpose:42}]){
    assert.equal((await m.arm({...withPurpose,...arg})).ok,false);
  }
  assert.deepEqual(m.events,[]);
  assert((await m.arm({purpose:' ',purposeConsent:false,immediate:true})).ok);
  assert.equal(m.count('purpose:inspect'),0);
  assert.equal(m.count('purpose:send'),0);
  assert.equal(m.count('api:dial'),0);
  m.assertClosed();
});
test('予約時は入力せず、変更後の時刻に宛先照合→チャット1回→本人の投稿表示確認→AI→電話',async t=>{
  const m=await fixture(t);
  assert((await m.arm(withPurpose)).ok);
  assert.equal(m.count('purpose:stage'),0);
  assert.equal(m.envelope,purposeMessage(withPurpose.purpose,'ja',withPurpose.purposeRef));
  let s=await m.status();
  assert(s.hasPurpose&&!s.purposeSent);
  assert(!JSON.stringify([m.saved,m.bodies,s]).includes('send test'));
  assert(!(await m.send({type:'edit',purpose:'other',when:m.now+90000,...defaults})).ok);
  assert((await m.send({type:'edit',when:m.now+90000,...defaults})).ok);
  m.now+=60000;
  assert.equal((await m.alarm()).phase,'armed');
  assert.equal(m.count('purpose:send'),0);
  m.now+=30000;
  await Promise.all([m.alarm(),m.alarm('asa-watch'),m.pulse()]);
  assert.equal(m.stagedText,purposeMessage(withPurpose.purpose,'ja',withPurpose.purposeRef));
  assert(!JSON.stringify([s,m.bodies,m.saved]).includes(withPurpose.purposeRef));
  assert(!m.envelope);
  assert.equal(m.count('purpose:send'),1);
  assert.equal(m.count('api:dial'),1);
  const order=['api:ready','audio:takePurpose','purpose:stage','purpose:send','purpose:verify','purpose:release','ai:start','api:dial'];
  for(let i=1;i<order.length;i++)assert(m.events.indexOf(order[i-1])<m.events.indexOf(order[i]));
  assert((await m.status()).purposeSent);
  await m.stop();
  s=await m.status();
  assert(!JSON.stringify([s,m.bodies,m.saved]).includes('send test'));
  m.assertClosed();
});
test('目的付き予約を実行前に取消すると文面を破棄、旧時刻に再実行なし',async t=>{
  const m=await fixture(t);
  await m.arm(withPurpose);
  await m.stop();m.now+=60000;
  assert.equal((await m.alarm()).phase,'done');
  assert.equal(m.count('purpose:stage'),0);
  assert.equal(m.count('api:dial'),0);
  m.assertClosed();
});
test('目的付き予約で宛先変更・既存の下書き・別の文書・音声切断なら送信と発信を抑止',async t=>{
  for(const issue of ['recipient','draft','navigation','audio']){
    const m=await fixture(t);
    if(issue==='draft')m.results={inspect:'blocked'};
    if(issue==='navigation')m.moveAt='stage';
    if(issue==='audio')m.onStage=()=>{m.capture=false};
    await m.arm(withPurpose);
    if(issue==='recipient')m.recipient='changed';
    m.now+=60000;
    assert.equal((await m.alarm()).phase,'error',issue);
    assert.equal(m.count('purpose:send'),0);
    assert.equal(m.count('api:dial'),0);
    assert.equal(m.count('ai:start'),0);
    m.assertClosed();
  }
});
test('チャットの操作後に表示未確認なら発信・再送なし。エラーやHTTPに目的本文を残さない',async t=>{
  const m=await fixture(t);
  m.results={verify:'pending'};
  await m.arm({...withPurpose,retry:true});
  m.now+=60000;
  assert.equal((await m.alarm()).phase,'error');
  m.now+=60000;await m.alarm();
  const s=await m.status();
  assert.match(s.note,/目的を確認できません/);
  assert(!JSON.stringify([s,m.saved,m.bodies]).includes('send test'));
  assert(!s.purposeSent);
  assert.equal(m.count('purpose:send'),1);
  assert.equal(m.count('api:dial'),0);
  assert.equal(m.count('ai:start'),0);
  m.assertClosed();
});
test('準備中に停止したらAI・電話を起動しない。入力後の取消と送信直後の取消を区別',async t=>{
  for(const event of ['onStage','onSend']){
    const m=await fixture(t);
    let stopping;
    m[event]=()=>{stopping=m.stop()};
    await m.liveNow(withPurpose);await stopping;
    assert.equal(m.count('purpose:send'),event==='onStage'?0:1);
    assert.equal(m.count('ai:start'),0);assert.equal(m.count('api:dial'),0);
    assert(m.count('purpose:release')>=1);
    m.assertClosed();
  }
});
test('再試行を選んだときも英語の目的は一度だけ送信',async t=>{
  const m=await fixture(t);
  assert((await m.liveNow({...withPurpose,locale:'en',retry:true})).ok);
  assert(m.stagedText.startsWith('For the upcoming'));
  m.phone={state:'retry',reason:'no-answer',attempt:2,when:m.now+60000};
  assert.equal((await m.fastPoll()).phase,'retry');
  m.now=m.phone.when;
  await m.alarm();
  assert.equal(m.count('purpose:send'),1);
  assert.equal(m.count('api:dial'),2);
  await m.stop();m.assertClosed();
});


test('目的を入力した予行はUIを2回読むだけで、チャット入力・送信・AI開始・発信をしない',async t=>{
  const m=await fixture(t);m.live=false;
  assert((await m.arm({probePurpose:true,rehearsal:true,purpose:'',purposeConsent:false})).ok);
  m.now+=60000;const status=await m.alarm();
  assert.equal(status.phase,'done');assert.match(status.note,/送信ボタン/);
  assert.equal(m.count('purpose:inspect'),2);
  for(const name of ['purpose:stage','audio:takePurpose','purpose:send','ai:start','api:dial','audio:true'])assert.equal(m.count(name),0);
  m.assertClosed();
});
test('予行中にチャット欄が変化した場合、成功にせず全体を停止',async t=>{
  const m=await fixture(t);
  await m.arm({probePurpose:true});m.results={inspect:'blocked'};
  m.now+=60000;
  assert.equal((await m.alarm()).phase,'error');
  assert.equal(m.count('purpose:send'),0);
  assert.equal(m.count('api:dial'),0);
  m.assertClosed();
});


test('終話ボタン消失の同じエラーを重ねず、未確認を維持して再試行を阻止',async t=>{
  const m=await fixture(t);
  await m.liveNow({retry:true});
  m.phone.state='connected';await m.fastPoll();
  m.phoneError='電話終了未確認。終話ボタンを特定できません。';
  const status=await m.fastPoll();
  assert.equal(status.phase,'error');
  assert.equal(status.note,m.phoneError);
  m.now+=60000;
  await m.alarm();assert.equal(m.count('api:dial'),1);
  assert(!m.ai);m.assertClosed();
});
test('目的を送信中にワーカーが中断して再開しても、メッセージを再送しない',async t=>{
  const m=await fixture(t);
  await m.arm(withPurpose);
  m.saved.job.phase='starting';m.saved.job.purposeAttempted=true;
  m.now+=60000;
  const status=await m.alarm('asa-watch');
  assert.equal(status.phase,'error');assert.match(status.note,/目的を確認できません/);
  assert.equal(m.count('purpose:send'),0);assert.equal(m.count('api:dial'),0);
  m.assertClosed();
});


test('以前の予約の照合記号なし・不正な登録要求では目的付き発信を予約しない',async t=>{
  const m=await fixture(t);
  for(const purposeRef of [undefined,null,'','X'.repeat(20),123,'a'.repeat(21),['0'.repeat(20)]]){
    assert.equal((await m.arm({...withPurpose,purposeRef})).ok,false);
  }
  assert.deepEqual(m.events,[]);
});
test('予約対象の通話が発信直前に入れ替わると電話をかけず、新しい通話を終わらせない',async t=>{
  const m=await fixture(t);let polls=0;
  m.onVoice=action=>{if(action==='poll'&&++polls===2)m.replaceCall();};
  await m.liveNow();
  const s=await m.status();
  assert.equal(s.phase,'error');assert.match(s.note,/特定できません/);
  assert.equal(m.count('api:dial'),0);assert.equal(m.count('ai:end'),0);assert(m.ai);
  assert.equal(m.phone.state,'ended');m.assertClosed();
});
test('本人の別通話に入れ替わると、監視・取消・上限・無応答経路で新しい通話を切らず電話と共有を止める',async t=>{
  for(const path of ['poll','cancel','limit','retry']){
    const m=await fixture(t);
    await m.liveNow({retry:true});
    if(path!=='retry'){m.phone.state='connected';await m.fastPoll();assert(m.gate);}
    m.replaceCall();
    if(path==='limit')m.phone={state:'ended',reason:'limit'};
    if(path==='retry')m.phone={state:'retry',reason:'no-answer',attempt:2,when:m.now+60000};
    if(path==='cancel')await m.stop();else await m.fastPoll();
    const s=await m.status();
    assert.equal(s.phase,'error',path);assert.match(s.note,/特定できません/);
    m.now+=61000;await m.alarm();
    assert.equal(m.count('api:dial'),1);assert.equal(m.count('ai:end'),0);
    assert(m.ai);assert.equal(m.phone.state,'ended');m.assertClosed();
  }
});
test('通話の監視通知は対象文書・タブ・予約・試行が一致するときだけ即時停止する',async t=>{
  const m=await fixture(t);
  await m.liveNow({retry:true});m.phone.state='connected';await m.fastPoll();
  const id=m.saved.job.id+':1';
  for(const origin of [{tab:{id:11}},{documentId:'other'},{frameId:1},{url:url+'-another'}]){
    assert.equal((await m.ownershipLost(id,origin)).ok,false);
  }
  assert.equal((await m.ownershipLost(m.saved.job.id+':2')).ok,false);
  assert.equal((await m.ownershipLost('different:1')).ok,false);
  assert.equal(m.count('api:cancel'),0);assert(m.gate&&m.ai);
  m.replaceCall();
  assert.equal((await m.ownershipLost(id)).ok,true);
  const s=await m.status();
  assert.equal(s.phase,'error');assert.match(s.note,/別の通話/);
  assert.equal(m.count('ai:end'),0);assert(m.ai);
  assert(m.events.includes('audio:false'));
  assert.equal(m.phone.state,'ended');m.assertClosed();
  assert.equal((await m.ownershipLost(id)).ok,false);
});

const first={...withPurpose,aiFirst:true};
const web={mode:'muse-web',url:'https://muse.ai/'};
const personalWeb={mode:'chatgpt-web',url:'https://chatgpt.com/c/0123abcd-0011-2233-4455-aabbccddeeff'};

// No onVoice override. The worker injects the production voiceSession and the
// selected adapter's rules into this synthetic document. Candidate End controls
// come from the standalone Web fixtures, not from a live account.
async function scheduledWeb(t,service,{alreadyBusy=false,changed=false}={}){
  const m=await fixture(t), muse=service.mode==='muse-web';
  location.href=service.url;
  // Reproduce the observed idle controls, including a visually collapsed
  // Main Chat row and the ChatGPT layout without a legacy ID.
  const editor={tagName:'DIV',textContent:'',closest:()=>null,getClientRects:()=>[{}],
    getAttribute:k=>k==='contenteditable'?'true':null};
  const trailing={},log={getClientRects:()=>[{}],closest:()=>null};
  const header={contains:el=>el===editor||el===trailing,querySelector:()=>null,querySelectorAll:()=>[]};
  const title={textContent:'メインチャット',getAttribute:k=>k==='title'?'メインチャット':null};
  const thread={innerText:'',textContent:'メインチャット ⋯',contains:el=>el===header,
    getAttribute:k=>k==='role'?'button':k==='data-pel-click'?'chat_thread_options_open':null,
    querySelectorAll:s=>s==='span[title]'?[title]:[],
    querySelector:s=>s===':scope > div > p > span[title]'?title:null};
  const pane={contains:el=>el===control};
  const route={contains:el=>el===log,closest:s=>s==='[data-hatch-chat-content="true"]'?pane:null,
    getAttribute:k=>k==='data-hatch-route-key'?(m.otherChat?'other':'main'):null};
  const form='form[data-chatgpt-composer][data-composer-placement="thread"][data-thread-find-composer="true"]';
  const startBox=muse?'[data-testid="hatch-chat-trailing-controls"]':'form,[data-testid="composer"],[data-testid="chat-composer"]';
  const button=(end,other=false)=>{
    const name=muse?(end?'通話を終了':'通話'):(end?'End voice mode':'音声会話を開始');
    const attrs=muse?{'data-pel-click':end?'voice_end_call':'voice_start_call'}:
      end?{'data-testid':'end-voice-mode-button'}:
      {type:'button','data-composer-voice-start':'true','data-composer-primary-action':''};
    attrs['aria-label']=name;
    return {
      textContent:name,isConnected:true,getAttribute:k=>attrs[k]??null,getClientRects:()=>[{}],
      closest:s=>end?null:s===startBox||!muse&&s===form?header:
        !muse&&s==='[data-composer-trailing-controls="true"]'?trailing:null,
      click(){
        m.events.push(other?'ai:other-end':end?'ai:end':'ai:start');
        m.ai=!end;
        control=button(!end);
      }
    };
  };
  let control=button(false);
  // The new call reuses the label and action, but has a different End node.
  m.replaceCall=()=>{control=button(true,true);m.ai=true;};
  document.querySelector=()=>null;
  document.querySelectorAll=s=>{
    if(s==='button')return [control];
    if(muse&&s==='[data-testid="hatch-thread-row"][aria-current="page"]')return [thread];
    if(muse&&s==='#hatch-chat-scroll [data-hatch-chat-column][role="log"]')return [log];
    if(muse&&s==='[data-hatch-route-key]')return [route];
    if(!muse&&s==='main')return [thread];
    if(!muse&&s==='#prompt-textarea')return [];
    if(!muse&&s===form)return [header];
    if(!muse&&s.startsWith('div.ProseMirror['))return [editor];
    throw Error('Unexpected selector '+s);
  };
  const when=m.now+60000;
  const booking=await m.arm({...service,when,rehearsal:false,purpose:''});
  assert.equal(booking.ok,true,booking.error);
  assert.equal(m.saved.job.phase,'armed');
  assert.equal(m.alarms.get('asa-start').when,when);
  assert.ok(m.capture&&!m.gate&&!m.envelope);
  m.now=when-1;
  assert.equal((await m.alarm()).phase,'armed');
  assert.equal(m.count('ai:start')+m.count('api:dial'),0);
  if(alreadyBusy)m.replaceCall();
  if(changed){
    if(muse)m.otherChat=true;
    else location.href=service.url.slice(0,-1)+'0';
  }
  m.now=when;
  const calling=await m.alarm();
  const blocked=alreadyBusy||changed;
  assert.equal(calling.phase,blocked?'error':'calling',calling.note);
  assert.equal(m.count('ai:start'),blocked?0:1);
  assert.equal(m.count('api:dial'),blocked?0:1);
  if(!blocked){
    assert.ok(m.events.indexOf('ai:start')<m.events.indexOf('api:dial'));
    assert.ok(m.ai&&!m.gate&&m.saved.job.owned);
  }
  assert.equal(m.count('audio:true'),0);
  m.assertWebCleanup=()=>{
    m.assertClosed();
    assert.equal(m.phone.state,'ended');
    assert.equal(m.timers.size,0);
    assert.equal(m.count('api:dial'),blocked?0:1);
    assert.equal(m.count('audio:stop'),1);
    assert.equal(m.count('ai:other-end'),0);
    assert.deepEqual(m.events.filter(e=>e.startsWith('purpose:')||e==='audio:takePurpose'),[]);
    assert.equal(editor.textContent,'');
    assert.equal(m.saved.job.purposeSent,false);
  };
  return m;
}
for(const service of [web,personalWeb]){
  test(service.mode+' 0.6.4 待機中に別の会話へ移ったら音声・電話を開始せず共有を解放',async t=>{
    const m=await scheduledWeb(t,service,{changed:true});
    assert.equal(m.count('ai:end'),0);
    if(service===web)assert.match((await m.status()).note,/メインチャット/);
    m.assertWebCleanup();
  });
  test(service.mode+' 0.6.4 待機中に別のAI通話を開始済みなら発信も切断もしない',async t=>{
    const m=await scheduledWeb(t,service,{alreadyBusy:true});
    assert.equal(m.count('ai:end'),0);
    assert.ok(m.ai);
    m.assertWebCleanup();
  });
  test(service.mode+' 0.6.4 目的なしの予約は応答後だけ中継し、相手の終話で同じ通話と共有を終了',async t=>{
    const m=await scheduledWeb(t,service);
    m.phone.state='connected';
    assert.equal((await m.fastPoll()).phase,'connected');
    assert.ok(m.ai&&m.gate);
    assert.equal(m.count('audio:true'),1);
    m.phone={state:'ended',reason:'remote'};
    assert.equal((await m.fastPoll()).phase,'done');
    assert.equal(m.count('ai:end'),1);
    assert.ok(!m.ai);
    m.assertWebCleanup();
  });
  test(service.mode+' 0.6.4 目的なしで無応答なら中継を開かず、AI通話を終了し再発信しない',async t=>{
    const m=await scheduledWeb(t,service);
    m.phone={state:'ended',reason:'no-answer'};
    const out=await m.fastPoll();
    assert.equal(out.phase,'error');
    assert.match(out.note,/応答なし/);
    m.now+=61000;await m.alarm();
    assert.equal(m.count('audio:true'),0);
    assert.equal(m.count('ai:end'),1);
    assert.ok(!m.ai);
    m.assertWebCleanup();
  });
  for(const stage of ['応答直前','終話直前']){
    test(service.mode+' 0.6.4 '+stage+'に別の通話に入れ替わっても切断しない',async t=>{
      const m=await scheduledWeb(t,service);
      m.phone.state='connected';
      const connected=stage==='終話直前';
      if(connected){
        assert.equal((await m.fastPoll()).phase,'connected');
        assert.ok(m.gate);
        m.phone={state:'ended',reason:'limit'};
      }
      m.replaceCall();
      const out=await m.fastPoll();
      assert.equal(out.phase,'error');
      assert.match(out.note,/別の通話/);
      assert.equal(m.count('audio:true'),connected?1:0);
      assert.equal(m.count('ai:end'),0);
      assert.ok(m.ai);
      m.assertWebCleanup();
    });
  }
}

function selectMuse(m){
  location.href=web.url;
  m.onVoice=(action,args,target)=>{
    assert.equal(args[2],web.url);
    assert.deepEqual(args[3].start.ids,['voice_start_call']);
    if(!['probe','inspect'].includes(action))assert.deepEqual(target.documentIds,['test-document']);
    if(action==='probe')return {voiceReady:!m.ai,activeCall:m.ai,endReady:m.ai};
    if(action==='inspect')return m.ai?'unknown':'idle';
    if(action==='start'){
      assert.equal(m.ai,false);m.ai=true;m.events.push('ai:start');return 'started';
    }
    if(action==='end'){
      if(m.ai){m.ai=false;m.events.push('ai:end');return 'ending';}
      return 'idle';
    }
    if(action==='poll')return m.uncertain?'unknown':m.ai?'active':'idle';
    throw Error(action);
  };
}
test('Muse sidebar closes after booking. Explain the main chat check and never dial',async t=>{
  const m=await fixture(t);selectMuse(m);
  assert((await m.arm({...web,rehearsal:false})).ok);
  m.onVoice=action=>action==='probe'?{voiceReady:false,activeCall:false,endReady:false,reason:'main-thread'}:'unknown';
  m.now+=60000;
  const outcome=await m.alarm();
  assert.equal(outcome.phase,'error');
  assert.match(outcome.note,/チャット一覧/);
  assert.equal(m.count('api:dial'),0);assert.equal(m.count('ai:start'),0);m.assertClosed();
});
test('Muse Web probe reads controls only, even with a draft or active call',async t=>{
  const m=await fixture(t);selectMuse(m);
  const request={type:'probe',...web,tabId:7};
  assert.equal((await m.send({...request,url:web.url+'other'})).ok,false);
  assert.deepEqual(await m.send(request),{ok:true,voiceReady:true,activeCall:false,endReady:false,composerReady:true,sendReady:false});
  m.results={probe:'send-ready'};
  const draft=await m.send(request);
  assert(draft.sendReady&&!draft.composerReady);
  m.ai=true;
  assert.deepEqual(await m.send(request),{ok:true,voiceReady:false,activeCall:true,endReady:true,composerReady:false,sendReady:false});
  assert.deepEqual(m.events,['purpose:probe','purpose:probe']);
  assert(m.ai);assert.deepEqual(m.saved,{});m.assertClosed();
});
test('Muse Web scheduled purpose, answer first, native voice then limit hangup',async t=>{
  const m=await fixture(t);selectMuse(m);
  assert((await m.arm({...first,...web})).ok);
  assert(!m.stagedText);
  assert.equal((await m.send({type:'probe',...web,tabId:7})).ok,false);
  m.now+=60000;await Promise.all([m.alarm(),m.pulse()]);
  assert.equal(m.stagedText,purposeMessage(first.purpose,'ja',first.purposeRef,true,web.mode));
  assert.match(m.stagedText,/自動メッセージ/);assert.match(m.stagedText,/私が無言でも/);
  assert.equal(m.count('purpose:send'),1);assert.equal(m.count('purpose:verify'),2);
  assert(m.events.indexOf('purpose:release')<m.events.indexOf('api:dial'));
  assert.equal(m.count('api:dial'),1);assert(!m.ai&&!m.gate);
  assert.equal((await m.fastPoll(500)).phase,'calling');assert(!m.ai&&!m.gate);
  m.phone.state='connected';assert.equal((await m.fastPoll(500)).phase,'connected');
  assert.equal(m.count('ai:start'),1);assert(m.gate&&m.ai);
  assert(m.events.indexOf('ai:start')<m.events.indexOf('audio:true'));
  m.phone={state:'ended',attempt:1,reason:'limit'};
  assert.equal((await m.fastPoll()).phase,'done');
  assert.equal(m.count('ai:end'),1);assert.equal(m.count('api:dial'),1);
  for(const value of [first.purpose,first.purposeRef])assert(!JSON.stringify([m.bodies,m.saved]).includes(value));
  m.assertClosed();
});
test('Muse Web denies mixed modes and missing consent before capture, never dials on uncertain send',async t=>{
  const m=await fixture(t);selectMuse(m);
  for(const arg of [{manualRelay:true},{mock:false},{simulation:true},{purposeConsent:false},{purposeRef:''},{rehearsal:true},{url:web.url+'?x'}])
    assert.equal((await m.arm({...first,...web,...arg})).ok,false);
  assert.deepEqual(m.events,[]);
  m.results={verify:'blocked'};await m.liveNow({...first,...web,retry:true});
  m.now+=60000;assert.equal((await m.alarm()).phase,'error');assert.equal(m.count('purpose:send'),1);
  assert.equal(m.count('api:dial'),0);assert.equal(m.count('ai:start'),0);m.assertClosed();
});
test('Muse Web no answer, replaced call, unverified End and lost ownership stop relay safely',async t=>{
  for(const cause of ['no-answer','replaced','unverified','notice']){
    const m=await fixture(t);selectMuse(m);
    await m.liveNow({...first,...web});
    if(cause==='no-answer'){
      m.phone={state:'ended',attempt:1,reason:cause};await m.fastPoll(500);
      assert.equal(m.count('ai:start'),0);
    }else{
      m.phone.state='connected';
      if(cause==='unverified'){
        const before=m.onVoice;
        m.onVoice=(a,...args)=>['end','poll'].includes(a)?'unknown':before(a,...args);
        await m.fastPoll(500);assert.equal(m.count('audio:true'),0);
      }else{
        assert.equal((await m.fastPoll(500)).phase,'connected');
        if(cause==='notice'){
          assert((await m.ownershipLost(m.saved.job.id+':1',{url:web.url})).ok);
        }else{m.uncertain=true;await m.fastPoll();}
      }
    }
    assert.equal((await m.status()).phase,'error');assert.equal(m.phone.state,'ended');
    assert.equal(m.count('api:dial'),1);assert.equal(m.count('ai:end'),0);m.assertClosed();
  }
});
test('Muse Web rehearsal with a purpose never claims to have seen a Send button',async t=>{
  const m=await fixture(t);selectMuse(m);
  assert((await m.arm({...web,probePurpose:true,immediate:true})).ok);
  const status=await m.status();
  assert.equal(status.phase,'done');assert.match(status.note,/送信ボタンは未確認/);
  assert.equal(m.count('purpose:inspect'),2);
  for(const kind of ['purpose:stage','purpose:send','ai:start','api:dial'])assert.equal(m.count(kind),0);
  m.assertClosed();
});
test('先に話す設定にはDot実発信と確認した目的が必要。予行・手動・不正な型を共有前に拒否',async t=>{
  const m=await fixture(t);
  for(const extra of [{purpose:''},{purpose:'  '},{purpose:undefined},{purposeConsent:false},
    {purposeRef:undefined},{mode:'chatgpt',immediate:true},{rehearsal:true},
    {aiFirst:'true'},{aiFirst:1},{aiFirst:null}]){
    assert.equal((await m.arm({...first,...extra})).ok,false);
  }
  assert.deepEqual(m.events,[]);
  assert((await m.liveNow({...withPurpose,aiFirst:false})).ok);
  assert.equal((await m.status()).aiFirst,false);
  assert(m.events.indexOf('ai:start')<m.events.indexOf('api:dial'));
  assert.match(m.stagedText,/私の声が聞こえたら/);
  await m.stop();m.assertClosed();
});

test('先に話す指定は日時変更でも保持。登録済みの文面・発話順の差し替えは不可',async t=>{
  const m=await fixture(t);
  for(const aiFirst of [true,false]){
    assert((await m.arm({...first,aiFirst})).ok);
    const change={type:'edit',when:m.now+180000,...defaults};
    assert.equal((await m.send({...change,aiFirst:!aiFirst})).ok,false);
    assert.equal((await m.send(change)).ok,true);
    assert.equal((await m.status()).aiFirst,aiFirst);
    assert.equal(m.envelope,purposeMessage(first.purpose,'ja',first.purposeRef,aiFirst));
    assert.equal(m.count('purpose:send'),0);
    await m.stop();
    assert.equal((await m.status()).aiFirst,aiFirst);
    m.assertClosed();
  }
});

for(const locale of ['ja','en'])test(locale+' 無言応答を想定。目的を確認して着信、応答後だけAIを1回起動、再照合後に中継',async t=>{
  const m=await fixture(t);
  assert((await m.arm({...first,locale})).ok);
  assert((await m.status()).aiFirst);
  assert.equal(m.count('purpose:send'),0);
  m.now+=60000;
  await Promise.all([m.alarm(),m.alarm('asa-watch'),m.pulse()]);
  assert.equal(m.stagedText,purposeMessage(first.purpose,locale,first.purposeRef,true));
  assert.match(m.stagedText,locale==='ja'?/あなたから先に/:/speak first/);
  assert.match(m.stagedText,locale==='ja'?/1秒ほど待ち/:/wait one second/);
  assert.equal(m.count('purpose:verify'),2);
  assert(m.events.indexOf('purpose:release')<m.events.indexOf('api:dial'));
  for(let i=0;i<3;i++)assert.equal((await m.fastPoll(500)).phase,'calling');
  assert.equal(m.count('ai:start'),0);
  assert.equal(m.count('audio:true'),0);
  assert(!m.gate&&!m.ai&&!m.saved.job.owned);
  const startChecks=[];
  m.onVoice=action=>{
    if(action==='start'){
      startChecks.push([m.phone.state,m.saved.job.phase,m.saved.job.owned,m.gate]);
      m.now+=129;
    }
  };
  m.phone.state='connected';
  const before=m.count('api:status');
  const s=await m.fastPoll(500);
  assert.equal(s.phase,'connected');
  assert(s.aiFirst&&s.purposeSent&&m.ai&&m.gate);
  assert.equal(timing(traceRows(s.trace,locale),1).opening,129);
  assert.deepEqual(startChecks,[['connected','starting',true,false]]);
  assert(m.count('api:status')>=before+3);
  const begin=m.events.indexOf('ai:start'),open=m.events.indexOf('audio:true');
  assert(begin>m.events.indexOf('api:dial')&&open>begin);
  assert(m.events.slice(begin,open).includes('api:status'));
  assert(!JSON.stringify([s,m.saved,m.bodies]).includes(first.purposeRef));
  assert(!JSON.stringify([s,m.saved,m.bodies]).includes('send test'));
  await Promise.all([m.alarm(),m.alarm('asa-watch'),m.pulse()]);
  for(const action of ['purpose:send','api:dial','ai:start'])assert.equal(m.count(action),1);
  m.phone={state:'ended',attempt:1,reason:locale==='ja'?'limit':'remote'};
  const ended=await m.fastPoll();
  assert.equal(ended.phase,'done');
  assert(ended.aiFirst);
  assert.equal(m.count('ai:end'),1);
  m.assertClosed();
});

test('先に話す予約でも目的の表示確認が不成立なら電話・AI・再送なし',async t=>{
  const m=await fixture(t);
  m.results={verify:'blocked'};
  await m.liveNow({...first,retry:true});
  assert.equal((await m.status()).phase,'error');
  m.now+=60000;await m.alarm();
  assert.equal(m.count('purpose:send'),1);
  for(const action of ['api:dial','ai:start','ai:end','audio:true'])assert.equal(m.count(action),0);
  m.assertClosed();
});

test('先に話す予約の応答なし・応答境界・応答直後の切断はAI未起動、再発信も成功表示もしない',async t=>{
  for(const reason of ['no-answer','early','boundary','remote','limit','fault','lost']){
    const m=await fixture(t);
    await m.liveNow(first);
    m.phone={state:'ended',reason,attempt:1};
    const ended=await m.fastPoll(500);
    assert.equal(ended.phase,'error',reason);
    if(reason==='no-answer')assert.match(ended.note,/応答なし/);
    if(reason==='remote'||reason==='limit')assert.match(ended.note,/中継を始める前/);
    m.now+=60000;await m.alarm();
    assert.equal(m.count('api:dial'),1);
    for(const action of ['ai:start','ai:end','audio:true'])assert.equal(m.count(action),0);
    m.assertClosed();
  }
});

test('先に話す予約の再試行は未応答時に許可した1回に限り、同じ目的を再送しない',async t=>{
  const m=await fixture(t);
  await m.liveNow({...first,retry:true});
  const when=m.now+60000;
  m.phone={state:'retry',reason:'no-answer',attempt:2,when};
  assert.equal((await m.fastPoll(500)).phase,'retry');
  m.now=when-1;await m.alarm();
  assert.equal(m.count('api:dial'),1);
  m.now=when;
  await Promise.all([m.alarm(),m.pulse()]);
  assert.equal(m.count('api:dial'),2);
  assert.equal(m.count('purpose:send'),1);
  assert.equal(m.count('ai:start'),0);
  assert.equal(m.count('audio:true'),0);
  assert.equal(m.phone.attempt,2);
  m.phone.state='connected';
  assert.equal((await m.fastPoll(500)).phase,'connected');
  assert.equal(m.count('ai:start'),1);
  m.phone={state:'retry',reason:'no-answer',attempt:3,when:m.now+60000};
  assert.equal((await m.fastPoll()).phase,'error');
  m.now+=60000;await m.alarm();
  assert.equal(m.count('ai:end'),1);
  assert.equal(m.count('api:dial'),2);
  m.assertClosed();
});

test('応答待ち・応答検出・再試行の途中で別のAI通話が始まったらその通話を触らず解除',async t=>{
  for(const stage of ['ringing','connected','retry','before-start']){
    const m=await fixture(t);
    await m.liveNow({...first,retry:true});
    if(stage==='before-start'){
      let n=0;
      m.phone.state='connected';
      m.onStatus=()=>{if(++n===2)m.replaceCall();};
    }else{
      m.replaceCall();
      m.phone=stage==='retry'?{state:'retry',reason:'no-answer',attempt:2,when:m.now+60000}:{state:stage,attempt:1};
    }
    assert.equal((await m.fastPoll(500)).phase,'error',stage);
    m.now+=60000;await m.alarm();
    for(const action of ['ai:start','ai:end','audio:true'])assert.equal(m.count(action),0);
    assert(m.ai);
    assert.equal(m.phone.state,'ended');
    assert.equal(m.count('api:dial'),1);
    m.assertClosed();
  }
});

test('電話の状態・試行番号に矛盾があれば応答の表示があってもAIを開始しない',async t=>{
  for(const fault of ['dial','missing','changed','unknown','error','before-start','retry']){
    const m=await fixture(t);
    if(fault==='dial')m.onDial=()=>{m.phone.attempt=2;};
    await m.liveNow(first);
    if(fault!=='dial'){
      m.phone.state='connected';
      if(fault==='missing')delete m.phone.attempt;
      if(fault==='changed')m.phone.attempt=2;
      if(fault==='unknown')m.phone.state='unknown';
      if(fault==='error')m.phone.error='unavailable';
      if(fault==='retry')m.phone={state:'retry',attempt:2,reason:'no-answer',when:m.now+60000};
      if(fault==='before-start'){
        let n=0;
        m.onStatus=()=>{if(++n===2)m.phone.state='ended';};
      }
      await m.fastPoll(500);
    }
    assert.equal((await m.status()).phase,'error',fault);
    for(const action of ['ai:start','ai:end','audio:true'])assert.equal(m.count(action),0);
    assert.equal(m.phone.state,'ended');
    m.assertClosed();
  }
});

test('先に話すAIの開始直後に切断・別試行・時間上限・音声停止なら中継せず独立して終了',async t=>{
  for(const issue of ['remote','limit','attempt','ringing','audio','lost','unknown','deadline']){
    const m=await fixture(t);
    await m.liveNow({...first,retry:true});
    m.phone.state='connected';
    m.onVoice=action=>{
      if(action!=='poll')return;
      if(issue==='attempt')m.phone.attempt=2;
      if(issue==='ringing')m.phone.state='ringing';
      if(issue==='audio')m.capture=false;
      if(issue==='deadline')m.now+=8000;
      if(issue==='unknown')m.phone.state='unknown';
      if(['remote','limit','lost'].includes(issue))m.phone={state:'ended',attempt:1,reason:issue};
    };
    assert.equal((await m.fastPoll(500)).phase,'error',issue);
    assert.equal(m.count('ai:start'),1);
    assert.equal(m.count('ai:end'),1);
    assert.equal(m.count('audio:true'),0);
    m.now+=60000;await m.alarm();
    assert.equal(m.count('api:dial'),1);
    assert.equal(m.phone.state,'ended');
    m.assertClosed();
  }
});

test('AI起動を待つ間も電話と中継の状態を確認し、時間切れ・切断・手動停止では開放しない',async t=>{
  for(const issue of ['slow','timeout','disconnect','cancel','audio']){
    const m=await fixture(t);
    await m.liveNow(first);
    m.phone.state='connected';
    let polls=0,stopped;
    m.onVoice=action=>{
      if(action!=='poll')return;
      polls++;
      if(issue==='slow'&&polls>6)return;
      if(issue==='disconnect')m.phone.state='ended';
      if(issue==='audio')m.capture=false;
      if(issue==='cancel'&&!stopped)stopped=m.stop();
      return 'pending';
    };
    const state=await m.fastPoll(500);
    await stopped;
    if(issue==='slow'){
      assert.equal(state.phase,'connected');assert(m.gate);assert(polls>=7);
      await m.stop();
    }else{
      assert.equal(state.phase,'error',issue);
      assert.equal(m.count('audio:true'),0);
      if(issue==='disconnect'||issue==='audio')assert(polls<=5);
      if(issue==='timeout')assert.match(state.note,/応答可能/);
    }
    assert.equal(m.count('ai:start'),1);
    assert.equal(m.count('ai:end'),1);
    m.assertClosed();
  }
});

test('AI開始後の再照合で別通話に変わった場合は中継せず、別通話を切断しない',async t=>{
  const m=await fixture(t);
  await m.liveNow(first);
  m.phone.state='connected';
  m.onStatus=()=>{if(m.ai)m.replaceCall();};
  const s=await m.fastPoll(500);
  assert.equal(s.phase,'error');
  assert.match(s.note,/特定できません/);
  assert.equal(m.count('ai:start'),1);
  assert.equal(m.count('ai:end'),0);
  assert.equal(m.count('audio:true'),0);
  assert(m.ai);
  assert.equal(m.phone.state,'ended');
  m.assertClosed();
});

test('応答待ちの取消・AI開始中の監視再開は電話・共有を解除し、目的・発信・AIを再実行しない',async t=>{
  for(const path of ['cancel','restart','lost']){
    const m=await fixture(t);
    await m.liveNow({...first,retry:true});
    if(path==='cancel')await m.stop();
    else{
      if(path==='restart'){
        m.saved.job.phase='starting';m.saved.job.owned=true;
        m.phone.state='connected';
      }else m.capture=false;
      assert.equal((await m.alarm('asa-watch')).phase,'error');
    }
    m.now+=60000;
    await Promise.all([m.alarm(),m.pulse()]);
    assert.equal(m.count('purpose:send'),1);
    assert.equal(m.count('api:dial'),1);
    for(const action of ['ai:start','ai:end','audio:true'])assert.equal(m.count(action),0);
    assert.equal(m.phone.state,'ended');
    m.assertClosed();
  }
});
