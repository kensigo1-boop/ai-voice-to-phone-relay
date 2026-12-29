import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../extension/request.html',import.meta.url),'utf8');
let serial=0;
async function open(t,{initial=null,grant=null}={}){
  const ui={},sent=[];
  for(const [,id] of html.matchAll(/\bid="([^"]+)"/g)){
    assert(!Object.hasOwn(ui,id));
    ui[id]={value:'',setAttribute(k,v){this[k]=v;},focus(){}};
  }
  const now=new Date(2028,0,13,14,0).getTime();
  const f={ui,sent,now,grant,reply:()=>({ok:true,id:'d'})};
  const replace=(k,value)=>{
    const old=Object.getOwnPropertyDescriptor(globalThis,k);
    Object.defineProperty(globalThis,k,{value,configurable:true});
    t.after(()=>old?Object.defineProperty(globalThis,k,old):delete globalThis[k]);
  };
  t.mock.method(Date,'now',()=>f.now);
  replace('setTimeout',(fn,ms)=>{f.timer=fn;f.timeout=ms;return 1;});
  replace('clearTimeout',()=>{f.timer=null;});
  replace('document',{getElementById:id=>ui[id],documentElement:{},querySelectorAll:()=>[]});
  replace('navigator',{language:'ja-JP'});
  replace('location',{search:'?mode=dot&when=tomorrow',hash:'#test'});
  replace('localStorage',{getItem:()=>null,setItem(k){assert.equal(k,'asacall.uiLanguage');}});
  replace('chrome',{
    runtime:{async sendMessage(m){
      sent.push(m);
      if(m.type==='draftRead')return {ok:true,draft:initial};
      if(m.type==='delegatePreview')return f.grant||{ok:false,error:'expired'};
      if(m.type==='delegateCommit')return f.commit?.(m);
      return f.reply(m);
    }},
    storage:{onChanged:{addListener(fn){f.storage=fn;}}}
  });
  await import('../extension/request.js?page='+ ++serial);
  f.fill=(mode='dot',raw='明日7時に、出勤に間に合うよう起こしてね')=>{
    ui.mode.value=mode;ui.mode.onchange();
    ui.instruction.value=raw;ui.instruction.oninput();
  };
  f.lang=()=>{ui.language.value='en';ui.language.onchange();};
  f.ack=()=>{ui.ack.checked=true;ui.ack.onchange();};
  f.count=type=>sent.filter(m=>m.type===type).length;
  return f;
}

const initial={mode:'chatgpt-web',id:'d',aiFirst:true,zone:Intl.DateTimeFormat().resolvedOptions().timeZone,
  when:new Date(2028,0,14,7).getTime(),purpose:'仕事の前に起こして'};
const grant={ok:true,expires:initial.when+3600000,live:true,ring:45,limit:300,grantId:'g',envelope:'First line\n'+initial.purpose};
const remove=f=>f.storage({pendingDraft:{oldValue:initial}},'local');

