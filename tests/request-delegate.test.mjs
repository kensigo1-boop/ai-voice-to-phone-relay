import test from 'node:test';
import assert from 'node:assert/strict';
import {fromRequest} from '../extension/delegation.js';
import {zone,canBook} from '../extension/drafts.js';

// Exercise one-use permission binding without any browser or phone.
function fixture(t){
  const now=new Date(2028,0,1,10).getTime();
  t.mock.method(Date,'now',()=>now);
  const data={},count={book:0,verify:0};
  const area={
    async get(k){return {[k]:structuredClone(data[k])};},
    async set(values){Object.assign(data,structuredClone(values));},
    async remove(k){delete data[k];}
  };
  const old=Object.getOwnPropertyDescriptor(globalThis,'chrome');
  Object.defineProperty(globalThis,'chrome',{configurable:true,value:{
    runtime:{getURL:path=>'chrome-extension://fixture/'+path},
    storage:{local:area,session:area},alarms:{clear:async()=>true}
  }});
  t.after(()=>old?Object.defineProperty(globalThis,'chrome',old):delete globalThis.chrome);
  const send=async msg=>fromRequest({id:'draft',...msg},
    {url:chrome.runtime.getURL('request.html'),frameId:0},
    async(g,hasPurpose)=>{
      count.verify++;
      assert.equal(data.delegation,undefined);
      assert.equal(hasPurpose,!!data.pendingDraft.purpose);
      return g.documentId;
    },
    async job=>{count.book++;count.job=job;});
  function reset(live){
    data.pendingDraft={id:'draft',mode:'dot',zone:zone(),when:now+120000,purpose:'',aiFirst:false};
    data.delegation={id:'grant',zone:zone(),created:now,expires:now+86400000,live,
      documentId:'page',mode:'dot',locale:'ja',ring:45,limit:300};
  }
  const preview=()=>send({type:'delegatePreview'});
  const commit=g=>send({type:'delegateCommit',grantId:g.grantId,ack:true});
  return {data,count,reset,preview,commit};
}

test('Time-only live and practice grants do not stage, inspect or send a purpose and cannot replay',async t=>{
  const f=fixture(t);
  for(const live of [true,false]){
    f.reset(live);
    const preview=await f.preview();assert.equal(preview.envelope,'');
    assert.equal(preview.live,live);assert.equal((await f.commit(preview)).ok,true);
    const job=f.count.job;
    assert.equal(job.rehearsal,!live);assert.equal(job.probePurpose,false);
    assert.equal(job.retry,false);assert.equal(job.immediate,false);
    for(const key of ['purpose','purposeConsent','purposeRef','aiFirst'])assert.ok(!(key in job));
    assert.equal((await f.commit(preview)).ok,false);
  }
  assert.equal(f.count.verify,2);assert.equal(f.count.book,2);
});

test('A missing, malformed or modified purpose cannot turn a message-free booking into a send',async t=>{
  const f=fixture(t);
  f.reset(true);
  for(const extra of [{aiFirst:true},{purpose:undefined},{purpose:' '},{purpose:null},{purpose:'\u202e'}])
    assert.equal(canBook({...f.data.pendingDraft,...extra}),false);
  const preview=await f.preview();
  f.data.pendingDraft.purpose='changed';
  assert.equal((await f.commit(preview)).ok,false);assert.equal(f.count.book,0);
  const fresh=await f.preview();assert.notEqual(fresh.grantId,preview.grantId);
  assert.match(fresh.envelope,/\nchanged$/);
  f.data.pendingDraft.purpose='';
  assert.equal((await f.commit(fresh)).ok,false);
  assert.equal(f.count.book,0);assert.equal(f.count.verify,0);
});
