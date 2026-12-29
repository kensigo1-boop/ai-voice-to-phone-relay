import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {musePurpose} from '../extension/muse-purpose.js';
import {approvedMessage} from '../extension/purpose.js';

// Only the observed main-thread layout. No service, credentials or real timer.
class Element extends EventTarget {
  constructor(tagName,attrs={},text=''){
    super();Object.assign(this,{tagName,attrs,innerText:text,textContent:text,children:[],clicks:0});
  }
  add(child){this.children.push(child);child.parentElement=this;return child;}
  remove(){const a=this.parentElement.children;a.splice(a.indexOf(this),1);this.parentElement=null;}
  get isConnected(){return this.tagName==='HTML'||!!this.parentElement?.isConnected;}
  getClientRects(){return [{}];}
  getAttribute(k){return this.attrs[k]??null;}
  click(){this.clicks++;}
  matches(selector){
    return selector.split(',').some(s=>{
      if(s==='*')return true;
      const [tag,...attrs]=s.split('[');
      if(tag&&this.tagName!==tag.toUpperCase())return false;
      return attrs.every(a=>{
        const m=/^([\w-]+)(?:(\*?=)"([^"]*)")?\]$/.exec(a);
        assert.ok(m,'Unexpected selector '+s);
        const value=this.getAttribute(m[1]);
        return value!==null&&(!m[2]||(m[2]==='*='?value.includes(m[3]):value===m[3]));
      });
    });
  }
  closest(s){return this.matches(s)?this:this.parentElement?.closest(s)??null;}
  contains(node){for(let n=node;n;n=n.parentElement)if(n===this)return true;return false;}
  querySelectorAll(s){
    if(s===':scope > div > p > span[title]')return this.children.filter(c=>c.tagName==='DIV')
      .flatMap(d=>d.children.filter(c=>c.tagName==='P')).flatMap(p=>p.children.filter(c=>c.matches('span[title]')));
    if(s.startsWith('#hatch-chat-scroll '))return this.querySelector('[id="hatch-chat-scroll"]').querySelectorAll(s.split(' ')[1]);
    return this.children.flatMap(c=>[...(c.matches(s)?[c]:[]),...c.querySelectorAll(s)]);
  }
  querySelector(s){return this.querySelectorAll(s)[0]??null;}
}
class HTMLTextAreaElement extends Element {
  get value(){return this.draft??'';}
  set value(text){this.draft=text;}
}
function fixture(locale='ja',withRoute=false,primary=false){
  const url='https://muse.ai/',location={href:url},document=new Element('HTML');
  const div=(root,attrs,text)=>root.add(new Element('DIV',attrs,text));
  const button=(root,pel,label)=>root.add(new Element('BUTTON',{'data-pel-click':pel,'aria-label':label}));
  const en=locale==='en',label=en?'Message':'メッセージ';
  const thread=div(document,{'data-testid':'hatch-thread-row','aria-current':'page'},en?'Main chat':'メインチャット');
  const shell=primary?div(document,{'data-hatch-full-page-shell':'true'}):document;
  const content=div(shell,withRoute?{'data-hatch-chat-content':'true'}:{});
  const voice=button(div(content,{'data-testid':'hatch-chat-trailing-controls'}),'voice_start_call',en?'Call':'通話');
  const route=withRoute?div(content,{'data-hatch-route-key':'main'}):null;
  const marker=primary?div(route,{'data-hatch-link-entry-point':JSON.stringify({entry_point:'chat',screen:'main_chat',is_primary_thread:true})}):null;
  const scroll=div(marker||route||content,{id:'hatch-chat-scroll'});
  const log=div(scroll,{'data-hatch-chat-column':'true',role:'log'});
  // In the narrow layout the editor is in a sibling layer, outside chat content.
  const layer=withRoute?div(document,{'data-hatch-shell-composer-layer':'true'}):document;
  const root=div(layer,{'data-hatch-composer-root':''});
  const chrome=div(root,{'data-hatch-composer-chrome':'',role:'button'});
  const editor=chrome.add(new HTMLTextAreaElement('TEXTAREA',{'aria-label':label,placeholder:label,'data-hatch-composer-prehydration-input':''}));
  const file=root.add(new Element('INPUT',{type:'file',hidden:''}));
  button(chrome,'chat_tap_attachment',en?'Attach file':'ファイルを添付');
  const mic=button(div(chrome,{'data-hatch-composer-dictation':'mic'}),'chat_tap_dictation',en?'Dictate message':'メッセージを音声入力');
  div(root,{'data-hatch-composer-lock-status':'true'});
  const send=()=>button(chrome,'chat_tap_send',en?'Send message':'送信');
  const text=approvedMessage({mode:'muse-web',purpose:'Morning walk',purposeRef:'0123456789abcdef1234',
    locale,rehearsal:false,purposeConsent:true,aiFirst:true});
  function turn(mid,body=text){
    const row=div(log,{'data-message-item':'','data-message-id':mid,'data-message-role':'user','data-message-side':'user'});
    row.add(new Element('P',{dir:'auto'},body));
    return row;
  }
  const old=turn('old','previous');
  const observers=[];
  class MutationObserver {constructor(cb){observers.push(cb);}observe(){}disconnect(){}}
  const invoke=runInNewContext('('+musePurpose.toString()+')',{document,location,HTMLTextAreaElement,InputEvent:Event,
    Date:{now:()=>100},MutationObserver,setTimeout(){},clearTimeout(){},getComputedStyle:()=>({visibility:'visible'})});
  const step=(action,id='job',body=text)=>invoke(action,id,url,action==='stage'?body:'',12000);
  return {step,thread,editor,voice,old,file,mic,send,turn,root,text,location,observers,content,route,scroll,log,marker};
}

