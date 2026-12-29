// Muted capture is acquired with user consent. The audio graph only connects while relaying.
let route=null;
function dispose(r){
  if(!r)return;
  r.envelope='';
  clearInterval(r.watch);clearInterval(r.meterTimer);
  try{r.src?.disconnect();r.meter?.disconnect();r.gain?.disconnect();}catch{}
  r.stream?.getTracks().forEach(t=>t.stop());
  r.ctx?.close().catch(()=>{});
}
function stop(r,reason){
  if(!r||r!==route)return;
  route=null;dispose(r);
  if(reason)chrome.runtime.sendMessage({to:'worker',type:'bridgeLost',id:r.id,reason}).catch(()=>{});
}
function healthy(r){
  return r&&r===route&&r.tr?.readyState==='live'&&r.ctx.state==='running'&&r.ctx.sinkId===r.sink;
}
async function start(m){
  stop(route);
  const r=route={id:m.id,sink:m.sinkId,until:m.until,lease:Infinity,heartbeat:Date.now(),lastPulse:Date.now(),
    envelope:typeof m.envelope==='string'?m.envelope:''};
  try{
    if(!r.id||!r.sink||['default','communications'].includes(r.sink)||!m.streamId||!Number.isFinite(m.until))throw Error('出力と期限を確認してください');
    r.stream=await navigator.mediaDevices.getUserMedia({audio:{mandatory:{chromeMediaSource:'tab',chromeMediaSourceId:m.streamId}},video:false});
    if(route!==r)throw Error('キャンセルされました');
    r.tr=r.stream.getAudioTracks()[0];
    if(!r.tr)throw Error('タブ音声を取得できませんでした');
    r.ctx=new AudioContext();
    await r.ctx.setSinkId(r.sink);
    await r.ctx.resume();
    if(!healthy(r))throw Error('仮想出力を確認できません');
    r.src=r.ctx.createMediaStreamSource(r.stream);
    r.gain=r.ctx.createGain();r.gain.gain.value=0;
    r.meter=r.ctx.createAnalyser();r.meter.fftSize=2048;
    const samples=new Float32Array(r.meter.fftSize);
    r.src.connect(r.gain).connect(r.meter);
    r.meterTimer=setInterval(()=>{
      if(!r.open||r!==route)return;
      r.meter.getFloatTimeDomainData(samples);
      if(samples.some(x=>Math.abs(x)>0.004))r.lastSignal=Date.now();
      samples.fill(0);
    },150);
    r.tr.addEventListener('ended',()=>stop(r,'タブ共有が終了しました'));
    r.watch=setInterval(()=>{
      const now=Date.now();
      if(!healthy(r)||now>=r.lease||now>=r.until||now-r.heartbeat>45000){
        stop(r,'音声の接続・監視または中継期限が切れました');return;
      }
      if(now-r.lastPulse>=4000&&!r.sending){
        r.lastPulse=now;r.sending=true;
        chrome.runtime.sendMessage({to:'worker',type:'pulse',id:r.id}).then(reply=>{
          if(reply?.ok)r.heartbeat=Date.now();
        }).catch(()=>{}).finally(()=>r.sending=false);
      }
    },1000);
    return {ok:true};
  }catch(e){if(route===r)route=null;dispose(r);return {ok:false,error:e.message};}
}
chrome.runtime.onMessage.addListener((m,s,reply)=>{
  if(m?.to!=='offscreen'||s.id!==chrome.runtime.id)return;
  if(m.type==='start'){start(m).then(reply);return true;}
  const r=route;
  if(m.type==='stop'&&!r){reply({ok:true});return;}
  if(!r||m.id!==r.id){reply({ok:false});return;}
  if(m.type==='stop'){stop(r);reply(r.lastSignal?{ok:true,signal:true}:{ok:true});return;}
  if(!healthy(r)){reply({ok:false});return;}
  // The waiting, muted offscreen document owns the only pending copy.
  // The matching worker consumes it exactly once, never through a status read.
  if(m.type==='takePurpose'){
    if((s.url&&s.url!==chrome.runtime.getURL('worker.js')) || s.tab || r.open ||
       Date.now()>=r.until || !r.envelope){reply({ok:false});return;}
    const envelope=r.envelope;
    r.envelope='';reply({ok:true,envelope});return;
  }
  if(m.type==='status'){reply({ok:true,lastSignal:r.lastSignal||0});return;}
  if(m.type==='extend'&&!r.open&&Number.isSafeInteger(m.until)&&m.until>Date.now()){
    r.until=m.until;reply({ok:true});return;
  }
  if(m.type==='gate'){
    try{
      const open=m.open===true;
      if(open&&!r.open){r.lastSignal=0;r.meter.connect(r.ctx.destination);}
      if(!open&&r.open)r.meter.disconnect();
      r.open=open;r.lease=open&&!m.manual?Date.now()+15000:Infinity;
      r.gain.gain.setValueAtTime(open?0.7:0,r.ctx.currentTime);
      reply({ok:true});
    }catch{stop(r,'音声の切替に失敗しました');reply({ok:false});}
    return;
  }
  reply({ok:false});
});
navigator.mediaDevices.addEventListener('devicechange',()=>stop(route,'音声機器が変わりました'));
