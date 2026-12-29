import {MuseSimulation} from './muse-sim-engine.js';
import {validPurposeText} from './purpose.js';

const el=id=>document.getElementById(id);
const labels=[...document.querySelectorAll('[data-en]')].map(node=>[node,node.textContent,node.dataset.en]);
const sample=['朝のあいさつで、やさしく起こして','Wake me up with a gentle greeting.'];
let lang='ja',sim,editing=false,timer=null;
const t=(ja,en)=>lang==='ja'?ja:en;
const pad=n=>String(n).padStart(2,'0');
function stamp(ms,day=false){
  const d=new Date(ms);
  return (day?pad(d.getMonth()+1)+'/'+pad(d.getDate())+' ':'')+
    [d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':');
}
function setDate(ms){
  const d=new Date(ms);
  el('when').value=d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes());
}
const events={
  arm:['模擬予約を登録','Simulation scheduled'],edit:['予約を変更','Schedule updated'],
  verified:['模擬 iPhone の宛先を照合','Simulated iPhone verified'],
  purpose:['目的文を模擬チャットへ渡す','Purpose passed to the mock chat'],
  'verified-purpose':['今回の目的文と照合記号が一致','Purpose and one-time reference matched'],
  dial:['模擬 iPhone を呼び出し','Simulated iPhone ringing'],
  answer:['応答を確認','Answer detected'],
  'ai-start':['Museの模擬通話を開始','Simulated Muse session started'],
  open:['双方向の中継を開始（模擬）','Simulated two-way relay opened'],
  'ask-first':['Museからの第一声を待つ','Waiting for Muse to speak first'],
  greet:['Museの第一声（固定文）','Muse greeting (scripted)'],
  'user-turn':['自分からの発話（固定文）','Your turn (scripted)'],
  'wait-user':['自分から話す順番','Waiting for your voice'],
  close:['中継を停止','Relay closed'],
  'phone-end':['電話の終了を確認','Phone hangup confirmed'],
  'phone-unknown':['電話の終了を確認できず','Phone hangup unconfirmed'],
  'ai-end':['予約したAI通話を終了','Scheduled AI session ended'],
  'leave-other':['別のAI通話には触れず停止','Other AI session left alone'],
  'no-answer':['応答なし。呼び出し時間が終了','No answer before timeout'],
  retry:['60秒後の再試行を予約','One retry scheduled in 60 s'],
  release:['予約と共有を解除','Schedule and sharing released']
};
const reasons={
  silent:['第一声が届かないまま終了','Ended without a greeting'],
  recipient:['宛先が違うため中止','Wrong recipient. Stopped'],
  purpose:['目的文の表示を確認できず中止','Purpose not confirmed. Stopped'],
  stale:['過去の目的文と判定して中止','Old purpose detected. Stopped'],
  busy:['別のAI通話が進行中','Muse is already in a call'],
  ambiguous:['開始ボタンを特定できず中止','Ambiguous call button. Stopped'],
  startup:['Museの通話を開始できず中止','Could not start the Muse call'],
  replaced:['別のAI通話を検出','A different AI session was detected'],
  relay:['中継が失敗したため終了','The relay failed'],
  unconfirmed:['電話の終了を確認できません','Phone hangup is unconfirmed'],
  'no-answer':['応答がないため終了','No answer. Ringing stopped'],
  early:['応答前に切断','Disconnected before the answer'],
  remote:['模擬通話を終了しました','Simulated call ended'],
  limit:['通話上限で自動終了しました','Call limit reached. Stopped'],
  cancel:['模擬試験を取り消しました','Simulation cancelled']
};
const errors={
  'needs-first':['この条件では「Museから先に話す」を選んでください。','Select the option asking Muse to speak first.'],
  text:['目的は300文字以内で、制御文字を含めずに入力してください。','Enter up to 300 characters without control characters.'],
  'needs-purpose':['この試験には通話の目的を入力してください。','This scenario requires a purpose.'],
  limits:['呼び出しは15〜90秒、通話は1〜30分の整数です。','Use 15–90 seconds and 1–30 minutes, in whole numbers.'],
  time:['模擬時計の30秒後から30日以内を選んでください。','Choose a time 30 seconds to 30 days after the virtual time.']
};
const phaseNames={idle:['待機中','Ready'],armed:['予約済み','Scheduled'],calling:['呼び出し中','Ringing'],
  connected:['応答済み','Answered'],retry:['再試行待ち','Retry pending'],done:['終了','Finished'],error:['停止・要確認','Stopped']};