test('Draft editor ignores URL input, missing service, invalid input and unapproved operations',async t=>{
  const f=await open(t),{ui,sent}=f;
  assert(ui.save.disabled&&ui.preview.hidden);
  for(const [mode,raw] of [[''],['muse'],['other'],['dot','7時に起こして'],['muse-web','明日7時に']]){
    f.fill(mode,raw);await ui.save.onclick();
    assert(ui.save.disabled&&ui.preview.hidden);
  }
  await ui.commit.onclick();
  assert.deepEqual(sent,[{to:'worker',type:'draftRead'}]);
});
test('Draft preview and saved summary, no permission, deliberate deletion',async t=>{
  const f=await open(t),{ui,sent}=f;f.fill('muse-web');
  assert.equal(ui.preview.hidden,false);assert.equal(ui.service.textContent,'Muse');
  assert.equal(ui.zone.textContent,initial.zone);
  assert.match(ui.when.textContent,/2028/);assert.equal(ui.aiFirst.checked,true);
  assert.equal(ui.purpose.textContent,'出勤に間に合うよう起こしてね');
  await Promise.all([ui.save.onclick(),ui.save.onclick()]);
  assert.deepEqual(sent.slice(1),[{to:'worker',type:'draftCreate',mode:'muse-web',when:initial.when,
    purpose:'出勤に間に合うよう起こしてね',zone:initial.zone,aiFirst:true},
    {to:'worker',type:'delegatePreview',id:'d'}]);
  assert.match(ui.heading.textContent,/下書き保存済み/);assert(!f.timer);
  assert(!ui.instruction.value&&ui.purpose.textContent&&ui.editor.hidden);
  assert(ui.approval.hidden&&ui.commit.disabled);assert.match(ui.availability.textContent,/事前許可/);
  f.lang();assert.match(ui.heading.textContent,/Draft saved/);assert.match(ui.next.textContent,/Apply draft/);
  await ui.discard.onclick();assert.deepEqual(sent.at(-1),{to:'worker',type:'draftDelete',id:'d'});
  assert(ui.save.disabled&&ui.discard.hidden&&!ui.editor.hidden);
});
test('Midnight rechecks when saving. Changes in session storage cannot remove a local draft',async t=>{
  const f=await open(t),{ui,sent}=f;f.lang();
  f.fill('chatgpt-web','tomorrow at 7:30 am wake me up');
  ui.aiFirst.checked=false;ui.aiFirst.onchange();
  const before=ui.when.textContent;
  f.now=new Date(2028,0,14,1).getTime();
  await ui.save.onclick();
  assert.equal(sent.length,1);assert.notEqual(before,ui.when.textContent);assert.match(ui.error.textContent,/changed/);
  await ui.save.onclick();
  assert.equal(sent[1].when,new Date(2028,0,15,7,30).getTime());assert.equal(sent[1].aiFirst,false);
  f.storage({pendingDraft:{oldValue:{id:'d'}}},'session');
  assert(!ui.discard.hidden&&ui.editor.hidden);remove(f);assert(ui.discard.hidden&&!ui.editor.hidden);
});
test('Saving conflicts, stale dates and invalid approvals cannot book',async t=>{
  const f=await open(t),{ui}=f;f.fill();
  for(const error of ['busy','exists','invalid','unavailable']){
    f.reply=()=>({ok:false,error});await ui.save.onclick();
    assert(!ui.error.hidden&&!ui.editor.hidden&&ui.discard.hidden);
  }
  assert.equal(f.count('delegateCommit'),0);
});
test('Reading an old saved draft shows the purpose and leaves the manual path available',async t=>{
  const f=await open(t,{initial:{...initial,when:initial.when-86400000},grant}),{ui}=f;
  assert.equal(ui.purpose.textContent,initial.purpose);
  assert(!ui.discard.hidden&&ui.approval.hidden&&ui.commit.disabled);assert.equal(f.count('delegatePreview'),0);
});
test('Live booking needs explicit acknowledgment and confirmed worker reply after local removal',async t=>{
  const f=await open(t,{initial,grant}),{ui}=f;
  assert.equal(ui.service.textContent,'ChatGPT');assert.equal(ui.envelope.textContent,grant.envelope);
  assert.equal(ui.commit.textContent,'この内容で予約を確定');assert.match(ui.limits.textContent,/再試行なし/);
  assert(!ui.ack.checked&&ui.commit.disabled);await ui.commit.onclick();
  f.ack();f.lang();assert(!ui.ack.checked&&ui.commit.disabled);
  f.ack();await ui.refresh.onclick();assert(!ui.ack.checked&&ui.commit.disabled);
  assert.equal(f.count('delegateCommit'),0);
  f.ack();f.storage({delegation:{oldValue:{id:'x'},newValue:{id:'x'}}},'session');
  assert(!ui.commit.disabled);
  let finish;f.commit=()=>new Promise(resolve=>{finish=resolve;});
  const request=ui.commit.onclick();remove(f);await ui.commit.onclick();
  assert.equal(f.count('delegateCommit'),1);assert.match(ui.heading.textContent,/Checking/);
  assert.deepEqual(f.sent.at(-1),{to:'worker',type:'delegateCommit',grantId:'g',id:'d',ack:true});
  finish({ok:true,live:true,when:initial.when});await request;
  assert.match(ui.heading.textContent,/Call scheduled/);assert(!ui.purpose.textContent&&ui.commit.disabled);
});
test('Practice booking has no message and does not consume the saved draft',async t=>{
  const f=await open(t,{initial,grant:{...grant,live:false,envelope:''}}),{ui}=f;
  assert.equal(ui.commit.textContent,'予行を予約');assert(ui.delivery.hidden&&!ui.envelope.textContent);
  f.ack();f.commit=()=>({ok:true,live:false,when:initial.when});await ui.commit.onclick();
  assert.match(ui.heading.textContent,/予行を予約/);assert.equal(ui.purpose.textContent,initial.purpose);
  assert(!ui.discard.hidden&&ui.commit.disabled);assert.equal(f.count('draftDelete'),0);
});

