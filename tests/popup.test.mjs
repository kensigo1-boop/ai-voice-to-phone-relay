import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {approvedMessage,purposeMessage} from '../extension/purpose.js';

// No browser or devices. Exercise popup event handlers against the controls
// identified in the shipped HTML. Worker behavior is covered separately.
const html=readFileSync(new URL('../extension/popup.html', import.meta.url),'utf8');
const output={kind:'audiooutput',deviceId:'aux',label:'Voicemeeter AUX Input (VB-Audio Voicemeeter VAIO)'};
const key='b'.repeat(64);
test('Only a complete direct key paste verifies the contact. A blur never spends or authorizes the booking',async t=>{
  const m=await popup(t), el=m.elements;
  m.live=true;
  const paste={target:el.token,isTrusted:true,type:'input',inputType:'insertFromPaste'};
  el.token.value=key.slice(1);
  await el.settings.oninput(paste);
  el.token.value=key;
  await el.settings.oninput({...paste,isTrusted:false});
  await el.settings.oninput({...paste,inputType:'insertText'});
  assert.equal(m.sent('check').length,0);
  el.confirm.checked=el.grantConsent.checked=true;
  await el.settings.oninput(paste);
  await el.settings.onchange({target:el.token,type:'change'});
  assert.match(el.recipient.textContent,/test contact/);
  assert.equal(m.sent('check').length,1);
  assert.equal(el.confirm.checked,false);
  assert.equal(el.grantConsent.checked,false);
  assert.equal(m.sent('arm').length+m.sent('delegateAllow').length,0);
  el.token.value=key.slice(0,-1);
  await el.settings.oninput({...paste,inputType:'deleteContentBackward'});
  assert.doesNotMatch(el.recipient.textContent,/test contact/);
});
test('Dots stays separate from experimental services in both menus and both languages',async t=>{
  const m=await popup(t),el=m.elements;
  for(const page of [html,readFileSync(new URL('../extension/request.html',import.meta.url),'utf8')]){
    const group=id=>page.match(new RegExp('<optgroup id="'+id+'"[^>]*>([\\s\\S]*?)</optgroup>'))[1];
    assert.match(group('automaticGroup'),/value="dot"/);
    assert.doesNotMatch(group('automaticGroup'),/-web/);
    assert.match(group('experimentalGroup'),/muse-web[\s\S]*chatgpt-web/);
  }
  assert.match(el.experimentalGroup.label,/試験機能/);
  m.change('mode','muse-web');
  assert.equal(el.action.value,'dry');
  assert.match(el.capability.textContent,/未検証/);
  m.language('en');
  assert.match(el.experimentalGroup.label,/Experimental/);
  assert.match(el.capability.textContent,/unverified/);
});
let next=0;
async function popup(t, devices=[output], {url='https://chatgpt.com/dots/test',locale='ja'}={}) {
  const elements={}, requests=[];
  const m={elements,live:false,mic:0,scans:0,pages:[],devices,preferences:{},status:{ok:true,phase:'idle'}};
  for(const [,id] of html.matchAll(/\bid="([^"]+)"/g)) {
    assert.ok(!elements[id], 'duplicate control '+id);
    elements[id]={
      id, value:'', checked:false, hidden:false, classList:{toggle(){}}, focus(){}, setAttribute(k,v){this[k]=v;},
      replaceChildren(...options){this.options=options;this.value='';this.selectedOptions=[options[0]];},
      append(option){this.options.push(option);}
    };
  }
  elements.mode.value='dot';
  elements.sink.selectedOptions=[];
  const labels=[...html.matchAll(/\bdata-en="([^"]+)">([^<]*)</g)].map(([,en,ja])=>({dataset:{en},textContent:ja}));
  m.title=labels.find(el=>el.textContent==='AIからの呼び鈴');
  m.simLabel=labels.find(el=>el.textContent==='Muse の模擬試験を開く');
  m.simHint=labels.find(el=>el.textContent.includes('オフラインで試せます'));
  function replace(name, value){
    const old=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,value});
    t.after(()=>old ? Object.defineProperty(globalThis,name,old) : delete globalThis[name]);
  }
  replace('document',{
    getElementById(id){assert.ok(elements[id],'missing control '+id);return elements[id];},
    body:{dataset:{}},documentElement:{lang:'ja'},querySelectorAll:q=>q==='[data-en]'?labels:[]
  });
  replace('localStorage',{
    getItem:k=>m.preferences[k]??null,
    setItem(k,v){m.preferences[k]=v;},
    removeItem(k){delete m.preferences[k];}
  });
  t.after(()=>{for(const [k,v] of Object.entries(m.preferences)){
    if(/^asacall\.nickname\.(dot|muse|chatgpt|other)$/.test(k)){assert(v.length<=48);continue;}
    assert.equal(k,'asacall.uiLanguage');
    assert.ok(['ja','en'].includes(v));
  }});
  replace('Option',class {
    constructor(textContent,value,defaultSelected=false,selected=false){
      Object.assign(this,{textContent,value,selected});
    }
  });
  replace('setInterval',fn=>{m.refresh=fn;});
  replace('navigator',{language:locale,mediaDevices:{
    async enumerateDevices(){
      ++m.scans;
      if(m.deviceError) throw Error('device failure');
      return m.pending || m.devices;
    },
    async getUserMedia(){
      ++m.mic;
      throw Error('Microphone capture is forbidden in the popup');
    }
  }});
  t.after(()=>assert.equal(m.mic,0,'popup must never call getUserMedia'));
  replace('chrome',{
    tabs:{
      query:async options=>options?.url ? [] : [{id:7,title:'fixture',url}],
      async create(options) {
        if(m.pageError) throw Error('tab creation failure');
        m.pages.push(options.url);
        return {id:8,url:options.url};
      }
    },
    runtime:{
      id:'a'.repeat(32),
      getURL:path=>'chrome-extension://'+'a'.repeat(32)+'/'+path,
      async sendMessage(request) {
        assert.equal(request.to,'worker');
        requests.push(request);
        const {type,token,purpose,purposeConsent,purposeRef,...job}=request;
        if(type==='status') return m.status;
        if(type==='draftTake'||type==='draftDelete'){
          if(!m.draft||m.draft.id!==request.id)return {ok:false,error:'invalid'};
          const draft=m.draft;
          if(type==='draftDelete'){m.draft=null;m.status={...m.status,draft:null};}
          return type==='draftTake'?{ok:true,draft}:{ok:true};
        }
        if(type==='probe') return m.probeResult??{ok:true,voiceReady:true,composerReady:true,activeCall:false};
        if(type==='check') return {ok:true,recipient:'test contact',live:m.live};
        if(type==='arm'&&m.armError) return {ok:false,error:m.armError};
        if(type==='arm') m.status={ok:true,...job,hasPurpose:!!purpose,purposeSent:false,phase:['dot','muse-web'].includes(job.mode)?'armed':'manual'};
        else if(type==='edit') m.status={...m.status,...job};
        else if(type==='stop') m.status={ok:true,phase:'done',note:'cancelled'};
        else throw Error('Unexpected message '+type);
        return {ok:true};
      }
    }
  });
  await import('../extension/popup.js?fixture='+ ++next);
  // Allow a non-blocking initial enumeration to finish, if present.
  await new Promise(resolve=>setImmediate(resolve));
  m.click=id=>elements[id].onclick({target:elements[id]});
  m.change=(id,value)=>{
    elements[id].value=value;
    elements.settings.onchange({target:elements[id]});
  };
  m.confirm=()=>{elements.confirm.checked=true;elements.confirm.onchange();};
  m.approve=()=>{elements.purposeConsent.checked=true;m.change('purposeConsent','on');};
  m.first=checked=>{elements.aiFirst.checked=checked;m.change('aiFirst','on');};
  m.language=value=>{elements.language.value=value;elements.language.onchange();};
  m.sent=type=>requests.filter(r=>r.type===type);
  m.select=async()=>{
    await m.click('scan');
    elements.sink.selectedOptions=[elements.sink.options[1]];
    m.change('sink',output.deviceId);
  };
  m.pair=async()=>{m.change('token',key);await m.click('check');};
  return m;
}