function issue(err){
  el('error').hidden=!err;
  el('error').textContent=err?t(...(errors[err.message]||['設定を確認してください。','Check your settings.'])):'';
}
function fieldState(){
  const value=el('purpose').value.trim();
  const ok=validPurposeText(value);
  el('count').textContent=[...value].length+' / 300';
  el('first').disabled=!ok||editing;
  if(!ok)el('first').checked=false;
  el('purpose').disabled=el('scenario').disabled=editing;
}
function explain(s){
  const left=Math.max(0,Math.ceil((s.deadline-s.now)/1000));
  if(timer!==null)return [t('お手本を再生中','Playing a sample call'),t('2分後に着信し、5秒後に無言で出る例です。音声は再生しません。','The sample skips to a call in two minutes, then answers silently after five seconds. No sound is played.')];
  if(editing)return [t('予約を編集中','Editing the schedule'),t('確定するまで元の予約が有効です。','The original schedule stays active until you save.')];
  switch(s.phase){
    case 'idle':return [t('無言で出たら、どうなる？','What if you answer silently?'),t('「お手本を再生」で朝の電話を体験できます。設定を変えて試すなら「模擬予約する」を選んでください。','Play the sample, or choose your settings and schedule a simulation.')];
    case 'armed':return [t('次の予約　','Next call · ')+stamp(s.when,true),t('模擬時計を予約時刻へ進めてください。実際の時刻では動きません。','Skip to the scheduled time. This clock does not run in real time.')];
    case 'retry':return [t('最後の再試行まで '+left+' 秒','Final retry in '+left+' s'),t('1回目の終話を確認しました。目的文は再送しません。','The first call ended. The purpose will not be sent again.')];
    case 'calling':return [t('応答まで残り '+left+' 秒','Ring timeout in '+left+' s'),t('電話に出るか、応答しないまま制限時間まで進めます。','Answer or skip ahead to the unanswered timeout.')];
    case 'connected':return [s.replied?t('双方の発話を模擬しました','Both turns simulated'):s.spoken?t('Museから先に声かけ（例）','Muse spoke first (example)'):sim.job.aiFirst?t('Museの第一声が届きません','No greeting received'):t('自分から話しかける','Your turn to speak'),
      t('上限まで '+left+' 秒。試せるのは開始順と中継の状態です。実際の発話は確認できません。',left+' s remaining. This checks timing and relay state only. Actual speech is unverified.')];
    default:{
      const warning=s.reason==='unconfirmed'?t('電話の状態は不明です。中継を停止し、再発信しません。','Phone state unknown. Relay stopped. No redial.'):
        s.otherCall?t('別の通話には触れず、予約側の処理を終了しました。','The other call was left untouched. This schedule was released.'):
        s.phase==='error'?t('模擬中継を停止。これ以上の自動発信はありません。','Relay stopped. No further automatic calls.'):
        t('予約と音声共有を解除しました。実際の発話・音の到達は未確認です。','Schedule and sharing released. Actual speech and audio delivery were not tested.');
      return [t(...reasons[s.reason]),warning];
    }
  }
}
function displayDevice(id,on,status){
  el(id).dataset.lit=on?'yes':'no';
  el(id).querySelector('b').textContent=status;
}
function exchange(s){
  el('exchange').hidden=!s.spoken;
  el('turns').replaceChildren();
  if(!s.spoken)return;
  const wake=sim.job.sampleWake;
  const museTurn=t('Muse　','Muse   ')+(wake?t('おはよう、そろそろ起きる時間だよ。','Good morning! Time to wake up.'):t('こんにちは。今、少し話せる？','Hi! Is this a good time to talk?'));
  const user=t('自分　','You   ')+(sim.job.aiFirst?(wake?t('おはよう、起きたよ。','Morning! I’m awake.'):t('うん、話せるよ。','Yes, it is.')):t('もしもし、Muse？','Hello, Muse?'));
  for(const line of sim.job.aiFirst?(s.replied?[museTurn,user]:[museTurn]):[user,museTurn]){
    const p=document.createElement('p');p.textContent=line;p.className=line===museTurn?'museTurn':'me';el('turns').append(p);
  }
}
function render(){
  const s=sim.snapshot(),p=s.phase,active=s.deadline!==null,playing=timer!==null;
  const free=!active&&!playing,canAct=!editing&&!playing;
  document.body.dataset.phase=p;
  document.body.dataset.running=p!=='idle'&&!editing?'yes':'no';
  el('settings').disabled=!free&&!editing;
  el('booking').hidden=!free;el('editing').hidden=!editing;
  fieldState();
  el('settingHint').textContent=editing?t('変更できるのは日時・制限時間・再試行です。','Change the time, limits or retry setting.'):
    active?t('登録した条件で試験中です。','Running with the scheduled settings.'):
    t('模擬時計の30秒後から30日先まで指定できます。','Choose 30 seconds to 30 days after the virtual time.');
  el('time').textContent=stamp(s.now,true);
  el('phase').textContent=t(...phaseNames[p]);
  displayDevice('phone',s.phone,s.reason==='unconfirmed'?t('不明','Unknown'):p==='calling'?t('呼出中','Ringing'):s.phone?t('接続','Connected'):t('待機','Idle'));
  displayDevice('voice',s.ai,s.otherCall?t('別通話','Other call'):s.ai?t('接続','Connected'):t('待機','Idle'));
  displayDevice('relay',s.gate,s.gate?t('中継中','Open'):t('停止','Off'));
  const [title,body]=explain(s);
  el('headline').textContent=title;el('detail').textContent=body;
  el('demo').hidden=!free;
  el('jump').hidden=!canAct||!['armed','retry','connected'].includes(p);
  el('jump').textContent=p==='connected'?t('通話上限まで進む','Skip to call limit'):p==='retry'?t('再試行まで進む','Skip to retry'):t('予約時刻まで進む','Skip to call');
  el('answer').hidden=el('ignore').hidden=!canAct||p!=='calling';
  el('answer').textContent=sim.job?.aiFirst?t('無言で出る','Answer silently'):t('電話に出る','Answer');
  exchange(s);
  el('reply').hidden=!canAct||p!=='connected'||s.replied||sim.job?.scenario==='silent';
  el('reply').textContent=sim.job?.aiFirst?t('返事をする','Reply'):t('話しかける','Speak');
  el('jump').classList.toggle('primary',el('reply').hidden);
  el('end').hidden=!canAct||!['calling','connected'].includes(p);
  el('end').textContent=p==='calling'?t('着信を拒否','Decline'):t('電話を切る','Hang up');
  el('step').hidden=!canAct||!active;
  el('edit').hidden=!canAct||p!=='armed';
  el('stop').hidden=!active;
  el('stop').textContent=playing?t('再生を止める','Stop sample'):t('試験を取り消す','Cancel test');
  el('totals').textContent=t('模擬送信 '+s.sent+' 回 ・ 発信 '+s.dials+' 回','Mock posts '+s.sent+' · Calls '+s.dials);
  el('empty').hidden=!!s.events.length;
  const log=el('log');
  log.replaceChildren();
  for(const {at,code,attempt} of s.events){
    const row=document.createElement('li'),time=document.createElement('time'),desc=document.createElement('span');
    time.textContent=stamp(at);
    desc.textContent=t(...events[code])+(code==='dial'?t('（'+attempt+'回目）',' (#'+attempt+')'):'');
    row.append(time,desc);log.append(row);
  }
  log.scrollTop=log.scrollHeight;
  el('envelope').hidden=!sim.preview();
  el('message').textContent=sim.preview();
}
function reset(){
  clearTimeout(timer);timer=null;editing=false;
  sim=new MuseSimulation(Date.now());issue(null);
  el('purpose').value=t(...sample);el('first').checked=true;
  el('scenario').value='normal';el('retry').checked=false;
  el('ring').value='45';el('limit').value='5';setDate(sim.now+120000);
  el('envelope').open=false;
}
function timing(){
  const minutes=Number(el('limit').value);
  return {when:new Date(el('when').value).getTime(),ring:Number(el('ring').value),
    limit:Number.isInteger(minutes)?minutes*60:NaN,retry:el('retry').checked};
}
function book(now=false){
  const values=timing();
  if(now)values.when=sim.now;
  sim.arm({...values,recipient:'iphone',locale:lang,scenario:el('scenario').value,
    purpose:el('purpose').value,aiFirst:el('first').checked});
}
function restore(){
  editing=false;setDate(sim.when);el('ring').value=String(sim.job.ring);
  el('limit').value=String(sim.job.limit/60);el('retry').checked=sim.job.retry;
}
function action(id,callback){
  el(id).onclick=()=>{
    issue(null);
    const before=sim.phase;
    try{callback();}catch(err){issue(err);}
    if(['armed','retry','calling','connected'].includes(before)&&sim.deadline===null&&
        new Date(el('when').value).getTime()<sim.now+30000)setDate(sim.now+120000);
    render();
    if(window.matchMedia('(max-width: 880px)').matches&&el('error').hidden){
      const target=editing||id==='reset'?'.setup':'.dashboard';
      if(['schedule','immediate','edit','discard','save','reset','demo'].includes(id))
        document.querySelector(target).scrollIntoView({block:'start'});
    }
  };
}
function jump(){sim.advance(sim.deadline-sim.now);}
function demo(){
  // A fixed demonstration never consumes or replaces the user's form.
  const s=new MuseSimulation(sim.now);
  s.arm({when:s.now+120000,locale:lang,recipient:'iphone',purpose:t(...sample),aiFirst:true,ring:45,limit:300,retry:false});
  sim=s;
  const steps=[()=>s.advance(120000),()=>{s.advance(5000);s.answer();},()=>{s.advance(3000);s.reply();},()=>{s.advance(9000);s.hangup();}];
  const next=()=>{
    if(sim!==s||timer===null)return;
    steps.shift()();
    timer=steps.length?setTimeout(next,steps.length===1?2400:1600):null;
    if(timer===null)setDate(s.now+120000);
    render();
  };
  timer=setTimeout(next,1250);
}
action('lang',()=>{
  const prior=t(...sample);
  lang=lang==='ja'?'en':'ja';
  document.documentElement.lang=lang;
  for(const [node,ja,en] of labels)node.textContent=t(ja,en);
  el('lang').textContent=t('English','日本語');el('lang').lang=t('en','ja');
  if(sim.deadline===null&&el('purpose').value===prior)el('purpose').value=t(...sample);
});
action('reset',reset);
action('soon',()=>setDate(sim.now+120000));
action('schedule',()=>book());
action('immediate',()=>book(true));
action('edit',()=>{editing=true;});
action('save',()=>{sim.edit(timing());editing=false;});
action('discard',restore);
action('step',()=>sim.advance(5000));
action('jump',jump);
action('answer',()=>sim.answer());
action('reply',()=>sim.reply());
action('ignore',jump);
action('end',()=>sim.hangup());
action('stop',()=>{
  if(editing)restore();
  clearTimeout(timer);timer=null;sim.stop();
});
action('demo',demo);
el('purpose').oninput=()=>{issue(null);fieldState();};
reset();render();