test('Muse JA/EN: idle mic, staged Send, stable fresh user envelope, release',()=>{
  for(const locale of ['ja','en']){
    const f=fixture(locale);
    assert.equal(f.step('inspect'),'empty');
    assert.equal(f.step('stage'),'staged');
    assert.equal(f.editor.value,f.text);
    assert.equal(f.step('send'),'pending');
    const send=f.send();
    if(locale==='en')delete send.attrs['data-pel-click'];
    assert.equal(f.step('send'),'clicked');
    assert.equal(f.step('verify'),'pending');
    f.editor.value='';send.remove();f.turn('new');
    assert.equal(f.step('verify'),'echo');
    assert.equal(f.step('verify'),'echo');
    assert.deepEqual([send.clicks,f.mic.clicks,f.voice.clicks],[1,0,0]);
    assert.equal(f.step('release'),'released');
    assert.equal(f.step('send'),'missing');
  }
});
function withHeading(){
  const f=fixture('ja',true);
  f.thread.attrs.hidden='';
  Object.assign(f.thread.attrs,{role:'button','data-pel-click':'chat_thread_options_open'});
  Object.defineProperty(f.thread,'innerText',{get(){throw Error('Do not read the full row');}});
  f.thread.textContent='メインチャット ⋯';
  const p=f.thread.add(new Element('DIV')).add(new Element('P'));
  f.title=p.add(new Element('SPAN',{title:'メインチャット'},'メインチャット'));
  return f;
}
test('Muse can match a collapsed selected row to its main route and separate shell composer',()=>{
  const f=withHeading();
  assert.equal(f.content.contains(f.root),false);
  assert.equal(f.step('probe'),'empty');
  assert.equal(f.step('inspect'),'empty');
  assert.equal(f.editor.value,'');
  assert.equal(f.step('stage'),'staged');
  const send=f.send();
  assert.equal(f.step('send'),'clicked');
  f.editor.value='';send.remove();f.turn('new');
  assert.equal(f.step('verify'),'echo');
  assert.equal(f.step('verify'),'echo');
  assert.equal(f.step('release'),'released');
  assert.deepEqual([send.clicks,f.mic.clicks,f.voice.clicks],[1,0,0]);
});
test('Muse never sends on conflicting, misplaced, replaced or duplicate chat headings',()=>{
  for(const change of [
    f=>f.title.textContent='Other',
    f=>f.title.attrs.title='Other',
    f=>f.title.parentElement.add(new Element('SPAN',{title:'メインチャット'},'メインチャット')),
    f=>{f.title.remove();f.thread.add(f.title);},
    f=>f.thread.attrs['data-pel-click']='other',
    f=>f.title.remove()
  ]){
    const f=withHeading();
    assert.equal(f.step('stage'),'staged');
    const send=f.send();change(f);
    assert.equal(f.step('send'),'blocked');assert.equal(send.clicks,0);
    f.step('release');assert.equal(f.editor.value,f.text);
  }
});
test('Muse never uses a route alone or erases the same draft after the shell switches chats',()=>{
  for(const change of [f=>f.thread.remove(),f=>f.thread.innerText='Other',f=>f.route.attrs['data-hatch-route-key']='other',
      f=>delete f.route.attrs['data-hatch-route-key'],f=>f.log.remove()]){
    const f=fixture('en',true);
    assert.equal(f.step('stage'),'staged');
    const send=f.send();
    change(f);
    assert.equal(f.step('send'),'blocked');
    assert.equal(f.step('release'),'released');
    assert.equal(f.editor.value,f.text);
    assert.equal(send.clicks,0);
  }
  const g=fixture('ja',true);g.thread.remove();
  assert.equal(g.step('probe'),'blocked');assert.equal(g.step('stage'),'blocked');
  const h=fixture('ja',true);assert.equal(h.step('stage'),'staged');h.step('release');
  assert.equal(h.editor.value,'');
});
test('Muse refuses a conflicting main route, selected row or log before staging and before sending',()=>{
  for(const change of [
    f=>f.thread.innerText='Other chat',
    f=>f.route.attrs['data-hatch-route-key']='another',
    f=>f.route.attrs['data-hatch-route-key']='',
    f=>delete f.root.parentElement.attrs['data-hatch-shell-composer-layer'],
    f=>delete f.content.attrs['data-hatch-chat-content'],
    f=>delete f.voice.parentElement.attrs['data-testid'],
    f=>{const header=f.voice.parentElement;header.remove();f.content.parentElement.add(header);},
    f=>f.content.add(new Element('DIV',{'data-hatch-route-key':'main'})),
    f=>f.thread.parentElement.add(new Element('DIV',f.thread.attrs,'Main chat')),
    f=>f.log.remove(),
    f=>f.scroll.add(new Element('DIV',{'data-hatch-chat-column':'true',role:'log'})),
    f=>{f.scroll.remove();f.content.add(f.scroll);}
  ]){
    const before=fixture('en',true);change(before);
    assert.equal(before.step('probe'),'blocked',String(change));
    assert.equal(before.step('stage'),'blocked',String(change));
    assert.equal(before.editor.value,'');
    const after=fixture('en',true);
    assert.equal(after.step('stage'),'staged');
    const send=after.send();change(after);
    assert.equal(after.step('send'),'blocked',String(change));
    assert.deepEqual([send.clicks,after.mic.clicks,after.voice.clicks],[0,0,0]);
    after.step('release');
  }
  const none=fixture();none.thread.remove();
  assert.equal(none.step('stage'),'blocked');
  assert.equal(none.editor.value,'');
});
test('read-only probe distinguishes a ready Send without touching or owning the draft',()=>{
  const f=fixture();let inputs=0;
  f.thread.attrs.hidden='';
  f.editor.addEventListener('input',()=>inputs++);
  assert.equal(f.step('probe'),'empty');
  f.editor.value='local draft';
  assert.equal(f.step('probe'),'blocked');
  const b=f.send();
  assert.equal(f.step('probe'),'send-ready');
  assert.equal(f.step('inspect'),'blocked');
  assert.equal(f.step('send'),'missing');
  b.disabled=true;assert.equal(f.step('probe'),'blocked');
  b.disabled=false;b.attrs.title='Attach';assert.equal(f.step('probe'),'blocked');
  f.step('release');
  assert.deepEqual([inputs,b.clicks,f.mic.clicks,f.voice.clicks,f.editor.value],[0,0,0,0,'local draft']);
});
test('wrong thread, file, draft, reply, edit, unmarked purpose and off-site page stay untouched',()=>{
  for(const mutate of [f=>f.thread.innerText='Other',f=>f.file.files=[{}],f=>f.editor.value='draft',
      f=>f.root.add(new Element('DIV',{'data-hatch-composer-reply':''})),
      f=>f.root.add(new Element('DIV',{'data-hatch-composer-edit':''}))]){
    const f=fixture();mutate(f);const before=f.editor.value;
    assert.equal(f.step('stage'),'blocked');assert.equal(f.editor.value,before);
  }
  const f=fixture();
  assert.equal(f.step('stage','job','no reference'),'blocked');
  f.location.href+='thread';assert.equal(f.step('inspect'),'moved');
});
test('contradictory hints, duplicate Send, missing voice button and motion never click',()=>{
  for(const mutate of [(f,b)=>b.attrs['data-pel-click']='chat_tap_dictation',(f,b)=>b.attrs.title='Delete',
      (f,b)=>b.attrs['data-action']='upload',f=>f.send(),f=>f.voice.remove(),f=>f.observers[1]([{removedNodes:[f.old]}])]){
    const f=fixture();f.step('stage');const b=f.send();mutate(f,b);
    assert.equal(f.step('send'),'blocked');assert.equal(b.clicks,0);
    f.step('release');assert.equal(f.editor.value,'');
  }
  const f=fixture();f.step('stage');f.send();
  f.editor.dispatchEvent(new Event('input'));
  assert.equal(f.step('send'),'blocked');f.step('release');assert.equal(f.editor.value,f.text);
});
test('stale, malformed or replaced user messages cannot confirm a send',()=>{
  for(const mutate of [f=>f.turn('old'),f=>f.turn('new',f.text.replace('0123','0000')),
      f=>f.turn('new').attrs['data-message-side']='assistant',f=>{f.turn('new');f.turn('extra');},
      f=>{const row=f.turn('new');assert.equal(f.step('verify'),'echo');row.remove();f.turn('new');}]){
    const f=fixture();f.step('stage');const b=f.send();
    assert.equal(f.step('send'),'clicked');f.editor.value='';b.remove();
    mutate(f);assert.equal(f.step('verify'),'blocked');
    assert.equal(f.step('send'),'blocked');assert.equal(b.clicks,1);
  }
});

test('Muse purpose uses the explicit main route marker with the sidebar closed',()=>{
  const f=fixture('ja',true,true);f.thread.remove();assert.equal(f.step('inspect'),'empty');
  assert.equal(f.step('stage'),'staged');const send=f.send();assert.equal(f.step('send'),'clicked');
  f.editor.value='';send.remove();f.turn('new');assert.equal(f.step('verify'),'echo');
  assert.equal(f.step('release'),'released');assert.equal(send.clicks,1);
});
test('No sidebar and no positive primary marker refuses purpose stage',()=>{
  const f=fixture('ja',true,true);f.thread.remove();f.marker.attrs['data-hatch-link-entry-point']='{"screen":"side_chat","is_primary_thread":false}';
  assert.equal(f.step('stage'),'blocked');assert.equal(f.editor.value,'');
});