function addDraft(m,mode,aiFirst=true){
  const now=Date.now(),when=Math.ceil((now+3600000)/60000)*60000;
  const summary={id:'one',mode,when,zone:Intl.DateTimeFormat().resolvedOptions().timeZone,aiFirst,expires:now+1800000};
  m.status={...m.status,draft:summary};
  m.draft={...summary,purpose:'出勤に間に合うよう起こしてね'};
  return m.draft;
}
for(const mode of ['dot','muse-web'])test('AI draft: '+mode+' imports as unapproved practice and needs fresh review',async t=>{
  const url=mode==='dot'?'https://chatgpt.com/dots/test':'https://muse.ai/';
  const m=await popup(t,[output],{url}),e=m.elements;
  m.live=true;
  await m.click('draftOpen');
  assert.deepEqual(m.pages,[chrome.runtime.getURL('request.html')]);
  m.change('action','live');e.retry.checked=true;e.now.checked=true;m.confirm();
  await m.pair();const d=addDraft(m,mode,mode==='muse-web');await m.refresh();
  assert(!e.draftApply.disabled);await m.click('draftApply');
  assert.equal(m.sent('draftTake').length,1);assert.equal(m.sent('arm').length,0);
  assert.equal(e.purpose.value,d.purpose);assert.equal(e.mode.value,mode);
  assert.equal(e.action.value,'dry');assert(!e.retry.checked&&!e.confirm.checked&&!e.now.checked&&e.later.checked);
  assert.equal(e.token.value,key);assert.equal(new Date(e.when.value).getTime(),d.when);
  assert.equal(m.status.draft.id,d.id);assert(e.draftApply.hidden);
  assert.equal(e.purposePreview.textContent,'');assert(!e.purposeConsent.checked);
  m.change('action','live');assert.equal(e.aiFirst.checked,d.aiFirst);
  assert(!e.purposeConsent.checked&&e.arm.disabled);assert(e.purposePreview.textContent.includes(d.purpose));
  await m.select();await m.pair();m.approve();m.confirm();
  await m.click('arm');const [req]=m.sent('arm');
  assert(req.purposeConsent&&!req.rehearsal&&!req.immediate&&!req.retry);
  assert.equal(req.when,d.when);assert.equal(req.mode,d.mode);
  assert.equal(req.draftId,d.id);
  assert.equal(req.purpose,d.purpose);assert.equal(!!req.aiFirst,d.aiFirst);
  assert(!('draft' in req));assert(!('id' in req));
});
test('AI draft: cannot overwrite purpose or import on a wrong tab, deletion is independent',async t=>{
  const m=await popup(t),e=m.elements;
  addDraft(m,'muse-web');await m.refresh();
  assert(e.draftApply.disabled);await m.click('draftApply');
  assert.equal(m.sent('draftTake').length,0);
  await m.click('draftRemove');assert.equal(m.sent('draftDelete').length,1);
  assert(e.draftBox.hidden);m.change('purpose','mine');
  addDraft(m,'dot');await m.refresh();
  await m.click('draftApply');assert.equal(e.purpose.value,'mine');
  assert.equal(m.sent('draftTake').length,0);assert.equal(m.sent('arm').length,0);
});

