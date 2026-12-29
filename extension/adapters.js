import {dotPurpose} from './dot-purpose.js';
import {voiceSession} from './voice-session.js';
import {museWeb} from './muse-web.js';
import {chatgptWeb} from './chatgpt-web.js';
import {mark,voiceProblem} from './trace.js';
export {voiceSession as dotControl};
export {webProblem} from './ui-i18n.js';

export const adapters={
  dot:{automatic:true,control:voiceSession,purpose:dotPurpose},
  'muse-web':museWeb,
  'chatgpt-web':chatgptWeb,
  chatgpt:{automatic:false},muse:{automatic:false},other:{automatic:false}
};
export async function voice(j,action){
  const {control,rules}=adapters[j.mode]||{};
  if(!control)throw Error('自動通話に未対応のAIです');
  const target={tabId:j.tabId};
  if(j.documentId)target.documentIds=[j.documentId];
  const args=[action,j.id+':'+j.attempt,j.url];
  if(rules){args.push(rules);if(j.mode==='muse-web')args.push(true);}
  else args.push(null,true);
  function fail(state,code){
    if(!rules||j.mode==='muse-web'){
      mark(j,'voice-'+code);
      j.voiceProblem??=voiceProblem(code);
    }
    return state;
  }
  let r;
  try{[r]=await chrome.scripting.executeScript({target,func:control,args});}
  catch{return fail('moved',j.documentId?'moved':'exception');}
  if(r?.frameId!==0||!r.documentId||(j.documentId&&j.documentId!==r.documentId))return fail('moved','moved');
  const result=action==='probe'&&rules?r.result:typeof r.result==='string'?r.result:( !rules||j.mode==='muse-web')?r.result?.state:r.result;
  if((!rules||j.mode==='muse-web')&&(!result||result==='unknown'||result==='moved')){
    const code=typeof r.result?.reason==='string'?r.result.reason:result==='moved'?'moved':'owner';
    return fail(result||'unknown',code);
  }
  if(((action==='inspect'&&result==='idle')||action==='probe')&&!j.documentId)
    j.documentId=r.documentId;
  return result;
}
