// A draft is deliberately independent from the one-use approval and the live job.
// Only draft fields survive a browser restart. No URLs, credentials or approvals.
import {validTime,validTab} from './core.js';
import {validPurposeText} from './purpose.js';
export const draftKey='pendingDraft';
export const isDraftPage=s=>s.url?.split(/[?#]/)[0]===chrome.runtime.getURL('request.html');
export const isPanel=s=>s.url?.split(/[?#]/)[0]===chrome.runtime.getURL('popup.html')&&
  (!s.tab||s.frameId===0);
export const zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
export const hasOnly=(m,...keys)=>Object.keys(m).every(k=>['to','type',...keys].includes(k));
const failure=error=>({ok:false,error});
const modes=['dot','muse-web','chatgpt-web'];
const wellFormed=d=>d&&modes.includes(d.mode)&&typeof d.aiFirst==='boolean'&&
  Number.isSafeInteger(d.when)&&d.when>0&&d.when%60000===0&&typeof d.zone==='string'&&
  (d.purpose===''?!d.aiFirst:validPurposeText(d.purpose)&&d.purpose===d.purpose.trim()&&!d.purpose.includes('\r'));
export const canBook=d=>wellFormed(d)&&validTime(d.when)&&d.zone===zone();
export async function readDraft(){
  const d=(await chrome.storage.local.get(draftKey))[draftKey];
  return wellFormed(d)&&d.id?d:null;
}
export async function draftSummary(){
  const d=await readDraft();
  if(!d)return null;
  const {id,when,mode,aiFirst,zone}=d;
  return {id,when,mode,aiFirst,zone,bookable:canBook(d)};
}
export async function removeDraft(id){
  if(!id||(await readDraft())?.id!==id)return false;
  await chrome.storage.local.remove(draftKey);return true;
}
export async function handleDraft(m,s,busy){
  const page=isDraftPage(s)&&s.url===chrome.runtime.getURL('request.html')&&(s.frameId===undefined||s.frameId===0);
  if(!page&&!isPanel(s))return failure('invalid');
  if(m.type==='draftRead'&&page&&hasOnly(m))return {ok:true,draft:await readDraft()};
  if(busy)return failure('busy');
  if(m.type==='draftCreate'){
    if(!page||!hasOnly(m,'mode','when','purpose','aiFirst','zone')||!canBook(m))return failure('invalid');
    if(await readDraft())return failure('exists');
    const {mode,when,purpose,aiFirst,zone}=m,id=crypto.randomUUID();
    await chrome.storage.local.set({[draftKey]:{mode,when,purpose,aiFirst,zone,id}});
    return {ok:true,id};
  }
  const d=await readDraft();
  if(!d||m.id!==d.id)return failure('invalid');
  if(m.type==='draftDelete'&&hasOnly(m,'id')){
    await removeDraft(d.id);return {ok:true};
  }
  if(m.type!=='draftTake'||!isPanel(s)||!hasOnly(m,'id','url','tabId')||
    !Number.isInteger(m.tabId)||m.tabId<0||!validTab(m.url,d.mode))return failure('invalid');
  const current=await chrome.tabs.get(m.tabId);
  if(m.url!==current.url||current.discarded)return failure('invalid');
  // Expired dates are still editable. Neither import nor practice consumes a draft.
  return {ok:true,draft:d};
}