test('機器検索は列挙だけを行い、許可の案内は本人の操作で拡張機能の別ページを開く', async t=>{
  const unavailable=['default','communications',''].map(deviceId=>({...output,deviceId}));
  unavailable.push({...output,label:''}, {...output,label:'CABLE Input'}, {...output,kind:'audioinput'});
  const m=await popup(t,unavailable);
  const {sink,probeArea}=m.elements;
  const before=m.scans;
  await m.click('scan');
  assert.ok(m.scans>before);
  assert.deepEqual(m.pages,[]);
  assert.equal(sink.options.length,1);
  assert.equal(sink.options[0].value,'');
  assert.ok(sink.options[0].textContent.trim());
  assert.ok(sink.disabled);
  assert.equal(probeArea.hidden,false);
  await m.click('probe');
  assert.deepEqual(m.pages,[chrome.runtime.getURL('devices.html')]);
  // Declining permission leaves the device list unchanged and a way to retry.
  await m.click('scan');
  assert.equal(sink.options.length,1);
  assert.equal(probeArea.hidden,false);
  assert.equal(m.pages.length,1);
  m.devices.push(output);
  await m.click('scan');
  assert.deepEqual(sink.options.map(o=>o.value),['',output.deviceId]);
  // Auto-select the only AUX device, but never arm from a device scan.
  assert.equal(sink.value,output.deviceId);
  assert.equal(m.sent('arm').length,0);
  assert.equal(sink.disabled,false);
  assert.equal(m.pages.length,1);
  // An enumeration failure must clear the stale output and offer recovery.
  m.deviceError=true;
  await m.click('scan');
  assert.equal(sink.options.length,1);
  assert.equal(sink.options[0].value,'');
  assert.ok(sink.disabled);
  assert.equal(probeArea.hidden,false);
  assert.equal(m.elements.message.hidden,false);
  m.pageError=true;
  await m.click('probe');
  assert.equal(m.elements.message.hidden,false);
  assert.equal(m.pages.length,1);
});

test('AUX出力が一意なら候補を選び、本人の確認までは予約しない', async t=>{
  const m=await popup(t,[output,{...output,deviceId:'default'},{...output,label:'CABLE Input'}]);
  const {sink}=m.elements;
  await m.click('scan');
  assert.deepEqual(sink.options.map(o=>o.value),['',output.deviceId]);
  assert.equal(sink.value,output.deviceId);
  assert.equal(m.pages.length,0);
  await m.pair();
  await m.click('arm');
  assert.equal(m.sent('arm').length,0);
  sink.selectedOptions=[sink.options[1]];
  m.change('sink',output.deviceId);
  m.confirm();
  await m.click('arm');
  assert.equal(m.sent('arm').length,1);
  assert.equal(m.sent('arm')[0].sink,output.deviceId);
});

test('初期値は予行、設定変更で許可を解除。待機中はキーを保存せず変更・取消', async t=>{
  const m=await popup(t);
  const el=m.elements;
  assert.ok(el.arm.disabled);
  await m.select();
  await m.pair();
  assert.match(el.recipient.textContent,/test contact/);
  m.confirm();
  m.change('minutes','10');
  assert.equal(el.confirm.checked,false);
  await m.click('arm');
  assert.equal(m.sent('arm').length,0);
  m.confirm();
  await m.click('arm');
  assert.equal(m.status.rehearsal,true);
  assert.equal(m.status.immediate,false);
  assert.equal(m.status.retry,false);
  assert.equal(m.status.limit,600);
  assert.equal(el.token.value,'');
  assert.ok(el.settings.hidden);
  assert.equal(el.edit.hidden,false);
  await m.click('edit');
  assert.ok(el.pairing.hidden && el.source.hidden);
  m.change('ring','1');
  m.confirm();
  await m.click('arm');
  assert.equal(m.sent('edit').length,0);
  m.change('ring','30');
  m.confirm();
  await m.click('arm');
  assert.equal(m.sent('edit').length,1);
  assert.equal(m.status.ring,30);
  assert.equal(m.sent('edit')[0].token,undefined);
  await m.click('stop');
  assert.equal(m.status.phase,'done');
  assert.equal(el.settings.hidden,false);
});

