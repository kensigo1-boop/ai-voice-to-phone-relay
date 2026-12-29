import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Script} from 'node:vm';
import {bundle} from './build-muse.mjs';
import {museControl,MuseSimulation,scenarios} from '../extension/muse-sim-engine.js';

const html=bundle();
const code=new Script(html.match(/<script type="module">([\s\S]+?)<\/script>/)[1]);
function screen(){
  const elements={},timers=new Map();
  const elem=()=>({dataset:{},children:[],classList:{toggle(){}},value:'',hidden:false,
    textContent:'',disabled:false,checked:false,replaceChildren(){this.children.length=0;},
    querySelector(){return this.b??=elem();},append(...els){this.children.push(...els);}});
  for(const [,id] of html.matchAll(/\bid="([^"]+)"/g)){
    assert(!elements[id]);elements[id]=elem();
  }
  const document={body:elem(),documentElement:elem(),getElementById:id=>elements[id],
    createElement:()=>elem(),querySelectorAll:()=>[]};
  // Run the exact generated page in a context without networking, device
  // permissions, extension APIs or persistent state.
  let counter=0;
  code.runInNewContext({document,crypto:{getRandomValues:a=>a.fill(1)},window:{matchMedia:()=>({matches:false})},
    setTimeout:fn=>{timers.set(++counter,fn);return counter;},clearTimeout:i=>timers.delete(i)},{timeout:1000});
  const click=(...ids)=>{
    for (const id of ids){
      assert.equal(elements[id].hidden,false,'expected visible '+id);
      elements[id].onclick();
    }
  };
  const tick=()=>{const [i,fn]=[...timers.entries()][0];timers.delete(i);fn();};
  return {e:elements,click,tick,timers,phase:()=>document.body.dataset.phase};
}
test('単体画面で予約→時刻変更→無言応答→第一声→返事→終話、入力を文字列のまま扱う',()=>{
  const {e,click,phase}=screen();
  const s='<strong>sample</strong>';
  e.purpose.value=s;e.purpose.oninput();
  click('schedule','edit','soon','save');
  assert.equal(phase(),'armed');assert(e.message.textContent.endsWith(s));
  click('jump');assert.equal(phase(),'calling');assert.equal(e.voice.dataset.lit,'no');
  click('answer');assert.equal(e.turns.children.length,1);
  click('reply');assert.equal(e.turns.children.length,2);
  click('end');assert.equal(phase(),'done');assert.equal(e.message.textContent,'');
  assert(e.log.children.every(row=>!row.children[1].textContent.includes(s)));
  assert.equal(e.relay.dataset.lit,'no');
});
test('英語画面で本人の第一声を待機し、上限で停止する',()=>{
  const {click,e,phase}=screen();
  click('lang');e.first.checked=false;click('immediate','answer');
  assert.equal(phase(),'connected');assert(e.exchange.hidden);
  click('reply');assert.match(e.turns.children[0].textContent,/You/);
  click('jump');assert.equal(phase(),'done');assert.match(e.headline.textContent,/limit/);
});
test('お手本が最後まで進み、途中の取消・リセットで古い時計も解除する',()=>{
  const {e,click,tick,timers,phase}=screen();
  click('demo');tick();assert.equal(phase(),'calling');tick();assert.equal(phase(),'connected');
  tick();tick();assert.equal(phase(),'done');assert.equal(e.turns.children.length,2);
  for(const id of ['stop','reset']){
    click('demo');tick();click(id);assert.equal(timers.size,0);assert.equal(e.relay.dataset.lit,'no');
  }
});
test('通常と全異常シナリオが日英画面にあり、異常時は模擬中継を解除して成功を表示しない',()=>{
  const choices=[...html.matchAll(/<option value="(\w+)" data-en="[^"]+">/g)].map(x=>x[1]);
  assert.deepEqual(choices.sort(),[...scenarios].sort());
  for(const locale of ['ja','en'])for(const sc of scenarios){
    const {e,click,phase}=screen();
    if(locale==='en')click('lang');
    e.scenario.value=sc;click('immediate');
    if(phase()==='calling')click('answer');
    if(phase()==='connected')click('end');
    assert.equal(phase(),sc==='normal'?'done':'error',sc);
    assert.equal(e.relay.dataset.lit,'no');
    assert.equal(e.error.hidden,true);
    assert(e.headline.textContent);
  }
});
test('模擬発信後に応答しない操作でも目的文の試行は1回だけ',()=>{
  const {e,click,phase}=screen();e.retry.checked=true;
  click('immediate','ignore');assert.equal(phase(),'retry');click('jump','ignore');
  assert.equal(phase(),'error');assert.match(e.totals.textContent,/送信 1 回 ・ 発信 2 回/);
});
test('模擬画面でも時間・目的・発話順の不正値を拒否する',()=>{
  for(const field of ['ring','limit','purpose','when','silent']){
    const {click,e,phase}=screen();
    if(field==='silent'){e.first.checked=false;e.scenario.value='silent';}
    else e[field].value=field==='purpose'?'x'.repeat(301):field==='when'?'':'1.5';
    click('schedule');assert.equal(phase(),'idle',field);assert(!e.error.hidden,field);
  }
});
test('別通話・古い発言・終話未確認の各異常を再試行許可より優先する',()=>{
  for(const scenario of ['replaced','stale','unconfirmed']){
    const sim=new MuseSimulation(1000000);
    sim.arm({when:1000000,recipient:'iphone',purpose:'Hello',locale:'en',aiFirst:true,
      scenario,ring:45,limit:60,retry:true});
    if(scenario==='replaced')sim.answer();
    sim.advance(300000);
    const s=sim.snapshot();
    assert.equal(s.reason,scenario);
    assert.equal(s.dials,scenario==='stale'?0:1);
    assert.equal(s.otherCall,scenario==='replaced');
    assert(!s.events.some(e=>['retry','ai-end','open'].includes(e.code)));
  }
});
test('模擬ボタンの識別は動作・役割・表示状態を照合。矛盾・複数・不明時は開始しない',()=>{
  const b={role:'button',action:'start',enabled:true,visible:true};
  for(const label of ['Start call','通話を開始',''])assert(museControl([{...b,label}],'start'));
  for(const bad of [{action:'end'},{role:'link'},{label:'End call'},{enabled:false},{visible:false}]){
    assert(!museControl([{...b,...bad}],'start'));
  }
  assert(!museControl([b,b],'start'));
  assert(!museControl([],'start'));
});
