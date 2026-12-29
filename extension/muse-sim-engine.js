// Pure virtual clock and synthetic devices. This module has no access to the
// extension worker, phone helper, browser tabs, media devices or Muse service.
import {validTime,options,allowsRetry} from './core.js';
import {validPurposeText,purposeMessage,newPurposeRef} from './purpose.js';

export const scenarios = Object.freeze(['normal','recipient','purpose','busy','startup','replaced','ambiguous','relay','unconfirmed','stale','silent']);
const waiting = new Set(['armed','calling','connected','retry']);
const requireRule=(condition,code)=>{if(!condition)throw Error(code);};

// These are illustrative fixture fields, not selectors or claims about Muse's UI.
export function museControl(items,want){
  if(!['start','end'].includes(want)||!Array.isArray(items))return false;
  const visible=items.filter(x=>x?.visible===true);
  if(visible.length!==1)return false;
  const item=visible[0];
  if(item.enabled!==true||item.role!=='button'||item.action!==want)return false;
  if(!item.label)return true;
  const names=want==='start'?['通話を開始','Start call']:['通話を終了','End call'];
  return names.includes(item.label);
}
function control(action,locale){
  return {role:'button',action,enabled:true,visible:true,label:action==='start'?
    (locale==='ja'?'通話を開始':'Start call'):(locale==='ja'?'通話を終了':'End call')};
}