test('予行専用キーでは発信不可。発信許可・今すぐ・再試行は明示選択', async t=>{
  const m=await popup(t);
  await m.select();
  m.change('action','live');
  await m.pair();
  m.confirm();
  await m.click('arm');
  assert.equal(m.sent('arm').length,0);
  assert.match(m.elements.message.textContent,/予行専用/);
  m.live=true;
  await m.pair();
  m.elements.now.checked=true;
  m.elements.retry.checked=true;
  m.change('retry','on');
  m.confirm();
  await m.click('arm');
  assert.equal(m.sent('arm').length,1);
  assert.equal(m.status.rehearsal,false);
  assert.equal(m.status.immediate,true);
  assert.equal(m.status.retry,true);
});

for(const locale of ['ja','en'])test(locale+' Museの模擬試験は対象タブ・機器なしで開き、宛先や目的を引き継がない',async t=>{
  const m=await popup(t,[],{locale,url:'https://example.test/'});
  const el=m.elements;
  assert.ok(el.museLab.hidden && el.museSim.disabled);
  await m.click('museSim');
  assert.deepEqual(m.pages,[]);
  m.change('action','live');
  m.change('purpose','private');
  m.change('token',key);
  m.first(true);m.approve();m.confirm();
  m.change('mode','muse');
  assert.equal(el.museLab.hidden,false);
  assert.equal(el.museSim.disabled,false);
  assert.ok(el.settings.disabled===false && el.sink.disabled);
  assert.ok(el.audio.hidden&&el.callSettings.hidden&&el.actions.hidden&&el.consent.hidden);
  assert.ok(el.arm.disabled&&el.confirm.disabled);
  assert.ok(!el.confirm.checked&&!el.purposeConsent.checked&&!el.aiFirst.checked);
  assert.equal(el.purpose.value,'');assert.equal(el.token.value,'');
  assert.equal(m.simLabel.textContent,locale==='ja'?'Muse の模擬試験を開く':'Open Muse simulator');
  assert.match(m.simHint.textContent,locale==='ja'?/オフライン.*発信・チャット送信.*マイク.*Windows/:/offline.*No calls or chat.*microphone.*Windows/);
  const before=m.scans;
  await Promise.all([m.click('museSim'),m.click('museSim')]);
  assert.deepEqual(m.pages,[chrome.runtime.getURL('muse-sim.html')]);
  assert.equal(m.scans,before);
  assert.equal(m.mic,0);
  m.confirm();
  await m.click('arm');
  for(const type of ['arm','check','stop','edit'])assert.equal(m.sent(type).length,0);
  m.language(locale==='ja'?'en':'ja');
  assert.match(m.simLabel.textContent,locale==='ja'?/Open Muse/:/模擬試験/);
  m.change('mode','chatgpt');
  assert.ok(el.museLab.hidden && el.museSim.disabled);
  assert.ok(!el.actions.hidden&&!el.callSettings.hidden&&!el.audio.hidden&&!el.consent.hidden);
  await m.click('museSim');
  assert.equal(m.pages.length,1);
});

test('Museの実タブでも模擬試験の開始・失敗は中継許可を解除し、別モードに切り替えない',async t=>{
  const m=await popup(t,[output],{url:'https://muse.ai/'});
  const el=m.elements;
  m.change('mode','muse');
  await m.select();
  assert.ok(!el.actions.hidden&&!el.audio.hidden&&!el.museLab.hidden);
  for(const failure of [true,false]){
    m.pageError=failure;
    m.confirm();assert.equal(el.arm.disabled,false);
    await m.click('museSim');
    assert.equal(el.confirm.checked,false);
    assert.equal(el.arm.disabled,true);
    assert.equal(el.mode.value,'muse');
    assert.equal(el.message.hidden,!failure);
    await m.click('arm');
    assert.equal(m.sent('arm').length,0);
  }
  m.confirm();
  await m.click('arm');
  assert.equal(m.sent('arm').length,1);
  assert.equal(m.sent('arm')[0].manualRelay,true);
  assert.ok(el.museLab.hidden && el.museSim.disabled);
  await m.click('museSim');
  assert.deepEqual(m.pages,[chrome.runtime.getURL('muse-sim.html')]);
  assert.equal(m.sent('stop').length,0);
});

test('手動中継では宛先と解除キーを渡さない。出力の再確認中の停止が優先', async t=>{
  const m=await popup(t,[output],{url:'https://muse.ai/'});
  await m.select();
  await m.pair();
  m.change('purpose','This is not for manual relay');
  m.change('mode','muse');
  assert.ok(m.elements.schedule.hidden);
  assert.ok(m.elements.purposeSection.hidden);
  assert.equal(m.elements.purpose.value,'');
  m.confirm();
  await m.click('arm');
  const request=m.sent('arm')[0];
  assert.equal(request.manualRelay,true);
  assert.equal(request.token,'');
  assert.equal(request.recipient,'');
  assert.equal('aiFirst' in request,false);
  assert.equal(request.purpose,'');
  assert.equal(request.purposeConsent,false);
  assert.equal(request.immediate,true);
  assert.equal(request.retry,false);
  await m.click('stop');
  m.change('mode','other');
  let release;
  m.pending=new Promise(resolve=>{release=resolve;});
  m.confirm();
  const pending=m.click('arm');
  await m.click('stop');
  release([output]);
  await pending;
  assert.equal(m.sent('arm').length,1);
});

