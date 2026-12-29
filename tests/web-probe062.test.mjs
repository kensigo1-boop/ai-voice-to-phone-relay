import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {adapters,webProblem} from '../extension/adapters.js';
import {diagnostic} from '../extension/ui-i18n.js';

// These tests have no browser, microphone, credentials or network. A probe may
// inspect a visible button but never click, write or adopt a call.
function fixture(mode){
  const {control,rules}=adapters[mode];
  const url=rules.url||'https://chatgpt.com/c/0123abcd-0011-2233-4455-aabbccddeeff';
  const current=[],buttons=[],routes=[],log={isConnected:true,getClientRects:()=>[{}],closest:()=>null},logs=[log];
  const content={contains:node=>node===button&&button.inContent};
  function route(key='main'){
    const item={
      isConnected:true,key,withLog:true,
      getAttribute(name){return name==='data-hatch-route-key'?this.key:null;},
      contains(node){return this.withLog&&node===log;},
      closest:s=>s==='[data-hatch-chat-content="true"]'?content:null
    };
    routes.push(item);
    return item;
  }
  const document={
    querySelectorAll(s){
      if(s===rules.selector)return buttons;
      if(s===rules.thread)return current;
      if(s===rules.log)return logs;
      if(s==='[data-hatch-route-key]')return routes;
      throw Error('Unexpected selector');
    },
    querySelector(s){return this.modal&&s.includes('dialog[open]')?{}:null;}
  };
  const attrs={[rules.action]:rules.start.ids[0],'aria-label':rules.start.names[0]};
  const button={
    isConnected:true,inContent:true,textContent:'',getAttribute:k=>attrs[k]??null,getClientRects:()=>[{}],
    closest(s){
      if(s===rules.start.container)return {};
      if(s==='[data-hatch-chat-content="true"]')return this.inContent?content:null;
      return this.disabledAncestor&&s.split(',').includes(this.disabledAncestor)?{}:null;
    },
    click(){assert.fail('a read-only probe must not click');}
  };
  const run=runInNewContext('('+control.toString()+')',{
    location:{href:url},document,getComputedStyle:()=>({visibility:'visible'})
  });
  const probe=()=>run('probe','fixture:1',url,structuredClone(rules));
  return {probe,button,buttons,attrs,current,logs,route,document,
    inspect:()=>run('inspect','fixture:1',url,structuredClone(rules))};
}

test('Muse keeps the main chat check even if the sidebar or call control is hidden',()=>{
  const mode='muse-web',f=fixture(mode);
  assert.equal(f.probe().reason,'main-thread');
  f.buttons.push(f.button);
  assert.equal(f.inspect(),'unknown');
  assert.equal(f.probe().voiceReady,false);
  const message=webProblem(mode,f.probe().reason);
  assert.match(message,/左側のチャット一覧.*メインチャット/);
  assert.match(diagnostic(message,'en'),/chat list.*Main Chat/);
  f.current.push({innerText:'Other thread'});
  assert.equal(f.probe().reason,'thread-other');
  f.current[0].innerText='メインチャット';
  assert.equal(f.probe().voiceReady,true);
  assert.equal(f.probe().reason,undefined);
});

test('Muse still requires the selected Main Chat row when the main route is visible',()=>{
  const f=fixture('muse-web');
  f.route();f.buttons.push(f.button);
  assert.equal(f.probe().reason,'main-thread');
  assert.equal(f.inspect(),'unknown');
  f.current.push({innerText:'',textContent:'Main Chat'});
  assert.deepEqual({...f.probe()},{voiceReady:true,activeCall:false,endReady:false});
  assert.equal(f.inspect(),'idle');
  f.button.inContent=false;
  assert.equal(f.probe().voiceReady,false);
  assert.equal(f.probe().reason,'voice-unverified');
  assert.equal(f.inspect(),'unknown');
});

test('Muse reads only the selected heading, and requires matching text, title, row identity and location',()=>{
  for(const en of [false,true]){
    const f=fixture('muse-web'),name=en?'Main Chat':'メインチャット';
    const title={textContent:name,getAttribute:k=>k==='title'?name:null};
    const titles=[title];
    const row={get innerText(){throw Error('Do not read a preview');},textContent:name+' ⋯',
      getAttribute:k=>k==='role'?'button':k==='data-pel-click'?'chat_thread_options_open':null,
      querySelectorAll:s=>s==='span[title]'?titles:[],
      querySelector:s=>s===':scope > div > p > span[title]'?title:null};
    f.route();f.current.push(row);f.buttons.push(f.button);
    assert.equal(f.inspect(),'idle');assert.equal(f.probe().voiceReady,true);
    title.textContent='Other';
    assert.equal(f.inspect(),'unknown');assert.equal(f.probe().reason,'thread-ambiguous');
    title.textContent=name;titles.push(title);
    assert.equal(f.inspect(),'unknown');titles.pop();
    row.querySelector=()=>null;
    assert.equal(f.inspect(),'unknown');assert.equal(f.probe().reason,'thread-ambiguous');
  }
});
test('Muse never falls back to a selected row when an existing route or its log is unsafe',()=>{
  for(const [reason,change] of [
    ['thread-other',f=>f.current[0].innerText='Other thread'],
    ['thread-other',(f,r)=>r.key='another'],
    ['thread-other',(f,r)=>r.key=''],
    ['thread-ambiguous',f=>f.route()],
    ['thread-ambiguous',f=>f.current.push({innerText:'Main chat'})],
    ['log-unavailable',f=>f.logs.pop()],
    ['log-unavailable',f=>f.logs[0].getClientRects=()=>[]],
    ['log-unavailable',f=>f.logs.push({isConnected:true})],
    ['log-unavailable',(f,r)=>r.withLog=false]
  ]){
    const f=fixture('muse-web');
    f.current.push({innerText:'メインチャット'});f.buttons.push(f.button);
    change(f,f.route());
    assert.equal(f.probe().reason,reason,String(change));
    assert.equal(f.probe().voiceReady,false);
    assert.equal(f.inspect(),'unknown');
  }
});

