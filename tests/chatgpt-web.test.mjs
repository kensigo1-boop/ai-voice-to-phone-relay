import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createContext,runInContext} from 'node:vm';
import {adapters} from '../extension/adapters.js';

// Synthetic DOM only. The thread composer and Start signature mirror the
// idle page. Send and End remain candidates until separately verified.
const adapter=adapters['chatgpt-web'];
const url='https://chatgpt.com/c/0123abcd-0011-2233-4455-aabbccddeeff';
const text='Wake me up\n[0123456789abcdef0123]\nMorning walk';
class Element extends EventTarget{
  constructor(tag,attrs={},text=''){
    super();this.tagName=tag.toUpperCase();this.attrs=attrs;this.children=[];this.textContent=text;this.clicks=0;
  }
  get id(){return this.attrs.id;}
  get isConnected(){return this.tagName==='HTML'||!!this.parentElement?.isConnected;}
  get firstElementChild(){return this.children[0];}
  get innerText(){return this.textContent;}
  get textContent(){return this.text+this.children.map(n=>n.textContent).join('');}
  set textContent(value){this.text=value;this.children=[];}
  add(node){this.children.push(node);node.parentElement=this;return node;}
  remove(){const a=this.parentElement.children;a.splice(a.indexOf(this),1);this.parentElement=null;}
  getAttribute(name){return this.attrs[name]??null;}
  hasAttribute(name){return this.getAttribute(name)!==null;}
  get classList(){return {contains:name=>(this.attrs.class||'').split(/\s+/).includes(name)};}
  getClientRects(){return this.isConnected?[{}]:[];}
  click(){this.clicks++;}
  matches(list){
    return list.split(',').some(s=>{
      if(s.startsWith('#'))return this.id===s.slice(1);
      const parts=s.match(/^[\w-]+|\.[\w-]+|\[[^\]]+\]/g);
      assert.equal(parts?.join(''),s);
      return parts.every(part=>{
        if(part.startsWith('.'))return this.classList.contains(part.slice(1));
        if(!part.startsWith('['))return part.toUpperCase()===this.tagName;
        const m=/^\[([\w-]+)(?:(\*?=|\^=)"([^"]*)")?\]$/.exec(part);
        assert(m,part);
        const [,name,cmp,value]=m,v=this.getAttribute(name);
        return v!==null&&(!cmp||(cmp==='*='?v.includes(value):cmp==='^='?v.startsWith(value):v===value));
      });
    });
  }
  contains(child){for(let x=child;x;x=x.parentElement)if(x===this)return true;return false;}
  closest(s){for(let x=this;x;x=x.parentElement)if(x.matches(s))return x;return null;}
  querySelectorAll(s){return this.children.flatMap(x=>[...(x.matches(s)?[x]:[]),...x.querySelectorAll(s)]);}
  querySelector(s){return this.querySelectorAll(s)[0];}
}
function fixture(en=false){
  const document=new Element('html'),location={href:url};
  const main=document.add(new Element('main')),form=main.add(new Element('form'));
  const editor=form.add(new Element('div',{id:'prompt-textarea',contenteditable:'true'}));
  const p=editor.add(new Element('p'));p.add(new Element('br'));
  const button=(tag,name,container=form)=>container.add(new Element('button',{'data-testid':tag,'aria-label':name}));
  const mic=button('composer-dictation-button',en?'Dictate':'音声入力');
  const start=()=>button('composer-speech-button',en?'Start voice mode':'音声モードを開始');
  const first=start();
  const end=()=>button('end-voice-mode-button',en?'End voice mode':'音声モードを終了',main);
  const send=()=>button('send-button',en?'Send prompt':'プロンプトを送信');
  const message=(id,role='user')=>main.add(new Element('div',{'data-message-id':id,'data-message-author-role':role},text));
  const old=message('before'),ai=message('reply','assistant');
  Object.defineProperty(ai,'innerText',{get(){throw Error('Do not read assistant text');}});
  Object.defineProperty(old,'innerText',{get(){throw Error('Do not read previous text');}});
  const ctx=createContext({document,location,Date:{now:()=>1},getComputedStyle:()=>({visibility:'visible'}),
    InputEvent:Event,setTimeout(){},clearTimeout(){},setInterval(){},clearInterval(){}});
  const fn=f=>runInContext('('+f.toString()+')',ctx);
  const invoke=fn(adapter.control),post=fn(adapter.purpose);
  const voice=(op,id='j:1')=>invoke(op,id,location.href,structuredClone(adapter.rules));
  const purpose=(op,mode='chatgpt-web',body=text)=>post(op,'j',location.href,op==='stage'?body:'',12000,mode);
  return {location,voice,purpose,editor,p,form,start,first,send,end,mic,message};
}
const markdownAttrs={class:'ProseMirror',contenteditable:'true','data-composer-markdown':'',
  role:'textbox','aria-multiline':'true'};
