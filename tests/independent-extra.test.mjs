import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {dotPurpose} from '../extension/dot-purpose.js';
import {approvedMessage,purposeMessage} from '../extension/purpose.js';

// An isolated world per fixture, as for executeScript. No browser, network,
// external DOM library, actual timer, account, or real conversation is used.
class Element {
  constructor(tag,attrs={},text=''){
    this.tagName=tag.toUpperCase();
    this.attrs={...attrs};
    this.children=[];
    this.parentElement=null;
    this.textContent=text;
    this.events=[];
    this.clicks=0;
    this.visibility='visible';
    this.disabled=false;
  }
  add(el){this.children.push(el);el.parentElement=this;return el;}
  contains(node){
    for(let el=node;el;el=el.parentElement)if(el===this)return true;
    return false;
  }
  remove(){
    const a=this.parentElement.children;
    a.splice(a.indexOf(this),1);
    this.parentElement=null;
  }
  get isConnected(){return this.tagName==='HTML'||!!this.parentElement?.isConnected;}
  get firstElementChild(){return this.children[0]??null;}
  get id(){return this.attrs.id||'';}
  get innerText(){return this.textContent+this.children.map(x=>x.innerText).join('');}
  getAttribute(name){return this.attrs[name]??null;}
  getClientRects(){return this.isConnected?[{}]:[];}
  dispatchEvent(e){this.events.push(e);return true;}
  click(){this.clicks++;this.onClick?.();}
  // Tag, attribute, or tag[attribute] selectors. Fail loudly when the
  // implementation starts relying on CSS that this fixture cannot represent.
  matches(selectors){
    return selectors.split(',').some(s=>{
      const m=/^([\w-]+)?(?:\[([\w-]+)(?:(\*?=)"([^"]*)")?\])?$/.exec(s.trim());
      assert.ok(m,'Unhandled selector '+s);
      const [,tag,name,op,value]=m;
      if(tag&&this.tagName!==tag.toUpperCase())return false;
      if(!name)return true;
      const attr=this.getAttribute(name);
      return attr!==null&&(!op||(op==='*='?attr.includes(value):attr===value));
    });
  }
  closest(s){
    for(let el=this;el;el=el.parentElement)if(el.matches(s))return el;
    return null;
  }
  querySelectorAll(s){
    return this.children.flatMap(el=>[...(el.matches(s)?[el]:[]),...el.querySelectorAll(s)]);
  }
  querySelector(s){return this.querySelectorAll(s)[0]??null;}
}
class HTMLTextAreaElement extends Element {
  constructor(attrs){super('textarea',attrs);this.value='';}
  set value(v){this.draft=v;}
  get value(){return this.draft;}
}
class InputEvent {
  constructor(type,init){this.type=type;Object.assign(this,init);}
}
const url='https://chatgpt.com/dots/mock';
const approved={mode:'dot',rehearsal:false,purposeConsent:true};
function fixture(locale='ja',plain=false){
  const document=new Element('html'),location={href:url};
  const body=document.add(new Element('body'));
  const form=body.add(new Element('form'));
  const host=form.add(new Element('div'));
  const editor=host.add(plain?
    new Element('div',{contenteditable:'plaintext-only','data-testid':'composer-input'}):
    new HTMLTextAreaElement({placeholder:locale==='ja'?'メッセージを入力':'Message'}));
  const send=host.add(new Element('button',{'aria-label':locale==='ja'?'送信':'Send message'}));
  send.disabled=true;
  const timers=new Map();
  const invoke=runInNewContext('('+dotPurpose.toString()+')',{
    document,location,HTMLTextAreaElement,InputEvent,getComputedStyle:el=>({visibility:el.visibility}),
    Date:{now:()=>1000},
    setTimeout(fn,ms){timers.set(fn,ms);return fn;},
    clearTimeout(fn){timers.delete(fn);}
  });
  const request=locale==='ja'?'朝の散歩を提案して 🌅':'Suggest a morning walk 🌅';
  const text=approvedMessage({...approved,locale,purpose:request});
  const step=(action,id='job',expires=12000,expected=url)=>
    invoke(action,id,expected,action==='stage'?text:'',expires);
  const echo=(s=text,role='user')=>body.add(new Element('div',{'data-message-author-role':role},s));
  const draft=()=>plain?editor.innerText:editor.value;
  const accept=()=>{if(plain)editor.textContent='';else editor.value='';send.disabled=true;};
  function click(){
    assert.equal(step('stage'),'staged');
    send.disabled=false;
    assert.equal(step('send'),'clicked');
    assert.equal(send.clicks,1);
    accept();
  }
  return {location,body,form,host,editor,send,step,text,request,draft,echo,click,timers};
}

for(const locale of ['ja','en'])test(locale+' の目的は確認した文面だけを入力し、新しい本人の発言と照合する',()=>{
  const f=fixture(locale,locale==='en');
  assert.equal(f.text,purposeMessage(f.request,locale));
  assert.match(f.text,locale==='ja'?/^この直後/:/^For the upcoming/);
  assert.ok(f.text.endsWith('\n'+f.request));
  f.echo(f.text); // An identical older message does not prove a new send.
  assert.equal(f.step('inspect'),'empty');
  assert.equal(f.draft(),'');
  f.click();
  assert.equal(f.editor.events.length,1);
  const [e]=f.editor.events;
  assert.deepEqual([e.type,e.inputType,e.bubbles,e.composed,e.data],['input','insertText',true,true,f.text]);
  assert.equal(f.step('verify'),'pending');
  const ai=f.echo(f.text,'assistant');
  Object.defineProperty(ai,'innerText',{get(){throw Error('AI response should not be read');}});
  assert.equal(f.step('verify'),'pending');
  f.echo(f.text);
  assert.equal(f.step('verify'),'echo');
  assert.equal(f.step('verify'),'echo');
  assert.equal(f.step('release'),'released');
  assert.equal(f.timers.size,0);
  assert.equal(f.send.clicks,1);
});

test('明示同意・実発信・Dot・対応言語・長さを満たす目的だけを受け取る',()=>{
  const base={...approved,purpose:'  abc  ',locale:'en',recipient:'unrelated',token:'unused'};
  assert.equal(approvedMessage(base),purposeMessage('abc','en'));
  assert.equal(approvedMessage({purpose:'  '}),'');
  assert.equal(approvedMessage({...base,purpose:'🌅'.repeat(300)}),purposeMessage('🌅'.repeat(300),'en'));
  for(const change of [{purposeConsent:false},{purposeConsent:1},{rehearsal:true},{mode:'other'},
    {locale:'fr'},{purpose:123},{purpose:'🌅'.repeat(301)},{purpose:'a\u202eb'},{purpose:'a\u0000b'},{purpose:'\ud800'}]){
    assert.throws(()=>approvedMessage({...base,...change}));
  }
});

test('入力済み・使用中・識別不能・重複した操作欄を変更しない',()=>{
  for(const change of [
    f=>{f.editor.value='本人の下書き';},f=>{f.editor.value=' ';},f=>{f.editor.value='\n';},f=>{f.editor.readOnly=true;},
    f=>{f.editor.attrs.placeholder='Search';},f=>{f.editor.visibility='hidden';},
    f=>{f.send.disabled=false;},f=>{f.send.remove();},f=>{f.send.attrs['aria-label']='Unknown';},
    f=>f.host.add(new HTMLTextAreaElement({id:'prompt-textarea'})),
    f=>f.host.add(new Element('button',{'aria-label':'Send'})),
    f=>f.body.add(new Element('dialog',{open:''})),
    f=>f.host.add(new Element('button',{'aria-label':'編集をキャンセル'}))
  ]){
    const f=fixture();change(f);const prior=f.draft();
    assert.equal(f.step('inspect'),'blocked',String(change));
    assert.equal(f.step('stage'),'blocked',String(change));
    assert.equal(f.draft(),prior);assert.equal(f.editor.events.length,0);assert.equal(f.send.clicks,0);
  }
  const rich=fixture('ja',true);
  const image=rich.editor.add(new Element('img'));
  assert.equal(rich.step('stage'),'blocked');
  assert.equal(rich.editor.firstElementChild,image);
});

test('添付・送信途中のファイルは親フォームにある場合も拒否する',()=>{
  for(const place of ['host','form'])for(const attach of [
    el=>el.add(new Element('div',{'data-testid':'file-preview-card'})),
    el=>el.add(new Element('div',{'data-attachment-id':'test'})),
    el=>el.add(new Element('button',{'aria-label':'Remove attachment'})),
    el=>el.add(new Element('div',{role:'progressbar'})),
    el=>{el.add(new Element('input',{type:'file'})).files=[{}];}
  ]){
    const f=fixture();attach(f[place]);
    assert.equal(f.step('stage'),'blocked',place+' '+attach);
    assert.equal(f.draft(),'');assert.equal(f.send.clicks,0);
  }
});

test('送信前に添付・停止操作・本人の編集・入力欄差し替えを再検知する',()=>{
  for(const change of [
    f=>f.form.add(new Element('div',{'data-upload-id':'test'})),
    f=>{f.send.attrs={'aria-label':'Stop response','data-testid':'send-button'};},
    f=>{f.send.attrs={'aria-label':'Send','data-testid':'stop-button'};},
    f=>{f.editor.value+='追加';},
    f=>{f.editor.remove();f.host.add(new HTMLTextAreaElement({id:'prompt-textarea'})).value=f.text;}
  ]){
    const f=fixture();
    assert.equal(f.step('stage'),'staged');
    f.send.disabled=false;change(f);
    assert.equal(f.step('send'),'blocked',String(change));assert.equal(f.send.clicks,0);
  }
});

test('ボタンの有効化待ち、二重操作、別の予約、クリック中の再入で重複送信しない',()=>{
  const f=fixture();
  assert.equal(f.step('stage'),'staged');
  assert.equal(f.step('stage'),'blocked');
  assert.equal(f.step('send'),'pending');
  assert.equal(f.step('send','other'),'missing');
  f.step('release','other');assert.equal(f.draft(),f.text);
  f.send.disabled=false;
  f.send.onClick=()=>assert.equal(f.step('send'),'blocked');
  assert.equal(f.step('send'),'clicked');
  assert.equal(f.step('send'),'blocked');
  assert.notEqual(f.step('verify'),'echo');
  f.step('release');
  assert.equal(f.step('send'),'missing');
  assert.equal(f.send.clicks,1);
});

test('新しい本人発言が不一致・複数・送信中・エラー・生成中なら完了扱いしない',()=>{
  for(const change of [
    (f,n)=>{n.textContent='違う文';},f=>f.echo(),
    (f,n)=>{n.attrs['data-status']='sending';},(f,n)=>{n.attrs['aria-busy']='true';},
    (f,n)=>{n.attrs.role='alert';},(f,n)=>{n.parentElement.attrs['data-status']='error';},
    (f,n)=>n.add(new Element('div',{'aria-busy':'true'})),
    (f,n)=>n.add(new Element('div',{role:'alert'})),
    f=>f.body.add(new Element('button',{'data-testid':'stop-button'})),
    f=>f.body.add(new Element('button',{'aria-label':'生成を停止'}))
  ]){
    const f=fixture();f.click();change(f,f.echo());
    assert.ok(['blocked','pending'].includes(f.step('verify')),String(change));
    assert.equal(f.send.clicks,1);
  }
});

test('タブ移動、対象外 URL、期限切れは入力・送信を止める',()=>{
  for(const bad of [url+'/child','https://example.invalid/dots/mock','https://chatgpt.com/c/mock']){
    const f=fixture();f.location.href=bad;
    assert.equal(f.step('stage','job',12000,bad),'moved');assert.equal(f.draft(),'');
  }
  const f=fixture();
  assert.equal(f.step('stage','job',1000),'expired');
  assert.equal(f.step('stage'),'staged');
  f.send.disabled=false;
  assert.equal(f.step('send','job',999),'expired');
  f.location.href=url+'-other';
  assert.equal(f.step('send'),'moved');assert.equal(f.send.clicks,0);
});

test('取消・監視期限では自分の未送信文だけ消し、本人が編集した文を残す',()=>{
  for(const timeout of [true,false])for(const edited of [true,false]){
    const f=fixture();
    assert.equal(f.step('stage'),'staged');
    if(edited)f.editor.value='新しい下書き';
    if(timeout){
      const [[expire,ms]]=f.timers;
      assert.ok(ms>0&&ms<=20000);expire();
    }else{
      assert.equal(f.step('release','job',0),'released');
      assert.equal(f.timers.size,0);
    }
    assert.equal(f.draft(),edited?'新しい下書き':'');
    if(!edited)assert.equal(f.editor.events.at(-1).inputType,'deleteContentBackward');
    assert.equal(f.step('send'),'missing');assert.equal(f.send.clicks,0);
  }
});

test('Independent QA: recycled historical user message must not count as a new delivery',()=>{
  const f=fixture();
  const old=f.echo();
  old.attrs['data-message-id']='historical-message-id';
  f.click();
  old.remove();
  const clone=f.echo();
  clone.attrs['data-message-id']='historical-message-id';
  assert.notEqual(f.step('verify'),'echo','Old message re-rendered as new DOM node was treated as receipt');
});
test('Independent QA: conflicting send label must not be clicked',()=>{
  const f=fixture();
  assert.equal(f.step('stage'),'staged');
  f.send.disabled=false;
  f.send.attrs={'data-testid':'send-button','aria-label':'Delete conversation'};
  assert.notEqual(f.step('send'),'clicked','A stable send ID conflicted with a destructive label');
  assert.equal(f.send.clicks,0);
});