test('Muse reports unavailable call controls separately from main chat selection',()=>{
  for(const [reason,change] of [
    ['voice-disabled',f=>f.button.disabled=true],
    ['voice-disabled',f=>f.attrs['aria-disabled']='true'],
    ['voice-disabled',f=>f.button.disabledAncestor='fieldset[disabled]'],
    ['voice-disabled',f=>f.button.disabledAncestor='[aria-disabled="true"]'],
    ['voice-missing',f=>f.buttons.pop()],
    ['voice-unverified',f=>f.attrs.title='Delete'],
    ['voice-unverified',f=>f.buttons.push({...f.button})],
    ['voice-unverified',f=>f.buttons.push({...f.button,disabled:true})],
    ['voice-unverified',f=>f.buttons.unshift({...f.button,disabled:true})],
    ['dialog-open',f=>f.document.modal=true]
  ]){
    const f=fixture('muse-web');
    f.current.push({innerText:'メインチャット'});f.buttons.push(f.button);
    change(f);
    assert.equal(f.probe().reason,reason,String(change));
    assert.equal(f.probe().voiceReady,false);
    assert.equal(f.inspect(),'unknown');
  }
});

test('New browser diagnostics have distinct Japanese and English guidance',()=>{
  const reasons=['thread-other','thread-ambiguous','log-unavailable','dialog-open','voice-disabled','voice-missing','voice-unverified'];
  for(const [mode,codes] of [['muse-web',reasons],['chatgpt-web',['voice-limit','voice-missing','voice-disabled','voice-unverified']]]){
    const ja=codes.map(code=>webProblem(mode,code)),en=ja.map(msg=>diagnostic(msg,'en'));
    assert.equal(new Set(ja).size,codes.length);
    assert.equal(new Set(en).size,codes.length);
    for(let i=0;i<codes.length;i++){
      assert.ok(ja[i]&&en[i]);assert.notEqual(ja[i],en[i]);
    }
  }
});
test('ChatGPT distinguishes disabled voice from missing voice or dictation without inferring why',()=>{
  const mode='chatgpt-web',f=fixture(mode);
  assert.equal(f.probe().reason,'voice-missing');
  const missing=webProblem(mode,f.probe().reason);
  assert.match(missing,/見つかりません/);
  assert.match(diagnostic(missing,'en'),/not found/);
  f.buttons.push(f.button);
  f.button.disabled=true;
  assert.equal(f.inspect(),'unknown');
  assert.equal(f.probe().reason,'voice-disabled');
  f.button.disabled=false;f.attrs['aria-disabled']='true';
  assert.equal(f.probe().voiceReady,false);
  assert.equal(f.probe().reason,'voice-disabled');
  const disabled=webProblem(mode,f.probe().reason);
  assert.match(disabled,/無効/);
  assert.match(diagnostic(disabled,'en'),/disabled/);
  f.attrs['data-testid']='composer-dictation-button';f.attrs['aria-label']='音声入力';
  assert.equal(f.probe().reason,'voice-missing');
  f.attrs['data-testid']='composer-speech-button';
  assert.equal(f.probe().reason,undefined);
  assert.equal(f.inspect(),'unknown');
  assert.equal(webProblem(mode,'main-thread'),'');
  assert.equal(webProblem(mode,'arbitrary page data'),'');
});
test('A ChatGPT voice label without a known ID explains the failure but never enables calling',()=>{
  const mode='chatgpt-web',f=fixture(mode);
  f.attrs['aria-label']='音声会話を開始';
  delete f.attrs['data-testid'];
  f.buttons.push(f.button);
  assert.equal(f.probe().voiceReady,false);
  assert.equal(f.probe().reason,'voice-unverified');
  assert.equal(f.inspect(),'unknown');
  assert.match(diagnostic(webProblem(mode,f.probe().reason),'en'),/identity/);
  f.button.disabled=true;
  assert.equal(f.probe().reason,'voice-disabled');
  assert.equal(f.inspect(),'unknown');
});
