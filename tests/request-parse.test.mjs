import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRequest} from '../extension/request-parse.js';

const at=(day,h,m=0)=>new Date(2026,11,day,h,m).getTime();
const now=at(28,8);
const reject=(input,code)=>assert.throws(()=>parseRequest(input,now),
  err=>err.message===code,'expected '+code+' for '+String(input).slice(0,32));

test('One-time Japanese request keeps original text and resolves local time',()=>{
  for(const [text,when,purpose] of [
    ['明日7時に、出勤に間に合うよう起こしてね',at(29,7),'出勤に間に合うよう起こしてね'],
    ['明日の朝７時半に起こして',at(29,7,30),'起こして'],
    ['明日 07:30 休憩は１５分：小休止☕',at(29,7,30),'休憩は１５分：小休止☕'],
    ['今日午後3時5分に薬を飲んだか確認して',at(28,15,5),'薬を飲んだか確認して'],
    ['明後日午前12時に起こして',at(30,0),'起こして'],
    ['２０２７年１月１日 ０６：０３ にんじんを買おう',at(32,6,3),'にんじんを買おう']
  ])assert.deepEqual(parseRequest(text,now),{when,purpose});
});

test('English and exact requests use explicit day and 12h or 24h time',()=>{
  for(const [prefix,when] of [
    ['Tomorrow at 7:30 am,',at(29,7,30)],['today at 12 pm',at(28,12)],
    ['Tomorrow 12:05AM',at(29,0,5)],['tomorrow 17:00',at(29,17)],['today at 4:12 p.m.',at(28,16,12)],
    ['2027-01-02 21:59',at(33,21,59)]
  ])assert.deepEqual(parseRequest(prefix+' Wake me up',now),{when,purpose:'Wake me up'});
  assert.equal(parseRequest('明後日7時に起こして',at(31,23,59)).when,at(33,7));
});

test('Missing day, incomplete clock, repeating and conflicting times fail closed',()=>{
  for(const text of [null,{},'7時に起こして','明日 起こして','tomorrow at 7 wake',
    'tomorrow 12:0 wake','明日7時3に起こして','2026-12-30 07:00:45 wake'])reject(text,'syntax');
  for(const text of ['毎朝7時に起こして','明日7時に毎週起こして','tomorrow 07:00 daily wake',
    '明日午前7時 PM 起こして','明日7時に、8時に起こして','tomorrow 7 AM or 8 AM wake',
    'tomorrow 07:00 UTC wake','明日夜1時に起こして','明日7時 30分に起こして'])reject(text,'ambiguous');
});

test('Meeting time in the purpose stays distinct from the wake-up time',()=>{
  for(const occasion of ['９時の会議','午前9時半の電車','9:30の仕事']){
    const purpose=occasion+'に間に合うように起こして';
    assert.deepEqual(parseRequest('明日7時に、'+purpose,now),{when:at(29,7),purpose});
  }
  reject('明日7時に、8時に起こして','ambiguous');
});

test('Invalid calendar values, past and 30s–30d bounds',()=>{
  for(const text of ['2026-12-32 12:00 wake','2026-13-01 12:00 wake','明日24時に起こして',
    'tomorrow 9:60 AM wake','tomorrow 13 pm wake','今日7時に起こして','今日8時に起こして',
    '2027-01-27 08:01 wake'])reject(text,'time');
  assert.equal(parseRequest('今日8時1分に起こして',now+30000).when,now+60000);
  assert.throws(()=>parseRequest('今日8時1分に起こして',now+30001),/^Error: time$/);
  assert.equal(parseRequest('2027-01-27 08:00 wake',now).when,at(58,8));
});

test('Purpose limits and unsafe text match the existing approval rules',()=>{
  for(const text of ['明日7時に','明日7時に、 ','明日7時にお\u202eはよう',
    '明日7時に'+'⏰'.repeat(301)])reject(text,'purpose');
  const purpose='🌻'.repeat(300);
  assert.equal(parseRequest('明日7時に'+purpose,now).purpose,purpose);
});

test('A complete day and clock without a suffix means call only, never a partial instruction',()=>{
  for(const text of ['明日7時','明日の朝７時',' tomorrow at 7 am ','2026-12-29 07:00'])
    assert.deepEqual(parseRequest(text,now),{when:at(29,7),purpose:''});
  for(const text of ['明日7時に','明日7時、','tomorrow 07:00,','2026-12-29 07:00，'])reject(text,'purpose');
  for(const text of ['明日7','tomorrow at 7','2026-12-29 07:0'])reject(text,'syntax');
  for(const text of ['明日7時 8時','tomorrow 07:00 UTC','tomorrow 07:00 or 08:00'])reject(text,'ambiguous');
});

test('Local DST gaps and duplicate wall times cannot silently roll over',()=>{
  const saved=process.env.TZ;
  try{
    process.env.TZ='America/New_York';
    const eve=new Date(2027,2,13,9).getTime();
    assert.throws(()=>parseRequest('tomorrow 02:30 wake',eve),/^Error: time$/);
    assert.equal(parseRequest('tomorrow 03:30 wake',eve).when,new Date(2027,2,14,3,30).getTime());
    assert.throws(()=>parseRequest('tomorrow 01:30 wake',new Date(2027,10,6,9).getTime()),/^Error: ambiguous$/);
  }finally{
    if(saved===undefined)delete process.env.TZ;
    else process.env.TZ=saved;
  }
});
