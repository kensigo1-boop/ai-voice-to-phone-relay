export const PORT=17854, LATE=120000;
export const virtualDefault=list=>list.some(d=>d.deviceId==='default'&&
  (d.kind==='audioinput'||d.kind==='audiooutput')&&/voicemeeter/i.test(d.label||''));
export const validTime=(t,now=Date.now())=>Number.isSafeInteger(t)&&t>=now+30000&&t<=now+30*86400000;
export const validToken=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export const virtualLabel=s=>typeof s==='string'&&/^Voicemeeter AUX Input(?: \(VB-Audio[^)]*\))?$/i.test(s.trim());
export const sameTab=(a,b)=>typeof a==='string'&&a===b;
export function validTab(url,mode){
  try{
    const u=new URL(url);
    if(u.protocol!=='https:'||u.username||u.password)return false;
    if(mode==='dot')return u.origin==='https://chatgpt.com'&&/^\/dots\/[^/]+\/?$/.test(u.pathname);
    if(mode==='chatgpt')return u.origin==='https://chatgpt.com';
    if(mode==='muse-web')return url==='https://muse.ai/';
    if(mode==='chatgpt-web')return /^https:\/\/chatgpt\.com\/c\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(url);
    if(mode==='muse')return u.origin==='https://muse.ai';
    return mode==='other';
  }catch{return false}
}
export function options(m){
  if(!Number.isInteger(m.ring)||m.ring<15||m.ring>90||
     !Number.isInteger(m.limit)||m.limit<60||m.limit>1800||typeof m.retry!=='boolean')
    throw Error('呼び出し・会話上限・再試行の設定を確認してください');
  return {ring:m.ring,limit:m.limit,retry:m.retry};
}

// A retry must belong to the first unanswered, confirmed-ended attempt.
// Used for helper responses and for the offline simulator's virtual phone.
export function allowsRetry(job,result,now){
  return job.retry===true&&job.attempt===1&&job.phase==='calling'&&
    result.state==='retry'&&result.attempt===2&&result.reason==='no-answer'&&!result.error&&
    Number.isSafeInteger(result.when)&&result.when>now&&result.when<=now+61000;
}