test('予行の練習文は拡張機能の外にもワーカーにも渡さない',async t=>{
  const m=await popup(t);
  await m.select();
  await m.pair();
  m.change('purpose','練習用のメモ');
  assert.equal(m.elements.purposePreview.textContent,'');
  assert.equal(m.elements.purposeAgreement.hidden,true);
  m.confirm();
  await m.click('arm');
  const [request]=m.sent('arm');
  assert.equal(request.purpose,'');
  assert.equal(request.purposeConsent,false);
  assert.equal(request.locale,'ja');
  assert.equal(m.elements.purpose.value,'');
  assert.ok(!JSON.stringify(request).includes('練習用のメモ'));
  assert.equal(request.probePurpose,true);
  assert.equal('aiFirst' in request,false);
});

test('ライブの目的は全文を確認して個別に送信許可。本文変更時は両方の許可を解除',async t=>{
  const m=await popup(t);
  m.live=true;
  await m.select();
  m.change('action','live');
  await m.pair();
  const el=m.elements;
  const body='明日の予定\n<b>テスト</b>';
  m.change('purpose','  '+body+'  ');
  assert.ok(!el.purposeAgreement.hidden);
  const ref=el.purposePreview.textContent.match(/\[([0-9a-f]{20})\]/)[1];
  assert.equal(el.purposePreview.textContent,purposeMessage(body,'ja',ref));
  assert.match(el.purposeHint.textContent,/会話履歴/);
  m.confirm();
  assert.ok(el.arm.disabled);
  await m.click('arm');
  assert.equal(m.sent('arm').length,0);
  m.approve();
  m.confirm();
  assert.equal(el.arm.disabled,false);
  m.change('purpose',body+'！');
  assert.equal(el.confirm.checked,false);
  assert.equal(el.purposeConsent.checked,false);
  m.approve();
  m.confirm();
  const preview=el.purposePreview.textContent;
  await m.click('arm');
  const [request]=m.sent('arm');
  assert.equal(request.purpose,body+'！');
  assert.equal('aiFirst' in request,false);
  assert.equal(request.purposeRef,ref);
  assert.equal(request.purposeConsent,true);
  assert.equal(approvedMessage(request),preview);
  assert.equal(el.purposePreview.textContent,'');
  assert.equal(el.purpose.value,'');
  assert.ok(!JSON.stringify(m.status).includes(body));
  assert.match(el.jobPurpose.textContent,/1回/);
  await m.click('edit');
  assert.ok(el.purposeSection.hidden);
  assert.match(el.jobNote.textContent,/取り消/);
  m.confirm();
  await m.click('arm');
  const [edit]=m.sent('edit');
  assert.ok(!('purpose' in edit));
  assert.ok(!('purposeConsent' in edit));
  m.status.purposeSent=true;
  await m.refresh();
  assert.match(el.jobPurpose.textContent,/自分の発言としてチャットに表示/);
  m.language('en');
  assert.equal(m.title.textContent,'AI Voice-to-Phone Relay');
  assert.equal(el.jobPurpose.textContent,'Your purpose appeared in the chat as your message.');
});

test('300コードポイントまで許可し、301文字は切り捨てずに拒否',async t=>{
  const m=await popup(t);
  m.live=true;
  await m.select();
  m.change('action','live');
  await m.pair();
  const el=m.elements;
  const body='🌞'.repeat(300);
  m.change('purpose',body+'星');
  assert.equal(el.purposeCount.textContent,'301 / 300');
  assert.equal(el.purpose['aria-invalid'],'true');
  assert.equal(el.purpose.value,body+'星');
  m.confirm();
  await m.click('arm');
  assert.equal(m.sent('arm').length,0);
  m.change('purpose','  '+body+'  ');
  assert.equal(el.purposeCount.textContent,'300 / 300');
  m.approve();
  m.confirm();
  await m.click('arm');
  assert.equal(m.sent('arm')[0].purpose,body);
});

test('言語切替で送信文を更新し、以前の許可を使い回さない。履歴の表示には目的本文を含めない',async t=>{
  const m=await popup(t);
  m.live=true;
  await m.select();
  m.change('action','live');
  await m.pair();
  const el=m.elements;
  const purpose='Good morning 🌞';
  m.change('purpose',purpose);
  m.approve();
  m.confirm();
  m.language('en');
  assert.equal(m.title.textContent,'AI Voice-to-Phone Relay');
  assert.equal(document.documentElement.lang,'en');
  assert.equal(el.purposeConsent.checked,false);
  assert.equal(el.confirm.checked,false);
  const ref=el.purposePreview.textContent.match(/\[([0-9a-f]{20})\]/)[1];
  assert.equal(el.purposePreview.textContent,purposeMessage(purpose,'en',ref));
  assert.match(el.purposeHint.textContent,/chat history/);
  m.approve();
  m.confirm();
  await m.click('arm');
  const [request]=m.sent('arm');
  assert.equal(request.locale,'en');
  assert.equal(approvedMessage(request),purposeMessage(purpose,'en',ref));
  assert.equal(el.phase.textContent,'Scheduled');
  m.status={ok:true,phase:'error',hasPurpose:true,purposeSent:false,note:'通話の目的を確認できません。チャットを確認してください。自動で再送・発信はしません。'};
  await m.refresh();
  assert.match(el.jobNote.textContent,/Could not verify the call purpose/);
  for (const item of [el.jobNote,el.jobPurpose,el.message,el.purposePreview]) {
    assert.ok(!item.textContent?.includes(purpose));
  }
  m.language('ja');
  assert.equal(m.title.textContent,'AIからの呼び鈴');
  assert.match(el.jobNote.textContent,/自動で再送・発信はしません/);
});

