// Explicit toolbar invocation grants access to exactly the selected AI tab.
// Do not use the newly active settings page as the audio source.
import {isPanel} from './drafts.js';
export const bindingKey=id=>'source:'+id;
export const formKey=id=>'form:'+id;
export async function openPanel(tab){
  if(!Number.isInteger(tab?.id))return;
  const source=tab.id,key=bindingKey(source), url=chrome.runtime.getURL('popup.html?source='+source);
  if(tab.url?.startsWith(chrome.runtime.getURL('popup.html')))return;
  const old=(await chrome.storage.session.get(key))[key];
  const entry={url:tab.url||'',panel:old?.panel};
  if(old?.url&&old.url!==entry.url)await chrome.storage.session.remove(formKey(source));
  if(old?.panel){
    const p=await chrome.tabs.get(old.panel).catch(()=>null);
    if(p?.url===url&&old.url===entry.url){
      await chrome.tabs.update(p.id,{active:true});return;
    }
  }
  // Write before creating a tab so its first read can resolve the source.
  await chrome.storage.session.set({[key]:{url:entry.url}});
  const p=await chrome.tabs.create({url,windowId:tab.windowId,active:true});
  if((await chrome.storage.session.get(key))[key]?.url===entry.url)
    await chrome.storage.session.set({[key]:{url:entry.url,panel:p.id}});
}
export async function checkPanel(s,tabId,url){
  if(!isPanel(s)||!s.tab||!Number.isInteger(tabId)||s.url!==chrome.runtime.getURL('popup.html?source='+tabId))return false;
  const key=bindingKey(tabId),p=(await chrome.storage.session.get(key))[key];
  return !!p&&p.panel===s.tab.id&&p.url===url;
}