const threadAttrs={'data-chatgpt-composer':'','data-composer-placement':'thread','data-thread-find-composer':'true'};
function threadFixture(){
  const f=fixture();
  f.form.attrs={...threadAttrs};
  f.editor.attrs={...markdownAttrs};
  f.first.remove();
  const trailing=f.form.add(new Element('div',{'data-composer-trailing-controls':'true'}));
  const start=()=>trailing.add(new Element('button',{type:'button','data-composer-primary-action':'',
    'data-composer-voice-start':'true','aria-label':'音声会話を開始'}));
  return {...f,trailing,start,first:start()};
}

test('ChatGPT thread voice: Start without a test ID requires its matching composer',()=>{
  const f=threadFixture();
  assert.equal(f.first.getAttribute('data-testid'),null);
  assert.equal(f.purpose('probe'),'empty');
  assert.deepEqual({...f.voice('probe')},{voiceReady:true,activeCall:false,endReady:false});
  assert.equal(f.voice('inspect'),'idle');
  assert.equal(f.first.clicks,0);
  assert.equal(f.voice('start'),'started');
  assert.equal(f.first.clicks,1);
  f.first.remove();
  const end=f.end();
  assert.equal(f.voice('poll'),'active');
  assert.equal(f.voice('end','other:1'),'unknown');
  assert.equal(end.clicks,0);
  assert.equal(f.voice('end'),'ending');
  assert.equal(end.clicks,1);
  end.remove();const start=f.start();
  assert.equal(f.voice('poll'),'idle');
  assert.equal(start.clicks+f.mic.clicks,0);
  assert.equal(f.editor.textContent,'');
});
test('ChatGPT thread voice: fail closed on missing, conflicting or duplicate Start indicators',()=>{
  for(const change of [
    f=>delete f.first.attrs['data-composer-primary-action'],
    f=>f.first.attrs['data-composer-voice-start']='false',
    f=>f.first.attrs.type='submit',
    f=>delete f.first.attrs['aria-label'],
    f=>f.first.attrs.title='Dictate',
    f=>f.first.attrs['data-testid']='composer-dictation-button',
    f=>f.first.attrs['aria-label']='送信',
    f=>f.first.disabled=true,
    f=>f.start(),
    f=>delete f.trailing.attrs['data-composer-trailing-controls'],
    f=>delete f.form.attrs['data-chatgpt-composer'],
    f=>f.form.attrs['data-composer-placement']='new',
    f=>f.form.attrs['data-thread-find-composer']='false',
    f=>f.form.add(new Element('div',{...markdownAttrs})),
    f=>f.form.add(new Element('textarea',{id:'prompt-textarea'})),
    f=>f.p.textContent='unsent',
    f=>f.form.add(new Element('div',{'data-attachment-id':'one'}))
  ]){
    const f=threadFixture();change(f);
    const before=f.editor.textContent;
    assert.equal(f.voice('probe').voiceReady,false,String(change));
    assert.equal(f.voice('start'),'unknown',String(change));
    assert.ok(f.form.querySelectorAll('button').every(b=>b.clicks===0),String(change));
    assert.equal(f.editor.textContent,before);
  }
});