test('予約時の通信エラーで目的を再表示せず、再操作には新しい許可を要求',async t=>{
  const m=await popup(t);
  m.live=true;
  await m.select();
  m.change('action','live');
  await m.pair();
  const purpose='test-private-message';
  m.change('purpose',purpose);
  m.approve();
  m.confirm();
  m.armError='unexpected response '+purpose;
  await m.click('arm');
  assert.equal(m.elements.message.hidden,false);
  assert.ok(!m.elements.message.textContent.includes(purpose));
  assert.equal(m.elements.purposeConsent.checked,false);
  assert.equal(m.elements.confirm.checked,false);
  assert.equal(m.sent('arm').length,1);
});

test('空欄のまま通話だけを許可できる。英語の即時発信はキーと連絡先を必須とする',async t=>{
  const m=await popup(t,[output],{locale:'en-US'});
  assert.equal(m.elements.phase.textContent,'No schedule');
  await m.select();
  m.change('action','live');
  m.elements.now.checked=true;
  m.change('purpose',' \n  ');
  assert.ok(m.elements.purposeAgreement.hidden);
  m.confirm();
  await m.click('arm');
  assert.match(m.elements.message.textContent,/verify the recipient/);
  m.live=true;
  await m.pair();
  m.confirm();
  await m.click('arm');
  const [request]=m.sent('arm');
  assert.equal(request.purpose,'');
  assert.equal(request.purposeConsent,false);
  assert.equal(request.immediate,true);
  assert.equal(request.locale,'en');
});

for(const locale of ['ja','en'])test(locale+' AIからの第一声は目的付き実発信でのみ選択し、設定の変更には再承認が必要',async t=>{
  const m=await popup(t,[output],{locale});
  const el=m.elements;
  m.live=true;
  await m.select();
  m.change('action','live');
  await m.pair();
  assert.equal(el.aiFirst.checked,false);
  assert.equal(el.aiFirst.disabled,true);
  assert.equal(el.aiFirstArea.hidden,true);
  const body='🌅 Good morning';
  m.change('purpose',body);
  assert.equal(el.aiFirstArea.hidden,false);
  assert.equal(el.aiFirst.disabled,false);
  assert.equal(el.aiFirst.checked,false);
  const original=el.purposePreview.textContent;
  m.approve();m.confirm();
  assert.equal(el.arm.disabled,false);
  for (const on of [true,false,true]){
    m.first(on);
    assert.equal(el.purposeConsent.checked,false);
    assert.equal(el.confirm.checked,false);
    assert.equal(el.arm.disabled,true);
    if(on)assert.match(el.purposePreview.textContent,locale==='ja'?/あなたから先に/:/speak first/);
    else assert.equal(el.purposePreview.textContent,original);
    m.confirm();
    await m.click('arm');
    assert.equal(m.sent('arm').length,0);
    m.approve();m.confirm();
    assert.equal(/AIに先に話す|AI to speak first/.test(el.consentText.textContent),on);
  }
  const preview=el.purposePreview.textContent;
  await m.click('arm');
  const [request]=m.sent('arm');
  assert.equal(request.aiFirst,true);
  assert.equal(approvedMessage(request),preview);
  assert.equal(request.purpose,body);
  assert.equal(el.aiFirst.checked,false);
  assert.match(el.jobOpening.textContent,locale==='ja'?/応答後/:/after you answer/);
  await m.click('edit');
  assert.equal(el.aiFirstArea.hidden,true);
  assert.equal(el.aiFirst.disabled,true);
  m.change('ring','30');m.confirm();
  await m.click('arm');
  assert.equal('aiFirst' in m.sent('edit')[0],false);
  assert.equal(m.status.aiFirst,true);
  m.status.phase='calling';m.status.purposeSent=true;
  await m.refresh();
  assert.match(el.jobOpening.textContent,locale==='ja'?/応答を待ち/:/Waiting for an answer/);
  for(const phase of ['connected','done','error']){
    m.status.phase=phase;await m.refresh();
    assert.match(el.jobOpening.textContent,locale==='ja'?/第一声が届いたかは確認できません/:/greeting cannot be verified/);
    assert(!el.jobOpening.textContent.includes(body));
  }
  m.status.aiFirst=false;
  await m.refresh();
  assert.equal(el.jobOpening.textContent,'');
});

test('予行・手動・空欄・不正な目的でAIの第一声を解除し、再選択や承認を省略しない',async t=>{
  const m=await popup(t);
  const el=m.elements;
  for(const [id,value] of [['action','dry'],['purpose','   '],['purpose','a'.repeat(301)],['purpose','a\u202eb'],['mode','muse']]){
    m.change('action','live');m.change('purpose','Good morning');
    assert.equal(el.aiFirst.checked,false);
    m.first(true);m.approve();m.confirm();
    m.change(id,value);
    assert.equal(el.aiFirst.checked,false);
    assert.equal(el.aiFirstArea.hidden,true);
    assert.equal(el.aiFirst.disabled,true);
    assert.equal(el.confirm.checked,false);
    assert.equal(el.purposeConsent.checked,false);
    assert.equal(el.purposePreview.textContent,'');
    if(value==='a\u202eb'){
      assert.equal(el.confirm.disabled,true);
      assert.match(el.purposeHint.textContent,/使用できない文字/);
    }
  }
  assert.equal(m.sent('arm').length,0);
});