// The simulation owns only the synthetic session it started. A second
// session is a reason to leave the AI alone, including on timer cleanup.
class VirtualMuse {
  constructor(){this.owner=null;this.current=null;this.seen=new Set();}
  idle(job){
    const button=control('start',job.locale);
    const buttons=job.scenario==='ambiguous'?[button,{...button}]:[button];
    return !this.current&&museControl(buttons,'start');
  }
  deliver(body,ref,scenario){
    if(!body||this.seen.has(ref))return false;
    this.seen.add(ref);
    const echo=scenario==='purpose'?null:scenario==='stale'?body.replace('['+ref+']','[older]'):body;
    return echo===body&&body.includes('['+ref+']');
  }
  start(job){
    if(!this.idle(job)||job.scenario==='startup')return false;
    this.current=this.owner={button:control('end',job.locale)};
    return true;
  }
  owns(){return !!this.owner&&this.owner===this.current&&museControl([this.current.button],'end');}
  end(){
    if(!this.owns())return false;
    this.current=this.owner=null;
    return true;
  }
}
export class MuseSimulation {
  constructor(now=Date.now()){
    requireRule(Number.isSafeInteger(now)&&now>=0&&now<8.63e15,'time');
    this.now=now;this.phase='idle';this.job=null;this.deadline=null;
    this.events=[];this.ai=false;this.phone=false;this.gate=false;
    this.reason='';this.dials=0;this.sent=0;this.attempt=0;this.when=null;
    this.muse=new VirtualMuse();this.envelope='';this.ref='';this.spoken=false;this.replied=false;
  }
  event(code){this.events.push({at:this.now,code,attempt:this.attempt});}
  snapshot(){
    return {now:this.now,phase:this.phase,when:this.when,deadline:this.deadline,attempt:this.attempt,
      reason:this.reason,phone:this.phone,gate:this.gate,ai:this.ai,otherCall:!!this.muse.current&&!this.ai,
      spoken:this.spoken,replied:this.replied,dials:this.dials,sent:this.sent,events:this.events.map(e=>({...e}))};
  }
  preview(){return this.envelope;}
  arm(data){
    requireRule(!waiting.has(this.phase),'active');
    const {purpose='',aiFirst=false,locale='ja',scenario='normal',recipient,when}=data;
    requireRule(recipient==='iphone','recipient');
    requireRule(['ja','en'].includes(locale)&&scenarios.includes(scenario),'invalid');
    requireRule(typeof purpose==='string'&&(!purpose.trim()||validPurposeText(purpose)),'text');
    requireRule(typeof aiFirst==='boolean'&&(!aiFirst||!!purpose.trim()),'needs-purpose');
    requireRule(!['purpose','stale'].includes(scenario)||!!purpose.trim(),'needs-purpose');
    requireRule(scenario!=='silent'||aiFirst,'needs-first');
    requireRule(when===this.now||validTime(when,this.now),'time');
    const timing=this.timing(data);
    const ref=purpose.trim()?newPurposeRef():'';
    const envelope=purposeMessage(purpose.trim(),locale,ref,aiFirst);
    this.job={...timing,locale,scenario,recipient,aiFirst,sampleWake:/朝|起こ|おはよう|wake|morning/i.test(purpose)};
    this.ref=ref;this.envelope=envelope;this.muse=new VirtualMuse();
    this.sent=this.dials=0;this.attempt=1;this.events=[];this.reason='';
    this.spoken=this.replied=false;
    this.phase='armed';this.deadline=this.when=when;this.event('arm');
    if(when===this.now)this.advance(0);
  }
  timing(data){
    try{return options(data);}catch{throw Error('limits');}
  }
  edit(change){
    requireRule(this.phase==='armed'&&this.now<this.when,'inactive');
    requireRule(Object.keys(change).every(k=>['when','ring','limit','retry'].includes(k)),'locked');
    const when=change.when===undefined?this.when:change.when;
    requireRule(validTime(when,this.now),'time');
    const timing=this.timing({...this.job,...change});
    Object.assign(this.job,timing);this.deadline=this.when=when;this.event('edit');
  }
  // Absolute deadlines, not UI frames, define all transitions. Advancing
  // past several deadlines cannot extend a call or skip its no-answer timer.
  advance(ms){
    requireRule(Number.isSafeInteger(ms)&&ms>=0&&Number.isSafeInteger(this.now+ms)&&this.now+ms<8.64e15,'time');
    const target=this.now+ms;
    while(this.deadline!==null&&this.deadline<=target){
      this.now=this.deadline;this.deadline=null;
      if(this.phase==='armed'||this.phase==='retry')this.begin();
      else if(this.phase==='calling')this.unanswered();
      else if(this.phase==='connected')this.finish('limit',true);
    }
    this.now=target;
  }
  begin(){
    const j=this.job;
    if(j.scenario==='recipient')return this.finish('recipient');
    this.event('verified');
    if(j.scenario==='busy')this.muse.current={};
    if(!this.muse.idle(j))return this.finish(j.scenario==='busy'?'busy':'ambiguous');
    if(this.envelope&&this.attempt===1){
      ++this.sent;this.event('purpose');
      if(!this.muse.deliver(this.envelope,this.ref,j.scenario))return this.finish(j.scenario);
      this.event('verified-purpose');
    }
    if(!j.aiFirst&&!this.startAI())return;
    this.phone=true;this.dials++;this.phase='calling';this.deadline=this.now+j.ring*1000;
    this.event('dial');
  }
  startAI(){
    if(!this.muse.start(this.job)){this.finish('startup');return false;}
    this.ai=true;this.event('ai-start');return true;
  }
  answer(){
    if(this.phase!=='calling'||!this.phone||this.now>=this.deadline)return false;
    this.event('answer');this.phase='connected';this.deadline=this.now+this.job.limit*1000;
    if(this.job.aiFirst&&!this.startAI())return false;
    if(this.job.scenario==='replaced')this.muse.current={};
    if(!this.muse.owns()||!this.phone)return this.finish('replaced');
    if(this.job.scenario==='relay')return this.finish('relay');
    this.gate=true;this.event('open');
    this.event(this.job.aiFirst?'ask-first':'wait-user');
    if(this.job.aiFirst&&this.job.scenario!=='silent'){this.spoken=true;this.event('greet');}
    return true;
  }
  reply(){
    if(this.phase!=='connected'||!this.gate||this.replied||this.job.scenario==='silent')return false;
    this.replied=true;this.event('user-turn');
    if(!this.spoken){this.spoken=true;this.event('greet');}
    return true;
  }
  unanswered(){
    this.event('no-answer');
    const result={state:'retry',reason:'no-answer',attempt:2,when:this.now+60000};
    if(!allowsRetry(this,result,this.now))return this.finish('no-answer');
    const problem=this.cleanup();
    if(problem)return this.finish(problem);
    this.attempt=2;this.phase='retry';this.deadline=this.when=result.when;this.event('retry');
  }
  get retry(){return this.job?.retry===true;}
  hangup(){
    if(this.phase==='connected')return this.finish('remote',true);
    if(this.phase==='calling')return this.finish('early');
    return false;
  }
  stop(){
    if(!waiting.has(this.phase))return false;
    return this.finish('cancel',true);
  }
  cleanup(){
    let problem='';
    if(this.gate){this.gate=false;this.event('close');}
    if(this.phone){
      this.phone=false;
      if(this.job.scenario==='unconfirmed'){problem='unconfirmed';this.event('phone-unknown');}
      else this.event('phone-end');
    }
    if(this.ai){
      this.ai=false;
      if(this.muse.end())this.event('ai-end');
      else {this.event('leave-other');problem='replaced';}
    }
    return problem;
  }
  finish(reason,ok=false){
    this.deadline=null;
    const problem=this.cleanup();
    const silent=this.job.scenario==='silent'&&!this.spoken&&['limit','remote'].includes(reason);
    this.reason=problem||(silent?'silent':reason);this.phase=ok&&!problem&&!silent?'done':'error';
    this.envelope=this.ref='';this.event('release');return this.phase==='done';
  }
}