test('ChatGPT thread voice: distinguish explicit limits, disabled, unverified and missing without reading the chat',()=>{
  const f=threadFixture();
  f.first.disabled=true;
  assert.equal(f.voice('probe').reason,'voice-disabled');
  for(const notice of ['音声会話の利用上限に達しました','You have reached your voice mode limit']){
    f.first.attrs['aria-description']=notice;
    assert.equal(f.voice('probe').reason,'voice-limit');
    assert.equal(f.voice('start'),'unknown');
  }
  f.first.attrs['aria-description']='Upload limit reached';
  assert.equal(f.voice('probe').reason,'voice-disabled');
  f.first.disabled=false;
  delete f.first.attrs['data-composer-voice-start'];
  assert.equal(f.voice('probe').reason,'voice-unverified');
  f.first.remove();
  assert.equal(f.voice('probe').reason,'voice-missing');
  assert.equal(f.mic.clicks+f.first.clicks,0);
});
test('ChatGPT thread composer: inspect the unique empty editor, never treat Start as Send',()=>{
  const f=threadFixture();
  assert.equal(f.purpose('inspect'),'empty');
  assert.equal(f.purpose('probe'),'empty');
  assert.equal(f.first.clicks+f.mic.clicks,0);
  assert.equal(f.purpose('stage'),'staged');
  assert.equal(f.p.textContent,text);
  assert.equal(f.purpose('send'),'pending');
  f.first.remove();
  const unknown=f.trailing.add(new Element('button',{type:'submit','data-composer-primary-action':'','aria-label':'送信'}));
  assert.equal(f.purpose('send'),'blocked');
  assert.equal(unknown.clicks+f.first.clicks+f.mic.clicks,0);
  assert.equal(f.purpose('release'),'released');
  assert.equal(f.p.textContent,'');
});
test('ChatGPT thread composer: reject mixed, duplicated or incomplete editors, drafts and attachments',()=>{
  for(const change of [
    f=>f.form.add(new Element('textarea',{id:'prompt-textarea',hidden:''})),
    f=>f.form.add(new Element('div',{...markdownAttrs})),
    f=>f.form.parentElement.add(new Element('form',{...threadAttrs})),
    f=>delete f.form.attrs['data-chatgpt-composer'],
    f=>f.form.attrs['data-composer-placement']='new',
    f=>delete f.form.attrs['data-thread-find-composer'],
    f=>f.editor.attrs.class='other',
    f=>delete f.editor.attrs['data-composer-markdown'],
    f=>delete f.editor.attrs.role,
    f=>f.editor.attrs['aria-multiline']='false',
    f=>f.editor.attrs['contenteditable']='plaintext-only',
    f=>f.p.textContent=' ',
    f=>f.p.textContent='existing draft',
    f=>f.form.add(new Element('div',{'data-upload-id':'pending'})),
    f=>f.form.add(new Element('input',{type:'file'})).files=[{}]
  ]){
    const f=threadFixture();change(f);
    const before=f.editor.textContent;
    assert.equal(f.purpose('probe'),'blocked',String(change));
    assert.equal(f.purpose('stage'),'blocked',String(change));
    assert.equal(f.editor.textContent,before);
    assert.equal(f.first.clicks+f.mic.clicks,0);
  }
  const legacy=fixture();
  legacy.form.add(new Element('div',{...markdownAttrs,hidden:''}));
  assert.equal(legacy.purpose('stage'),'blocked');
});
test('ChatGPT thread composer: recheck identity, ownership and action hints before sending',()=>{
  for(const change of [
    f=>f.editor.attrs={id:'prompt-textarea',contenteditable:'true'},
    f=>delete f.form.attrs['data-thread-find-composer'],
    f=>f.form.add(new Element('textarea',{id:'prompt-textarea'})),
    f=>f.form.add(new Element('div',{'data-attachment-id':'item'})),
    f=>f.editor.dispatchEvent(new Event('input')),
    (f,b)=>b.attrs['data-composer-voice-start']='true'
  ]){
    const f=threadFixture();
    assert.equal(f.purpose('stage'),'staged');
    f.first.remove();
    const send=f.send();change(f,send);
    assert.equal(f.purpose('send'),'blocked',String(change));
    assert.equal(send.clicks+f.first.clicks+f.mic.clicks,0);
  }
});
test('ChatGPT Web exact conversation URL and explicit adapter only',()=>{
  assert.equal(adapters.chatgpt.automatic,false);
  for(const href of [url+'?x=1',url+'#foo',url+'/',url.replace('com','com.test'),url.replace('/c/','/dots/'),
    'https://chatgpt.com/','https://chatgpt.com/c/recent']){
    const f=fixture();f.location.href=href;
    assert.equal(f.voice('start'),'moved');assert.equal(f.purpose('stage'),'moved');
    assert.equal(f.first.clicks+f.mic.clicks,0);
  }
  const f=fixture();assert.equal(f.purpose('stage','dot'),'moved');
  assert.equal(f.purpose('stage','chatgpt-web','no reference'),'blocked');
});
test('ChatGPT Web probes cannot click, type or adopt an ongoing call',()=>{
  const f=fixture();
  assert.deepEqual({...f.voice('probe')},{voiceReady:true,activeCall:false,endReady:false});
  assert.equal(f.purpose('probe'),'empty');
  f.first.remove();f.p.textContent='manual';const send=f.send();
  assert.equal(f.purpose('probe'),'send-ready');assert.equal(f.purpose('stage'),'blocked');
  assert.equal(f.p.textContent,'manual');assert.equal(f.voice('start'),'unknown');
  send.remove();const end=f.end();
  assert.deepEqual({...f.voice('probe')},{voiceReady:false,activeCall:true,endReady:true});
  assert.equal(f.voice('end'),'unknown');
  for(const b of [f.first,f.mic,send,end])assert.equal(b.clicks,0);
});
test('ChatGPT Web own reference, Send replacing voice, two verified sightings and only owned hangup',()=>{
  for(const en of [false,true]){
    const f=fixture(en);
    assert.equal(f.purpose('inspect'),'empty');assert.equal(f.voice('inspect'),'idle');
    assert.equal(f.purpose('stage'),'staged');f.first.remove();const send=f.send();
    assert.equal(f.voice('inspect','other:1'),'unknown');assert.equal(f.voice('inspect'),'idle');
    assert.equal(f.voice('start'),'unknown');assert.equal(f.purpose('send'),'clicked');
    assert.equal(f.purpose('send'),'blocked');assert.equal(send.clicks,1);
    send.remove();f.p.textContent='';const start=f.start();
    assert.equal(f.purpose('verify'),'pending');f.message('new');
    assert.equal(f.purpose('verify'),'echo');assert.equal(f.purpose('verify'),'echo');
    f.purpose('release');assert.equal(f.voice('start'),'started');assert.equal(start.clicks,1);
    start.remove();const end=f.end();assert.equal(f.voice('poll'),'active');
    assert.equal(f.voice('end','j:2'),'unknown');assert.equal(end.clicks,0);
    assert.equal(f.voice('end'),'ending');assert.equal(end.clicks,1);
    end.remove();f.start();assert.equal(f.voice('poll'),'idle');assert.equal(f.mic.clicks,0);
  }
});
test('ChatGPT Web rejects dictation, duplicate and contradictory controls, protects replacement calls',()=>{
  for(const change of [f=>f.first.attrs.title='Dictate',f=>f.first.attrs['data-testid']='composer-dictation-button',
      f=>f.first.remove(),f=>f.start(),f=>f.p.textContent='draft',f=>f.first.disabled=true,
      f=>f.first.attrs['aria-label']='音声入力',f=>f.first.attrs['data-action']='end-voice-mode']){
    const f=fixture();change(f);assert.equal(f.voice('start'),'unknown',String(change));
    assert.equal(f.first.clicks+f.mic.clicks,0);
  }
  const f=fixture();assert.equal(f.voice('start'),'started');f.first.remove();const first=f.end();
  assert.equal(f.voice('poll'),'active');first.remove();const next=f.end();
  assert.equal(f.voice('end'),'unknown');assert.equal(first.clicks+next.clicks,0);
});
test('ChatGPT Web never sends after edits, attachments, changed controls, stale author IDs or ambiguous drafts',()=>{
  for(const change of [(f,b)=>b.attrs.title='Dictate',(f,b)=>b.attrs['data-testid']='composer-dictation-button',
      (f,b)=>b.attrs['aria-label']='End call',f=>f.send(),f=>f.editor.dispatchEvent(new Event('input')),
      f=>f.form.add(new Element('div',{'data-attachment-id':'item'}))]){
    const f=fixture();assert.equal(f.purpose('stage'),'staged');f.first.remove();const b=f.send();
    change(f,b);assert.equal(f.purpose('send'),'blocked');assert.equal(b.clicks+f.mic.clicks,0);
  }
  const f=fixture();f.purpose('stage');f.first.remove();const send=f.send();assert.equal(f.purpose('send'),'clicked');
  send.remove();f.p.textContent='';f.start();f.message('before');
  assert.equal(f.purpose('verify'),'blocked');assert.equal(f.purpose('send'),'blocked');assert.equal(send.clicks,1);
});
