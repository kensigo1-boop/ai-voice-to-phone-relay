// The request editor can present an approved scope and commit a single
// reviewed draft. It cannot supply a recipient, key, target, retry or limit.
import {options,validToken,validTab,virtualLabel} from './core.js';
import {newPurposeRef,approvedMessage} from './purpose.js';
import {hasOnly,canBook,readDraft,zone} from './drafts.js';
import {checkPanel} from './panels.js';
const store=()=>chrome.storage.session;
const fail=error=>({ok:false,error});
const ttl=86400000;
export const EXPIRY='asa-delegation-expiry';
export async function revoke(id){
  if(id&&(await store().get('delegation')).delegation?.id!==id)return false;
  await store().remove('delegation');
  await chrome.alarms.clear(EXPIRY).catch(()=>{});
  return true;
}
async function current(){
  const g=(await store().get('delegation')).delegation;
  if(!g)return null;
  if(g.expires<=Date.now()||g.created>Date.now()||g.expires-g.created!==ttl||g.zone!==zone()){
    await revoke(g.id);return null;
  }
  return g;
}
export async function onSourceLost(tabId){
  const g=await current();
  if(g?.tabId===tabId)await revoke(g.id);
}
export async function scope(){
  const g=await current();
  if(!g)return null;
  const {id,tabId,mode,expires,live,ring,limit}=g;
  return {id,tabId,mode,expires,live,ring,limit};
}
function job(g,d,ref){
  const {mode,tabId,url,token,recipient,sink,label,ring,limit,locale,live}=g;
  return {mode,tabId,url,token,recipient,sink,label,ring,limit,locale,retry:false,
    immediate:false,rehearsal:!live,when:d.when,probePurpose:!live&&!!d.purpose,
    ...(live&&d.purpose?{purpose:d.purpose,purposeRef:ref,purposeConsent:true,aiFirst:d.aiFirst}:{})};
}
export async function authorize(m,s,verify){
  if(!await checkPanel(s,m.tabId,m.url)||m.approve!==true||!['dot','muse-web','chatgpt-web'].includes(m.mode)||
     !validTab(m.url,m.mode)||!validToken(m.token)||!m.recipient||typeof m.live!=='boolean'||
     !['ja','en'].includes(m.locale)||m.retry!==false||!virtualLabel(m.label)||!m.sink||
     ['default','communications'].includes(m.sink)||await current())return fail('invalid');
  const {mode,tabId,url,sink,label,recipient,token,live,locale}=m;
  const g={mode,tabId,url,sink,label,recipient,token,live,locale,...options(m),id:crypto.randomUUID(),zone:zone()};
  g.documentId=await verify(g);
  if(!g.documentId)return fail('invalid');
  g.created=Date.now();g.expires=g.created+ttl;
  await chrome.alarms.create(EXPIRY,{when:g.expires});
  await store().set({delegation:g});
  return {ok:true,grant:await scope()};
}
export async function fromRequest(m,s,verify,book){
  if(s.url!==chrome.runtime.getURL('request.html')||s.frameId!==0)return fail('invalid');
  const showing=m.type==='delegatePreview';
  if(showing?!hasOnly(m,'id'):(!hasOnly(m,'id','grantId','ack')||m.ack!==true))return fail('invalid');
  const g=await current(),d=await readDraft();
  if(!g)return fail('expired');
  if(!d||d.id!==m.id||d.mode!==g.mode||!canBook(d)||d.when>g.expires)return fail('invalid');
  const matches=g.preview?.draft===d.id&&g.preview.when===d.when&&
    g.preview.hasPurpose===!!d.purpose&&g.preview.aiFirst===d.aiFirst;
  if(showing){
    // Reopen the same preview without changing its one-time receipt.
    if(!matches){
      g.preview={draft:d.id,id:crypto.randomUUID(),ref:g.live&&d.purpose?newPurposeRef():'',
        when:d.when,hasPurpose:!!d.purpose,aiFirst:d.aiFirst};
      await store().set({delegation:g});
    }
    const envelope=approvedMessage(job(g,d,g.preview.ref));
    return {ok:true,grantId:g.preview.id,expires:g.expires,live:g.live,ring:g.ring,limit:g.limit,envelope};
  }
  if(!matches||m.grantId!==g.preview.id)return fail('invalid');
  // Consume the permission before registration. A failed attempt never auto-replays.
  if(!await revoke(g.id))return fail('expired');
  if(await verify(g,!!d.purpose)!==g.documentId||!canBook(d)||g.expires<=Date.now())return fail('invalid');
  await book(job(g,d,g.preview.ref),g.documentId,d.id);
  return {ok:true,live:g.live,when:d.when};
}