test('AIに先に話すよう依頼した後の言語変更や機器再確認中の選択変更で、以前の許可を使わない',async t=>{
  const m=await popup(t);m.live=true;
  const el=m.elements;
  await m.select();m.change('action','live');await m.pair();
  m.change('purpose','Wake me up');
  m.first(true);m.approve();m.confirm();
  m.language('en');
  assert.equal(el.purposeConsent.checked,false);
  assert.equal(el.confirm.checked,false);
  assert.match(el.purposePreview.textContent,/speak first/);
  let release;
  m.pending=new Promise(resolve=>{release=resolve;});
  m.approve();m.confirm();
  const pending=m.click('arm');
  el.aiFirst.checked=false; // No UI event during the asynchronous preflight.
  release([output]);
  await pending;
  assert.equal(m.sent('arm').length,0);
  assert.equal(el.purposeConsent.checked,false);
  assert.equal(el.confirm.checked,false);
});

test('AUXを検出済みでも仮想機器が既定なら注意。再検索で表示を更新し、音声を使わない',async t=>{
  const m=await popup(t,[output,{deviceId:'default',kind:'audioinput',label:'Default - Voicemeeter Out B1'}]);
  assert.equal(m.elements.defaultNotice.hidden,false);
  assert.equal(m.elements.sink.disabled,false);
  m.devices=[output];await m.click('scan');
  assert.equal(m.elements.defaultNotice.hidden,true);
  assert.equal(m.mic,0);
});


test('同じ目的を再予約しても照合記号は毎回変わり、プレビューと送信要求は一致する',async t=>{
  const m=await popup(t);m.live=true;
  const body='毎朝同じお願い';
  for(let i=0;i<2;i++){
    await m.select();m.change('action','live');await m.pair();
    m.change('purpose',body);
    const preview=m.elements.purposePreview.textContent;
    m.approve();m.confirm();
    await m.refresh();assert.equal(m.elements.purposePreview.textContent,preview);
    await m.click('arm');
    const req=m.sent('arm')[i];assert.equal(approvedMessage(req),preview);
    assert.match(req.purposeRef,/^[0-9a-f]{20}$/);
    assert(!JSON.stringify(m.preferences).includes(req.purposeRef));
    await m.click('stop');
  }
  const [a,b]=m.sent('arm');
  assert.notEqual(a.purposeRef,b.purposeRef);
  assert.notEqual(approvedMessage(a),approvedMessage(b));
});
test('通信失敗後のやり直しは別記号で再承認し、前の承認を再利用しない',async t=>{
  const m=await popup(t);m.live=true;
  await m.select();m.change('action','live');await m.pair();
  m.change('purpose','いつもの朝の通話');m.approve();m.confirm();
  m.armError='transport';
  const before=m.elements.purposePreview.textContent;
  await m.click('arm');assert.equal(m.sent('arm').length,1);
  const after=m.elements.purposePreview.textContent;
  assert.notEqual(after,before);assert.match(after,/照合記号/);
  assert(!m.elements.purposeConsent.checked);
  assert(m.elements.arm.disabled);assert.equal(m.elements.confirm.checked,false);
  m.armError='';m.approve();m.confirm();
  await m.click('arm');assert.equal(approvedMessage(m.sent('arm')[1]),after);
});

for(const locale of ['ja','en'])test(locale+' Muse Web 操作欄の確認は送信・機器・補助ツール不要。通話中・不明も表示',async t=>{
  const url='https://muse.ai/';
  const m=await popup(t,[],{locale,url}),el=m.elements;
  const before=m.scans;
  assert(el.museWeb.hidden);
  m.change('mode','muse-web');
  assert(!el.museWeb.hidden&&!el.inspectMuse.disabled);
  assert(el.museLab.hidden&&el.manualLabel.hidden);
  assert(!el.schedule.hidden&&!el.kind.hidden&&!el.pairing.hidden);
  assert.equal(el.action.value,'dry');
  m.change('nickname','Private alias');
  m.change('token',key);m.change('purpose','Private text');
  assert.match(el.purposeHint.textContent,locale==='ja'?/送信ボタン.*未確認/:/Send button remains untested/);
  await Promise.all([m.click('inspectMuse'),m.click('inspectMuse')]);
  assert.deepEqual(m.sent('probe'),[{to:'worker',type:'probe',mode:'muse-web',tabId:7,url}]);
  assert.match(el.museResult.textContent,locale==='ja'?/空の入力欄を確認/:/Empty composer detected/);
  assert.match(el.museResult.textContent,locale==='ja'?/送信ボタン・終話操作・第一声は未確認/:/Send button.*untested/);
  m.probeResult={ok:true,voiceReady:true,composerReady:false,activeCall:false,sendReady:true};
  await m.click('inspectMuse');
  assert.match(el.museResult.textContent,locale==='ja'?/送信ボタンを確認.*送信していません.*下書きを消して/:/Send button detected.*Nothing was sent.*Clear your draft/);
  assert.doesNotMatch(el.museResult.textContent,locale==='ja'?/送信ボタン・終話操作・第一声は未確認/:/Send button.*untested/);
  assert.deepEqual(m.sent('probe')[1],{to:'worker',type:'probe',mode:'muse-web',tabId:7,url});
  m.probeResult={ok:true,voiceReady:false,composerReady:false,activeCall:true,endReady:true};
  await m.click('inspectMuse');
  assert.match(el.museResult.textContent,locale==='ja'?/終了ボタンを検出/:/End call button detected/);
  assert.match(el.museResult.textContent,locale==='ja'?/通話中/:/active/);
  m.probeResult={ok:true,voiceReady:true};
  await m.click('inspectMuse');
  assert.equal(el.museResult.textContent,'');assert(!el.message.hidden);
  assert.equal(m.scans,before);assert.equal(m.mic,0);assert.deepEqual(m.pages,[]);
  for(const type of ['arm','check','stop','edit'])assert.equal(m.sent(type).length,0);
});

