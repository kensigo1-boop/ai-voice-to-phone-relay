import test from 'node:test';
import assert from 'node:assert/strict';
import {MuseSimulation} from '../extension/muse-sim-engine.js';

// Exercise only the offline simulator with synthetic times, recipients and events.
const now = Date.UTC(2026, 11, 27, 23, 58);
const delay = 120_000;
const job = {
  when:now+delay, purpose:'朝のあいさつで起こして', locale:'ja', aiFirst:true,
  ring:45, limit:300, retry:false, recipient:'iphone', scenario:'normal'
};
function book(changes={}) {
  const sim = new MuseSimulation(now);
  sim.arm({...job,...changes});
  assert.equal(sim.snapshot().phase,'armed');
  return sim;
}
const codes = s => s.events.map(e=>e.code);
function closed(s) {
  assert.equal(s.phone,false);
  assert.equal(s.gate,false);
  assert.equal(s.ai,false);
}
function ignored(sim,action) {
  const before=structuredClone(sim.snapshot());
  // A guarded UI operation may be rejected explicitly or ignored.
  try { action(); } catch (error) { assert.ok(error instanceof Error); }
  assert.deepEqual(sim.snapshot(),before);
}

for(const locale of ['ja','en']) for(const aiFirst of [true,false]) {
  test('Muse 模擬 '+locale+'・'+(aiFirst?'無言で応答':'本人から話す')+'・目的確認後の通話順と終了',()=>{
    const sim=book({locale,aiFirst,purpose:locale==='ja'?job.purpose:'Wake me up with a short greeting.'});
    sim.advance(delay-1);
    closed(sim.snapshot());
    assert.equal(sim.snapshot().sent,0);
    assert.equal(sim.snapshot().dials,0);
    sim.advance(1);
    const ringing=sim.snapshot();
    assert.equal(ringing.phase,'calling');
    assert.equal(ringing.phone,true);
    assert.equal(ringing.gate,false);
    assert.equal(ringing.ai,!aiFirst);
    assert.equal(ringing.sent,1);
    assert.equal(ringing.dials,1);
    sim.advance(44_999);
    sim.answer();
    const answered=sim.snapshot();
    assert.equal(answered.phase,'connected');
    assert.ok(answered.phone && answered.ai && answered.gate);
    const order=aiFirst ? ['purpose','dial','answer','ai-start','open']
                        : ['purpose','ai-start','dial','answer','open'];
    assert.deepEqual(codes(answered).filter(c=>order.includes(c)),order);
    ignored(sim,()=>sim.answer());
    sim.hangup();
    const ended=sim.snapshot();
    assert.equal(ended.phase,'done');
    closed(ended);
    for(const code of ['close','ai-end','release'])assert.ok(codes(ended).includes(code),code);
    sim.advance(600_000);
    assert.equal(sim.snapshot().dials,1);
    assert.equal(sim.snapshot().sent,1);
  });
}

test('Muse 模擬・時刻変更前の通知は無効。通話時間の上限は応答から計測',()=>{
  const sim=book();
  sim.edit({when:now+150_000,ring:30,limit:60,retry:false});
  sim.advance(delay);
  assert.equal(sim.snapshot().phase,'armed');
  assert.equal(sim.snapshot().sent,0);
  sim.advance(30_000);
  assert.equal(sim.snapshot().phase,'calling');
  sim.advance(29_999);
  sim.answer();
  sim.advance(59_999);
  assert.equal(sim.snapshot().phase,'connected');
  sim.advance(1);
  const s=sim.snapshot();
  assert.equal(s.phase,'done');
  closed(s);
  assert.equal(s.dials,1);
  assert.equal(s.sent,1);
});

test('Muse 模擬・二重予約を拒否し、取消後は元の時刻にも送信・発信なし',()=>{
  const sim=book();
  ignored(sim,()=>sim.arm({...job,when:now+180_000}));
  sim.stop();
  sim.advance(600_000);
  const s=sim.snapshot();
  closed(s);
  assert.equal(s.dials,0);
  assert.equal(s.sent,0);
});

test('Muse 模擬・無応答の境界で終了し、それ以後に応答操作をしても通話なし',()=>{
  const sim=book();
  sim.advance(delay);
  sim.advance(45_000);
  assert.equal(sim.snapshot().phase,'error');
  ignored(sim,()=>sim.answer());
  sim.advance(120_000);
  const s=sim.snapshot();
  closed(s);
  assert.equal(s.dials,1);
  assert.equal(s.sent,1);
  assert.ok(!codes(s).includes('ai-start')&&!codes(s).includes('open'));
});

test('Muse 模擬・無応答時の再試行は60秒後の1回まで。目的文を再送しない',()=>{
  const sim=book({retry:true});
  sim.advance(delay);
  sim.advance(45_000);
  assert.equal(sim.snapshot().phase,'retry');
  closed(sim.snapshot());
  sim.advance(59_999);
  assert.equal(sim.snapshot().dials,1);
  sim.advance(1);
  assert.equal(sim.snapshot().phase,'calling');
  assert.equal(sim.snapshot().attempt,2);
  sim.advance(45_000);
  sim.advance(600_000);
  const s=sim.snapshot();
  assert.equal(s.phase,'error');
  closed(s);
  assert.equal(s.dials,2);
  assert.equal(s.sent,1);
  assert.ok(!codes(s).includes('ai-start')&&!codes(s).includes('open'));
});

test('Muse 模擬・再試行待ちで停止したら2回目を発信しない',()=>{
  const sim=book({retry:true});
  sim.advance(delay);
  sim.advance(45_000);
  assert.equal(sim.snapshot().phase,'retry');
  sim.stop();
  sim.advance(180_000);
  const s=sim.snapshot();
  closed(s);
  assert.equal(s.dials,1);
  assert.equal(s.sent,1);
});

for(const scenario of ['recipient','purpose','busy','startup']){
  test('Muse 模擬・異常時は中継を開かず再発信しない（'+scenario+'）',()=>{
    const sim=book({scenario,retry:true});
    sim.advance(delay);
    if(sim.snapshot().phase==='calling')sim.answer();
    sim.advance(300_000);
    const s=sim.snapshot();
    assert.equal(s.phase,'error');
    assert.ok(s.reason);
    assert.equal(s.dials,scenario==='startup'?1:0);
    if(scenario==='recipient')assert.equal(s.sent,0);
    assert.ok(s.sent<=1);
    assert.equal(s.gate,false);
    assert.equal(s.phone,false);
    assert.ok(!codes(s).includes('open'));
    if(scenario==='busy')assert.ok(!codes(s).includes('ai-end'));
  });
}
