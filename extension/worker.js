import {PORT,LATE,validTab,validToken,validTime,sameTab,options,virtualLabel,allowsRetry} from './core.js';
import {adapters,voice,webProblem} from './adapters.js';
import {approvedMessage,validPurposeRef,PURPOSE_ERROR} from './purpose.js';
import {draftSummary,handleDraft,readDraft,removeDraft,isPanel,isDraftPage} from './drafts.js';
import {openPanel,formKey,bindingKey,checkPanel} from './panels.js';
import {EXPIRY,authorize,scope,revoke,fromRequest,onSourceLost} from './delegation.js';
import {mark,composerProblem,voiceProblem} from './trace.js';

const START='asa-start', WATCH='asa-watch';
const load=async()=> (await chrome.storage.session.get('job')).job;
const save=job=>chrome.storage.session.set({job});
const active=j=>!!j&&!['done','error','idle'].includes(j.phase);
const off=m=>chrome.runtime.sendMessage({to:'offscreen',...m});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let serial=Promise.resolve(), epoch=0, timer, dueTimer;
const sessionKey=j=>j.id+':'+j.attempt;
const AI_UNCERTAIN='予約したAI通話を特定できません。別の通話を切らないよう終了操作を止めました。対象タブで今回の通話が続いていれば手動で終了してください。';
const ANSWER_LOST='音声中継を始める前に電話が切れたか、応答を確認できなくなりました。';
const FIRST_DENIED='AIから先に話すには、実発信で通話の目的と送信許可が必要です。';
const web=mode=>['muse-web','chatgpt-web'].includes(mode);
const purposeCapable=mode=>adapters[mode]?.automatic&&typeof adapters[mode].purpose==='function';
let revoked='', revokedReason='';
const lost=j=>revoked===sessionKey(j);
function queue(task){
  const p=serial.then(task,task);
  serial=p.catch(()=>{});
  return p;
}
function assert(ok,msg){if(!ok)throw Error(msg);}
function guard(v){assert(epoch===v,'停止・共有解除のため中止しました');}
async function api(token,path,data={}){
  assert(validToken(token),'解除キーが無効です');
  let res;
  try{
    res=await fetch('http://127.0.0.1:'+PORT+'/'+path,{
      method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
      body:JSON.stringify(data),signal:AbortSignal.timeout(12000)
    });
  }catch{throw Error('Windows補助ツールと通信できません。起動・拡張ID・接続許可を確認してください');}
  const r=await res.json();
  assert(res.ok&&r.ok,r.error||'補助ツールの応答が不正です');
  return r;
}
const call=(j,path,extra={})=>api(j.token,path,{id:j.id,attempt:j.attempt,...extra});
async function tab(j){
  const t=await chrome.tabs.get(j.tabId);
  assert(sameTab(t.url,j.url),'対象タブが移動しました');
}
async function route(j,envelope){
  const url=chrome.runtime.getURL('offscreen.html');
  if(!(await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'],documentUrls:[url]})).length)
    await chrome.offscreen.createDocument({url:'offscreen.html',reasons:['USER_MEDIA'],justification:'選択したタブだけを指定の仮想出力へ渡す。録音や保存は行わない。'});
  const streamId=await chrome.tabCapture.getMediaStreamId({targetTabId:j.tabId});
  let timeout;
  try{
    const r=await Promise.race([off({type:'start',id:j.id,streamId,sinkId:j.sink,until:j.until,envelope}),
      new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('共有開始の時間切れ')),10000);})]);
    assert(r?.ok,r?.error||'音声共有を開始できません');
  }finally{clearTimeout(timeout);}
}
// Pin the composer and call controls to one document. Practice may inspect
// without typing. The message is never part of the session job or HTTP.
async function purposeStep(j,action,until,text=''){
  if(!purposeCapable(j.mode))return 'blocked';
  const target={tabId:j.tabId};
  if(j.documentId)target.documentIds=[j.documentId];
  try{
    const args=[action,j.id,j.url,text,until];
    if(j.mode==='chatgpt-web')args.push(j.mode);
    const [r]=await chrome.scripting.executeScript({target,func:adapters[j.mode].purpose,args});
    if(!r?.documentId || r.frameId!==0 || (j.documentId&&r.documentId!==j.documentId))return 'blocked';
    if(action==='inspect'||action==='diagnose')j.documentId=r.documentId;
    return r.result;
  }catch{return 'blocked';}
}
// A second, read-only inspection may explain a failed preflight. It never
// authorizes the booking, even when the page has since become ready.
async function explainWebFailure(j){
  if(!web(j.mode))return '';
  const view=await voice(j,'probe');
  if(view?.voiceReady!==false||view.activeCall!==false)return '';
  if(j.mode==='chatgpt-web'&&view.reason==='voice-missing'&&
     await purposeStep(j,'probe',Date.now()+5000)==='send-ready')return '';
  return webProblem(j.mode,view.reason);
}
async function requireIdle(j,message){
  if(await voice(j,'inspect')==='idle'&&j.documentId)return;
  throw Error(await explainWebFailure(j)||j.voiceProblem||message);
}
async function checkComposer(j){
  const until=Date.now()+5000;
  if(await purposeStep(j,'inspect',until)==='empty'){mark(j,'composer');return;}
  if(j.mode!=='dot')throw Error(await explainWebFailure(j)||'対象の会話で、添付や下書きのない空の入力欄を確認してください。');
  // A second read may refine a failure. It must never turn it into approval.
  const reason=await purposeStep(j,'diagnose',until);
  const code=typeof reason==='string'&&reason!=='empty'?reason:'blocked';
  mark(j,'composer-'+code);
  throw Error(composerProblem(code));
}
// This path accepts no operation, text or selector from the caller. No
// registration, capture, timers, stored job, permission prompt or UI change.
async function probe(m,s){
  const error='AI の操作欄を確認できませんでした。';
  assert((!s.url||isPanel(s))&&(m.mode==='dot'||web(m.mode))&&validTab(m.url,m.mode)&&Number.isInteger(m.tabId)&&m.tabId>=0,error);
  assert(!active(await load()),'先に現在の予約を停止してください');
  const j={id:crypto.randomUUID(),attempt:1,mode:m.mode,url:m.url,tabId:m.tabId};
  await tab(j);
  if(m.mode==='dot'){
    const voiceReady=await voice(j,'inspect')==='idle'&&!!j.documentId;
    const reason=voiceReady?await purposeStep(j,'diagnose',Date.now()+5000):null;
    await tab(j);
    return {ok:true,voiceReady,activeCall:j.voiceProblem===voiceProblem('busy'),endReady:false,
      composerReady:reason==='empty',sendReady:false,problem:voiceReady?
        (reason==='empty'?'':composerProblem(reason)):j.voiceProblem||error};
  }
  const view=await voice(j,'probe');
  assert(j.documentId&&view&&typeof view.voiceReady==='boolean'&&typeof view.activeCall==='boolean'&&typeof view.endReady==='boolean',error);
  const composer=(view.voiceReady||m.mode==='chatgpt-web')&&!view.activeCall?await purposeStep(j,'probe',Date.now()+5000):'blocked';
  await tab(j);
  const problem=composer==='send-ready'&&view.reason==='voice-missing'?'':webProblem(m.mode,view.reason);
  return {ok:true,voiceReady:view.voiceReady,activeCall:view.activeCall,endReady:view.endReady,
    composerReady:composer==='empty',sendReady:composer==='send-ready',...(problem?{problem}:{})};
}
async function preparePurpose(j,v){
  if(!j.hasPurpose)return;
  assert(purposeCapable(j.mode)&&!j.rehearsal&&j.documentId,PURPOSE_ERROR);
  if(j.attempt!==1){assert(j.purposeSent===true,PURPOSE_ERROR);return;}
  assert(!j.purposeAttempted&&!j.purposeSent,PURPOSE_ERROR);
  // Save the no-replay boundary first. A worker restarted in "starting" fails closed.
  j.purposeAttempted=true;await save(j);guard(v);
  const until=Math.min(Date.now()+11000,j.when+LATE);
  const check=()=>{guard(v);assert(Date.now()<until,PURPOSE_ERROR);};
  try{
    const r=await off({type:'takePurpose',id:j.id}).catch(()=>null);
    check();assert(r?.ok&&typeof r.envelope==='string'&&r.envelope,PURPOSE_ERROR);
    const staged=await purposeStep(j,'stage',until,r.envelope);
    r.envelope='';check();assert(staged==='staged',PURPOSE_ERROR);
    let clicked=false,echo=false;
    for(let n=0;n<44;n++){
      await wait(250);check();
      if(!clicked){
        assert((await off({type:'status',id:j.id}))?.ok,'音声共有が停止しました');
        assert(await voice(j,'inspect')==='idle',PURPOSE_ERROR);
      }
      check();
      const result=await purposeStep(j,clicked?'verify':'send',until);check();
      if(!clicked&&result==='clicked'){clicked=true;continue;}
      if(clicked&&result==='echo'){
        if(echo){
          j.purposeSent=true;mark(j,'purpose');await save(j);guard(v);return;
        }
        echo=true;continue;
      }
      echo=false;assert(result==='pending',PURPOSE_ERROR);
    }
    throw Error(PURPOSE_ERROR);
  }finally{
    await purposeStep(j,'release',until);
  }
}
async function gate(j,open){
  const r=await off({type:'gate',id:j.id,open,manual:j.phase==='manual'});
  assert(r?.ok,'音声中継を確認できません');
}
async function endAI(j){
  if(!j.owned)return;
  for(let i=0;i<12;i++){
    assert(!lost(j),AI_UNCERTAIN);
    const state=await voice(j,'end');
    if(state==='idle'){j.owned=false;return;}
    if(['unknown','moved'].includes(state))throw Error(AI_UNCERTAIN);
    await wait(350);
  }
  throw Error('AIの終了未確認。対象タブを確認してください');
}
async function releaseAudio(j){
  let stopped=false;
  try{
    const r=await off({type:'stop',id:j.id});
    stopped=r?.ok===true;
    if(stopped&&r.signal===true)mark(j,'signal');
  }catch{}
  try{
    const contexts=await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']});
    if(contexts.length)await chrome.offscreen.closeDocument();
    stopped=true;
  }catch{}
  assert(stopped,'音声共有の停止未確認。Chromeの共有表示を確認してください');
}
async function finish(j,note,phase='done'){
  if(!active(j))return;
  clearTimeout(timer);clearTimeout(dueTimer);dueTimer=undefined;
  // Start all three cleanups independently. An unreachable helper cannot keep audio open.
  const errors=[];
  const safely=async(fn,why,ok,failed)=>{
    try{await fn();if(ok)mark(j,ok);}
    catch(e){if(failed)mark(j,failed);errors.push(why+(e.message||e));}
  };
  const append=message=>{if(message&&!note.includes(message)&&!message.endsWith(note))note+=' ／ '+message;};
  const ownership=()=>{
    if(!lost(j))return;
    phase='error';
    if(revokedReason){
      mark(j,'voice-'+revokedReason);
      j.voiceProblem??=voiceProblem(revokedReason);
    }
    // Suppress only the synthetic epoch interruption, never the primary fault.
    if(note==='停止・共有解除のため中止しました')note=j.voiceProblem||AI_UNCERTAIN;
    append(j.voiceProblem);append(AI_UNCERTAIN);
  };
  ownership();
  append(j.voiceProblem);
  if(phase==='error')mark(j,'issue');
  await Promise.all([
    safely(()=>releaseAudio(j),'',j.sharing&&'sharing-off','sharing-unconfirmed'),
    safely(()=>endAI(j),'AI側を手動確認。',j.owned&&'ai-idle','ai-unconfirmed'),
    safely(async()=>{if(j.registered){
      const r=await call(j,'cancel');assert(r.state==='ended','通話の終了を確認できません');
    }},'電話側を手動確認。',j.registered&&'phone-idle','phone-unconfirmed'),
    safely(()=>Promise.all([chrome.alarms.clear(START),chrome.alarms.clear(WATCH)]),'タイマー解除エラー。')
  ]);
  ownership();
  append(j.voiceProblem);
  if(errors.length){
    phase='error';
    for(const e of new Set(errors))if(!note.includes(AI_UNCERTAIN)||!e.endsWith(AI_UNCERTAIN))append(e);
  }
  if(j.purposeAttempted&&!j.purposeSent&&!note.includes(PURPOSE_ERROR))note+=' ／ '+PURPOSE_ERROR;
  if(phase==='error')mark(j,'issue');
  mark(j,'ended');
  await save({phase,note,when:j.when,mode:j.mode,attempt:j.attempt,rehearsal:j.rehearsal,
    trace:j.trace,immediate:j.immediate,
    hasPurpose:!!j.hasPurpose,purposeSent:!!j.purposeSent,aiFirst:!!j.aiFirst});
}
// Chrome's alarm wakes a suspended worker. While it is awake, run an
// independent short timeout and re-check the actual booking under the same
// queue as the alarm and pulse. Never carry a secret or a stale job into it.
function nearDue({id,when,attempt}){
  const ms=when-Date.now();
  if(dueTimer!==undefined||ms<=0||ms>90000)return;
  const v=epoch;
  const handle=setTimeout(()=>queue(async()=>{
    if(dueTimer!==handle)return;
    dueTimer=undefined;
    const current=await load();
    if(epoch!==v||current?.id!==id||current.when!==when||current.attempt!==attempt||
       !['armed','retry'].includes(current.phase))return;
    if(Date.now()>=when)await monitor(v);
    else nearDue(current);
  }),ms);
  dueTimer=handle;
}
async function setAlarm(j){
  clearTimeout(dueTimer);dueTimer=undefined;
  nearDue(j);
  await chrome.alarms.create(START,{when:j.when});
  await chrome.alarms.create(WATCH,{periodInMinutes:0.5});
}
async function arm(m,v,documentId){
  guard(v);assert(!active(await load()),'先に現在の予約を停止してください');
  assert(validTab(m.url,m.mode)&&adapters[m.mode]&&Number.isInteger(m.tabId),'AIと対象タブを確認してください');
  const auto=adapters[m.mode].automatic, now=Date.now();
  // The Muse simulator is an offline page with no worker protocol. An
  // ambiguous request must never fall through to real tab capture.
  assert(!Object.hasOwn(m,'mock')&&!Object.hasOwn(m,'simulation'),'実行方法を指定してください');
  if(web(m.mode))assert(!Object.hasOwn(m,'manualRelay'),'実行方法を指定してください');
  if(m.mode==='muse'){
    assert(m.manualRelay===true&&!m.token&&!m.recipient&&!m.purpose&&!m.purposeConsent&&
      !m.purposeRef&&!m.probePurpose&&!m.aiFirst,'手動中継のみ利用できます');
  }
  assert(m.aiFirst===undefined||typeof m.aiFirst==='boolean','実行方法を指定してください');
  const envelope=approvedMessage(m);
  assert(!m.aiFirst||(purposeCapable(m.mode)&&m.rehearsal===false&&m.purposeConsent===true&&envelope),FIRST_DENIED);
  // The live path never accepts an unmarked purpose, even from an older popup.
  assert(!envelope||validPurposeRef(m.purposeRef),'通話の目的を送信するには内容の確認と許可が必要です');
  assert(typeof m.rehearsal==='boolean'&&typeof m.immediate==='boolean','実行方法を指定してください');
  assert(m.sink&&!['default','communications'].includes(m.sink)&&virtualLabel(m.label),'Voicemeeter AUX Input を選んでください');
  if(auto){
    assert(validToken(m.token)&&m.recipient,'本人の発信先を照合してください');
    assert(m.immediate||validTime(m.when,now),'30秒後から30日以内を指定してください');
  }else assert(m.immediate&&!m.rehearsal&&!m.retry,'手動中継のみ利用できます');
  const j={id:crypto.randomUUID(),mode:m.mode,tabId:m.tabId,url:m.url,sink:m.sink,...options(m),
    when:m.immediate?now:m.when,token:auto?m.token:'',recipient:auto?m.recipient:'',
    immediate:m.immediate,rehearsal:m.rehearsal,phase:'arming',attempt:1,owned:false,registered:false,
    hasPurpose:!!envelope,purposeSent:false,aiFirst:m.aiFirst===true,probePurpose:auto&&m.rehearsal&&m.probePurpose===true};
  j.until=auto?j.when+3600000:now+j.limit*1000;
  if(documentId)j.documentId=documentId;
  mark(j,'preflight');
  await tab(j);guard(v);await save(j);
  try{
    await chrome.alarms.create(WATCH,{periodInMinutes:0.5});
    if(j.hasPurpose||j.probePurpose){
      await checkComposer(j);
      guard(v);
    }
    await route(j,envelope);j.sharing=true;mark(j,'sharing');guard(v);
    if(!auto){
      j.phase='manual';await gate(j,true);mark(j,'relay');guard(v);await save(j);return;
    }
    await requireIdle(j,'AIの待機画面で、開始ボタンが1つだけ見えるか確認してください');
    guard(v);j.registered=true;await save(j);
    const r=await call(j,'arm',{when:j.when,recipient:j.recipient,rehearsal:j.rehearsal,immediate:j.immediate,...options(j)});
    assert(j.recipient===r.recipient&&(j.rehearsal||r.live===true),'発信先または動作モードが一致しません');
    guard(v);j.phase='armed';mark(j,'armed');await save(j);
    if(!j.immediate)await setAlarm(j);
  }catch(e){await finish(j,e.message,'error');throw e;}
  if(j.immediate)await monitor(v);
}
async function edit(m,v){
  assert(!m.purpose&&!m.purposeConsent&&!m.purposeRef&&m.aiFirst===undefined,'目的を変更する場合は予約を取り消してください');
  const j=await load();
  assert(j?.phase==='armed'&&Date.now()<j.when,'待機中の予約だけ変更できます');
  assert(validTime(m.when),'30秒後から30日以内を指定してください');
  const values={when:m.when,...options(m)};
  try{
    await tab(j);guard(v);
    const result=await call(j,'edit',values);
    assert(result.state==='armed'&&result.when===m.when,'日時の変更を確認できません');
    j.until=m.when+3600000;
    assert((await off({type:'extend',id:j.id,until:j.until}))?.ok,'音声待機の更新に失敗しました');
    guard(v);Object.assign(j,values);await save(j);await setAlarm(j);
  }catch(e){await finish(j,'変更失敗。予約を解除しました。'+e.message,'error');throw e;}
}
async function start(j,v){
  clearTimeout(dueTimer);dueTimer=undefined;
  assert(Date.now()-j.when<LATE,'2分以上遅れたため発信しません');
  await requireIdle(j,'AIが通話中、または待機画面が不明です');
  guard(v);mark(j,'ready-request');
  const r=await call(j,'ready');
  guard(v);assert(r.recipient===j.recipient,'発信先が変わりました');
  mark(j,'ready');
  if(j.rehearsal){
    if(j.probePurpose){
      await checkComposer(j);
      guard(v);
    }
    await finish(j,j.probePurpose&&web(j.mode)?
      '予行完了。待機画面・タブ共有・発信先・空の入力欄を確認しました。送信ボタンは未確認です。入力・送信・発信なし。':
      j.probePurpose?'予行完了。待機画面・タブ共有・発信先・空のチャット欄・送信ボタンを確認しました。入力・送信・発信なし。':
      '予行完了。待機画面・タブ共有・発信先を確認しました。発信なし。');return;
  }
  assert(j.rehearsal===false&&r.live===true,'本番発信の許可がありません');
  j.phase='starting';await save(j);guard(v);
  if(j.hasPurpose){
    await preparePurpose(j,v);guard(v);
    await tab(j);
    assert((await off({type:'status',id:j.id}))?.ok,'音声共有が停止しました');
    assert(await voice(j,'inspect')==='idle',PURPOSE_ERROR);
    guard(v);
  }
  // In the default flow the AI must already be ours before dialing. In the
  // opt-in flow the confirmed purpose is ready, but the AI must still be idle.
  if(!j.aiFirst)await startVoice(j,v);
  assert((await off({type:'status',id:j.id}))?.ok,'音声共有が停止しました');
  await tab(j);guard(v);
  if(j.aiFirst)await requireWaiting(j,v);
  else await requireOurCall(j,v);
  guard(v);
  mark(j,'dial-request');
  const dial=await call(j,'dial');
  assert(dial.state==='ringing'&&dial.attempt===j.attempt&&!dial.error,'発信できませんでした');
  mark(j,'ringing');guard(v);
  j.phase='calling';j.note='';await save(j);guard(v);
  await poll(j,v);
}
async function requireWaiting(j,v){
  guard(v);
  assert(purposeCapable(j.mode)&&j.rehearsal===false&&j.hasPurpose&&j.purposeSent&&j.documentId&&!j.owned,FIRST_DENIED);
  await requireIdle(j,'AIが通話中、または待機画面が不明です');
  guard(v);
}
async function requireAnswer(j,v){
  guard(v);
  const status=await call(j,'status');
  guard(v);
  assert(status.state==='connected'&&status.attempt===j.attempt&&!status.error,ANSWER_LOST);
}
async function startVoice(j,v){
  // Save the no-replay barrier before the click. A restart in this phase
  // cancels the phone and tries to release only our own session.
  j.phase='starting';j.owned=true;await save(j);guard(v);
  if(j.aiFirst){
    assert((await off({type:'status',id:j.id}))?.ok,'音声共有が停止しました');
    await requireAnswer(j,v);
  }
  guard(v);
  mark(j,'start-request');
  const started=await voice(j,'start');
  assert(started==='started',j.voiceProblem||'AIの通話を開始できません');
  mark(j,'start-click');
  // For an AI opening, watch the UI more closely over the first second.
  // Phone and audio rechecks never exceed five pending polls apart.
  const last=j.aiFirst?80:14, deadline=Date.now()+7500;
  for(let n=0;n<=last;n++){
    guard(v);
    if(j.aiFirst&&n>0&&n%5===0){
      assert((await off({type:'status',id:j.id}))?.ok,'音声共有が停止しました');
      await requireAnswer(j,v);
    }
    const state=await voice(j,'poll');guard(v);
    assert(!j.aiFirst||Date.now()<deadline,'AIが応答可能な状態になりませんでした');
    if(state==='active'){mark(j,'owned');return;}
    if(state==='pending'&&n===last&&j.mode==='dot')mark(j,'voice-start-timeout');
    assert(state==='pending'&&n<last,'AIが応答可能な状態になりませんでした');
    await wait(j.aiFirst?(n<20?50:100):500);
  }
}
async function requireOurCall(j,v){
  guard(v);assert(!lost(j),AI_UNCERTAIN);
  const state=await voice(j,'poll');guard(v);
  if(state==='unknown'||state==='moved'){
    revoked=sessionKey(j);revokedReason='';
    throw Error(AI_UNCERTAIN);
  }
  assert(state==='active','AIの通話が切断されました');
}
function nextPoll(ms=2000){
  clearTimeout(timer);
  timer=setTimeout(()=>queue(()=>monitor()),ms);
}
async function poll(j,v){
  const r=await call(j,'status');guard(v);
  if(j.aiFirst&&r.state!=='retry')assert(r.attempt===j.attempt,'通話の状態が不明です');
  if(r.state==='ended'){
    const msg={remote:'Linphoneで通話終了を確認',limit:'会話の上限で終話',early:'応答確認前に通話が終了しました',
      'no-answer':'応答なし。呼び出しを終了しました',boundary:'応答と時間切れが重なったため終話しました',
      fault:'電話の状態を取得できず終話しました',lost:'監視が途絶えたため終話しました',cancelled:'補助ツールで停止しました'};
    const ended=['remote','limit'].includes(r.reason);
    const tooEarly=j.aiFirst&&j.phase!=='connected'&&ended;
    await finish(j,(tooEarly?ANSWER_LOST:msg[r.reason]||'予期しない通話終了')+(r.error?'。'+r.error:''),
      ended&&!tooEarly&&!r.error?'done':'error');
    return;
  }
  if(r.state==='retry'){
    assert(allowsRetry(j,r,Date.now()),'再試行条件が不明です');
    if(j.aiFirst){
      assert(!r.error,'再試行条件が不明です');
      await requireWaiting(j,v);
    }
    await gate(j,false);await endAI(j);guard(v);
    j.phase='retry';j.when=r.when;j.attempt=2;j.note='応答なし。終話を確認し、最後の1回を待機中';
    mark(j,'retry');
    await save(j);await setAlarm(j);return;
  }
  assert(['ringing','connected'].includes(r.state),r.error||'通話の状態が不明です');
  if(r.state==='connected'&&!r.error)mark(j,'answered');
  if(j.aiFirst){
    assert(!r.error,'通話の状態が不明です');
    if(j.phase==='calling'){
      await requireWaiting(j,v);
      if(r.state==='ringing'){nextPoll(500);return;}
      await startVoice(j,v);
      // Disconnects and manual replacement during setup must never open the
      // gate. Confirm both sides after the AI start and before the first relay.
      const [,audio]=await Promise.all([tab(j),off({type:'status',id:j.id})]);
      guard(v);assert(audio?.ok,'音声共有が停止しました');
      await requireAnswer(j,v);
    }else assert(j.phase==='connected'&&j.owned,'準備処理が中断されました');
  }
  await requireOurCall(j,v);
  guard(v);
  if(r.state==='connected'){
    await gate(j,true);guard(v);
    if(j.phase!=='connected'){mark(j,'relay');j.phase='connected';j.note='';await save(j);}
  }else assert(j.phase!=='connected','応答後に通話状態が変わりました');
  nextPoll();
}
async function monitor(v=epoch){
  const j=await load();if(!active(j))return;
  try{
    guard(v);
    if(['arming','starting'].includes(j.phase))throw Error('準備処理が中断されました');
    if(['armed','retry'].includes(j.phase)&&Date.now()>=j.when)mark(j,'due');
    await tab(j);
    if(j.phase==='manual'&&Date.now()>=j.until){await finish(j,'手動中継の上限です。電話とAIの終話も確認してください');return;}
    const audio=await off({type:'status',id:j.id});
    assert(audio?.ok,'音声共有が途切れました');
    if(j.phase==='connected'&&audio.lastSignal&&!j.signalSeen){
      j.signalSeen=true;mark(j,'signal');await save(j);guard(v);
    }
    if(j.phase==='manual')return;
    if(['armed','retry'].includes(j.phase)){
      if(Date.now()>=j.when){mark(j,'due');await start(j,v);}
      else assert((await call(j,'status')).state===j.phase,'補助ツールの予約が解除されました');
      return;
    }
    await poll(j,v);
  }catch(e){await finish(j,e.message,'error');}
}
async function status(){
  const j=await load()||{phase:'idle'};
  const {phase,mode,attempt,when,tabId,note,recipient,ring,limit,retry,rehearsal}=j;
  let signal='';
  if(['connected','manual'].includes(phase)){
    const info=await off({type:'status',id:j.id}).catch(()=>null);
    signal=!info?.ok?'共有を確認できません':info.lastSignal?'タブの音声を検出（'+Math.floor((Date.now()-info.lastSignal)/1000)+'秒前）':'タブの音声を待っています';
  }
  return {ok:true,phase,mode,attempt,when,tabId,note,recipient,ring,limit,retry,rehearsal,signal,
    trace:j.trace,immediate:j.immediate,
    hasPurpose:!!j.hasPurpose,purposeSent:!!j.purposeSent,aiFirst:!!j.aiFirst};
}
function interrupt(){
  epoch++;clearTimeout(timer);clearTimeout(dueTimer);dueTimer=undefined;
  load().then(j=>{
    if(!active(j))return;
    if(j.purposeAttempted&&!j.purposeSent&&j.documentId)purposeStep(j,'release',0).catch(()=>{});
    gate(j,false).catch(()=>{});
    if(j.registered)call(j,'cancel').catch(()=>{});
  }).catch(()=>{});
}
// A tab observer can discover a replacement before the next phone poll.
// Authorize only this document and this attempt. Release its own phone and
// mute audio immediately, even if the normal worker queue is busy.
async function ownershipLost(m,s){
  const j=await load();
  if(!active(j)||!j.owned||!adapters[j.mode]?.automatic||j.rehearsal||m.id!==sessionKey(j)||
     s.tab?.id!==j.tabId||s.frameId!==0||!j.documentId||s.documentId!==j.documentId||
     !sameTab(s.url,j.url)||lost(j))return {ok:false};
  revoked=m.id;revokedReason=['dot','muse-web'].includes(j.mode)&&typeof m.reason==='string'&&m.reason.length<32?m.reason:'';
  epoch++;clearTimeout(timer);
  gate(j,false).catch(()=>{});
  if(j.registered)call(j,'cancel').catch(()=>{});
  return queue(async()=>{
    const current=await load();
    if(active(current)&&sessionKey(current)===m.id)await finish(current,AI_UNCERTAIN,'error');
    return {ok:true};
  });
}
async function verifyGrant(g,v,withPurpose){
  guard(v);
  const target={...g,attempt:1};
  await tab(target);
  const checked=await api(g.token,'check');
  assert(checked.recipient===g.recipient&&(!g.live||checked.live===true),'発信先または動作モードが一致しません');
  await requireIdle(target,'AIが通話中、または待機画面が不明です');
  if(withPurpose)await checkComposer(target);
  guard(v);return target.documentId;
}
async function register(m,v,documentId,draftId){
  if(draftId){
    const d=await readDraft();
    assert(d&&d.id===draftId&&d.mode===m.mode,'下書きを確認してください');
  }
  // Revocation and cleanup are independent of any real-time call logic.
  if((await scope())!=null)await revoke();
  guard(v);await arm(m,v,documentId);
  // A practice run must not consume the live request.
  if(!m.rehearsal&&(!m.immediate||(await load())?.phase!=='error')){
    await chrome.storage.session.remove(formKey(m.tabId)).catch(()=>{});
    if(draftId)await removeDraft(draftId);
  }
}
async function permission(m,s,v){
  if(m.type==='delegateRevoke'&&isPanel(s))return {ok:!!m.id&&await revoke(m.id)};
  if(active(await load()))return {ok:false,error:'busy'};
  const verify=(g,withPurpose=false)=>verifyGrant(g,v,withPurpose);
  if(m.type==='delegateAllow')return authorize(m,s,verify);
  return fromRequest(m,s,verify,(args,doc,id)=>register(args,v,doc,id));
}
chrome.action?.onClicked.addListener(t=>queue(()=>openPanel(t)));
chrome.runtime.onMessage.addListener((m,s,reply)=>{
  if(m?.to!=='worker'||s.id!==chrome.runtime.id)return;
  if(['delegateAllow','delegatePreview','delegateCommit','delegateRevoke'].includes(m.type)){
    const version=epoch;
    queue(()=>permission(m,s,version)).then(reply,e=>reply({ok:false,error:m.type==='delegateAllow'&&isPanel(s)?e.message:'unavailable'}));
    return true;
  }
  if(['draftRead','draftCreate','draftTake','draftDelete'].includes(m.type)){
    queue(async()=>{
      if(m.type==='draftTake'&&!await checkPanel(s,m.tabId,m.url))return {ok:false,error:'invalid'};
      return handleDraft(m,s,active(await load()));
    }).then(reply,()=>reply({ok:false,error:'unavailable'}));
    return true;
  }
  // The separate request tab has no other worker operations, including stop.
  if(isDraftPage(s)){reply({ok:false,error:'invalid'});return true;}
  if(m.type==='ownershipLost'){
    ownershipLost(m,s).then(reply,()=>reply({ok:false}));return true;
  }
  if(m.type==='stop')interrupt();
  const v=epoch;
  queue(async()=>{
    if(m.type==='status'){
      const result=await status();
      if(isPanel(s)&&!active(result)){
        result.draft=await draftSummary().catch(()=>null);
        result.grant=await scope();
      }
      return result;
    }
    if(m.type==='probe')return probe(m,s);
    if(m.type==='check')return api(m.token,'check');
    if(m.type==='arm'){
      if(s.url)assert(await checkPanel(s,m.tabId,m.url),'対象タブが移動しました');
      await register(m,v,null,m.draftId);
    }
    else if(m.type==='edit')await edit(m,v);
    else if(m.type==='stop'||m.type==='bridgeLost'){
      const j=await load();
      if(m.type==='bridgeLost'&&j?.id!==m.id)return {ok:true};
      const limit=j?.phase==='manual'&&Date.now()>=j.until&&m.type==='bridgeLost';
      if(active(j))await finish(j,limit?'手動中継の上限です。電話とAIの終話も確認してください':
        m.type==='stop'?'操作により停止しました':m.reason,m.type==='stop'||limit?'done':'error');
      const r=await status();
      if(r.phase==='error')throw Error(r.note);
    }else if(m.type==='pulse'){
      const j=await load();
      if(!active(j)||j.id!==m.id)return {ok:false};
      if(['armed','retry'].includes(j.phase))nearDue(j);
      if((['armed','retry'].includes(j.phase)&&Date.now()>=j.when)||['calling','connected','starting','arming'].includes(j.phase))await monitor();
    }else throw Error('未対応の操作です');
    return {ok:true};
  }).then(reply,e=>reply({ok:false,error:e.message||String(e)}));return true;
});
chrome.alarms.onAlarm.addListener(a=>{
  if(a.name===EXPIRY)queue(scope);
  else if([START,WATCH].includes(a.name))queue(()=>monitor());
});
function moved(id){
  queue(async()=>{
    await onSourceLost(id);
    const key=bindingKey(id);
    if((await chrome.storage.session.get(key))[key])await chrome.storage.session.remove(key);
  });
  load().then(j=>{
    if(!active(j)||j.tabId!==id)return;
    interrupt();
    queue(async()=>{const current=await load();if(current?.id===j.id)await finish(current,'対象タブが閉じられたか、移動しました','error');});
  });
}
chrome.tabs.onRemoved.addListener(id=>{
  moved(id);
  chrome.storage.session.remove(formKey(id)).catch(()=>{});
});
chrome.tabs.onUpdated.addListener((id,change)=>{if(change.url||change.status==='loading')moved(id);});