test('Muse Web 対象外のタブでは接続確認と発信を拒否',async t=>{
  const m=await popup(t,[],{url:'https://muse.ai.example.test/'}),e=m.elements;
  m.change('mode','muse-web');
  assert(e.inspectMuse.disabled&&e.confirm.disabled);
  await m.click('inspectMuse');m.confirm();await m.click('arm');
  assert.equal(m.sent('probe').length,0);assert.equal(m.sent('arm').length,0);
});

test('Muse Web 予行は目的文をパネル内に留め、変更・取消・再照合を使用できる',async t=>{
  const m=await popup(t,[output],{url:'https://muse.ai/'}),e=m.elements;
  m.change('mode','muse-web');
  await m.select();await m.pair();
  m.change('purpose','do not send');m.confirm();
  await m.click('arm');
  const [req]=m.sent('arm');
  assert.equal(req.mode,'muse-web');assert(req.rehearsal&&req.probePurpose);
  assert.equal(req.purpose,'');assert.equal(req.purposeConsent,false);
  assert.equal('manualRelay' in req,false);assert(!JSON.stringify(req).includes('do not send'));
  assert.equal(e.badge.textContent,'発信なし');assert.equal(e.edit.hidden,false);
  assert(e.museWeb.hidden);
  await m.click('edit');m.change('ring','30');m.confirm();await m.click('arm');
  assert.equal(m.sent('edit')[0].ring,30);
  await m.click('stop');assert.equal(m.sent('stop').length,1);
  assert.equal(e.token.value,'');assert.equal(e.confirm.checked,false);
});

for(const locale of ['ja','en'])test(locale+' Muse Web 第一声と目的への個別同意。呼び名はローカル表示専用',async t=>{
  const m=await popup(t,[output],{locale,url:'https://muse.ai/'}),e=m.elements;
  const alias='My own name 🌿';
  m.change('mode','muse-web');
  await m.select();m.live=true;await m.pair();
  m.change('action','live');m.change('purpose','Wake up');
  m.first(true);m.approve();m.confirm();
  assert.equal(e.arm.disabled,false);
  m.change('nickname',alias);
  assert(!e.purposeConsent.checked&&!e.confirm.checked);
  assert.equal(m.preferences['asacall.nickname.muse'],alias);
  m.approve();m.confirm();
  await m.click('inspectMuse');
  assert(!e.purposeConsent.checked&&!e.confirm.checked);
  assert(!e.purposePreview.textContent.includes(alias));
  const preview=e.purposePreview.textContent;
  assert.match(preview,locale==='ja'?/あなたから先に/:/speak first/);
  m.approve();m.confirm();await m.click('arm');
  const [req]=m.sent('arm');
  assert(req.aiFirst&&req.purposeConsent&&!req.rehearsal);
  assert.equal(req.mode,'muse-web');assert.equal(approvedMessage(req),preview);
  assert.equal('manualRelay' in req,false);assert.equal(e.badge.textContent,locale==='ja'?'実発信':'Real call');
  assert(e.jobRoute.textContent.includes('Muse')&&e.jobRoute.textContent.includes(alias));
  for(const type of ['arm','probe','check','status'])assert(!JSON.stringify(m.sent(type)).includes(alias));
  m.status.phase='done';await m.refresh();assert(!e.jobRoute.textContent.includes(alias));
});

test('呼び名はサービス別。Muse の両モードで共通、空欄で消去、制御文字は拒否',async t=>{
  const m=await popup(t),e=m.elements;
  assert.match(e.nicknameLabel.textContent,/Dots/);
  for(const mode of ['dot','chatgpt','muse-web','other']){
    m.change('mode',mode);assert.equal(e.nickname.value,'');
    m.change('nickname','local-'+mode);
  }
  m.change('mode','muse');assert.equal(e.nickname.value,'local-muse-web');
  m.change('nickname','\u202efake');assert(e.nicknameIssue.textContent);
  m.language('en');assert(e.nicknameCaption.textContent.includes('local-muse-web'));
  m.change('nickname','   ');assert(!('asacall.nickname.muse' in m.preferences));
  m.change('mode','muse-web');assert.equal(e.nickname.value,'');
  for(const mode of ['dot','chatgpt','other']){
    m.change('mode',mode);assert.equal(e.nickname.value,'local-'+mode);
  }
});