test('Time-only draft explicitly shows call without a message, disables AI first and requires review',async t=>{
  const f=await open(t,{grant:{...grant,envelope:''}}),{ui}=f;
  f.fill('dot','明日7時');assert(ui.aiFirst.disabled&&ui.firstOption.hidden);
  assert.match(ui.purpose.textContent,/送信なし/);assert.equal(ui.first.textContent,'本人から');
  f.fill('dot','明日7時に起こして');assert(!ui.firstOption.hidden&&!ui.aiFirst.disabled);
  f.fill('dot','明日7時');await ui.save.onclick();
  const request=f.sent.find(m=>m.type==='draftCreate');
  assert.equal(request.purpose,'');assert.equal(request.aiFirst,false);
  assert.match(ui.operation.textContent,/実発信・チャット送信なし/);assert(ui.delivery.hidden);
  await ui.commit.onclick();assert.equal(f.count('delegateCommit'),0);
  f.lang();assert.match(ui.operation.textContent,/Real call · No chat message/);assert(ui.commit.disabled);
  f.ack();f.commit=()=>({ok:true,live:true,when:initial.when});await ui.commit.onclick();
  assert.equal(f.count('delegateCommit'),1);assert.match(ui.heading.textContent,/Call scheduled/);
});
test('Time-only approval rejects a nonempty outgoing message or a changed preview',async t=>{
  const d={...initial,aiFirst:false,purpose:''};
  const f=await open(t,{initial:d,grant:{...grant,envelope:'unexpected\n'}}),{ui}=f;
  assert(ui.approval.hidden&&ui.commit.disabled);
  f.grant={...grant,envelope:''};await ui.refresh.onclick();f.ack();
  ui.purpose.textContent='changed';await ui.commit.onclick();
  assert.equal(f.count('delegateCommit'),0);assert(ui.approval.hidden);
});
test('Changed, expired, malformed and tampered previews cannot confirm a schedule',async t=>{
  const f=await open(t,{initial,grant}),{ui}=f;
  for(const change of [{ring:0},{limit:0},{grantId:null},{expires:f.now},{live:false},{envelope:'bad'}]){
    f.grant={...grant,...change};await ui.refresh.onclick();
    assert(ui.commit.disabled&&ui.approval.hidden);
  }
  f.grant=grant;await ui.refresh.onclick();f.ack();
  f.storage({delegation:{oldValue:{id:'x'},newValue:{id:'y'}}},'session');
  assert(ui.commit.disabled&&!ui.ack.checked);
  await ui.refresh.onclick();f.ack();f.timer();assert(ui.commit.disabled&&!ui.ack.checked);
  await ui.refresh.onclick();f.ack();ui.envelope.textContent='other';await ui.commit.onclick();
  assert(ui.commit.disabled&&!ui.ack.checked);assert.equal(f.count('delegateCommit'),0);
});
test('No replay or success banner when commit response is lost or mismatches',async t=>{
  const f=await open(t,{initial,grant}),{ui}=f;
  let n=0;
  for(const result of [{ok:false,error:'invalid'},{ok:true,when:initial.when,live:false},
    {ok:true,live:true,when:initial.when+1},null]){
    await ui.refresh.onclick();f.ack();
    f.commit=()=>{if(!result){remove(f);throw Error('lost');}return result;};
    await ui.commit.onclick();await ui.commit.onclick();
    assert(ui.commit.disabled&&!ui.error.hidden);assert.match(ui.error.textContent,/予約結果を確認できません/);
    assert.doesNotMatch(ui.heading.textContent,/予約が確定/);assert.equal(f.count('delegateCommit'),++n);
  }
});
