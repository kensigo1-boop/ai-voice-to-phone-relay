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
function fixture(locale='ja',plain=false,purposeRef){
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
  const text=approvedMessage({...approved,locale,purpose:request,purposeRef});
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

for(const locale of ['ja','en'])test(locale+' 同じ目的の過去の発言が遅れて末尾に現れても、今回の照合記号だけを受け付ける',()=>{
  const ref='22222222222222222222';
  for(const current of [false,true]){
    const f=fixture(locale,locale==='en',ref);
    assert.equal(f.text,purposeMessage(f.request,locale,ref));
    f.click();
    f.echo(current?f.text:purposeMessage(f.request,locale,'11111111111111111111'));
    assert.equal(f.step('verify'),current?'echo':'blocked');
    assert.equal(f.step('verify'),current?'echo':'blocked');
    assert.equal(f.send.clicks,1);
    assert.equal(f.step('release'),'released');
  }
});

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

// 0.4.1 regression cases. Existing tests and independent cases are
// left intact. These messages and IDs only exist in the mock DOM above.
function turn(f,id,parent=false){
  const attrs=id===null?{}:{'data-message-id':id};
  if(!parent){
    const node=f.echo();
    Object.assign(node.attrs,attrs);
    return node;
  }
  const wrapper=f.body.add(new Element('article',attrs));
  return wrapper.add(new Element('div',{'data-author-role':'user'},f.text));
}

test('表示中と不可視の旧発言の本文を読まず、本人または親の新しいIDを連続照合する',()=>{
  for(const parent of [false,true]){
    const f=fixture();
    const old=turn(f,'previous',parent),hidden=turn(f,'hidden',parent);
    hidden.visibility='hidden';
    for(const el of [old,hidden]){
      Object.defineProperty(el,'innerText',{get(){throw Error('old message must not be read');}});
      Object.defineProperty(el,'textContent',{get(){throw Error('old message must not be read');}});
    }
    f.click();assert.equal(f.step('verify'),'pending');
    turn(f,'new',parent);
    assert.equal(f.step('verify'),'echo');assert.equal(f.step('verify'),'echo');
    f.step('release');assert.equal(f.send.clicks,1);
  }
});

test('旧IDの再利用、空のID、本人と親のID矛盾、識別方法の変化は拒否する',()=>{
  for(const attempt of [
    f=>turn(f,'old',true),f=>turn(f,'hidden'),f=>turn(f,''),
    f=>turn(f,null),f=>{turn(f,'new',true).attrs['data-message-id']='other';},
    (f,old)=>{old.attrs['data-message-id']='changed';turn(f,'new');}
  ]){
    const f=fixture(),old=turn(f,'old');
    turn(f,'hidden',true).visibility='hidden';
    f.click();attempt(f,old);
    assert.equal(f.step('verify'),'blocked',String(attempt));
    assert.equal(f.step('verify'),'blocked');
  }
});

test('履歴の識別が曖昧なら予行・入力直前・クリック直前の各段階で止まる',()=>{
  for(const change of [
    f=>turn(f,'old',true),f=>turn(f,null),f=>turn(f,'   '),
    f=>{turn(f,'new',true).attrs['data-message-id']='different';},
    f=>{turn(f,'new').attrs['data-author-role']='assistant';}
  ]){
    const f=fixture();turn(f,'old');change(f);
    assert.equal(f.step('inspect'),'blocked');
    assert.equal(f.step('stage'),'blocked');
    assert.equal(f.editor.events.length,0);
    assert.equal(f.draft(),'');assert.equal(f.send.clicks,0);
    const g=fixture();turn(g,'old');
    assert.equal(g.step('inspect'),'empty');
    assert.equal(g.step('stage'),'staged');
    change(g);g.send.disabled=false;
    assert.equal(g.step('send'),'blocked');assert.equal(g.send.clicks,0);
    assert.equal(g.step('release'),'released');assert.equal(g.draft(),'');
  }
});

test('IDなしでも全旧履歴を保持し、本人の新規1件が末尾に追加された場合だけ認める',()=>{
  for(const change of [
    (f,a)=>{a.remove();f.echo();f.echo();},
    (f,a,b)=>{b.remove();f.echo();},
    (f,a,b)=>{a.remove();f.body.add(a);f.echo();},
    (f,a,b)=>{f.echo();b.remove();f.body.add(b);},
    f=>{f.echo();f.echo().visibility='hidden';},
    (f,a,b,other)=>{other.attrs['data-message-author-role']='user';}
  ]){
    const f=fixture(),a=f.echo(),b=f.echo(),other=f.echo(f.text,'assistant');
    b.visibility='hidden';
    f.click();change(f,a,b,other);
    assert.equal(f.step('verify'),'blocked',String(change));
    assert.equal(f.send.clicks,1);
  }
});

test('照合中に要素・親・ID・文面が変わった場合は復旧しても再承認しない',()=>{
  for(const change of [
    (f,n)=>{n.remove();turn(f,'new');},
    (f,n)=>{n.attrs['data-message-id']='different';},
    (f,n)=>{n.remove();f.body.add(new Element('article')).add(n);},
    (f,n)=>{n.textContent=f.text.replace('\n',' ');},
    (f,n)=>{n.textContent+='changed';},
    (f,n)=>n.remove()
  ]){
    const f=fixture();f.click();const n=turn(f,'new');
    assert.equal(f.step('verify'),'echo');
    change(f,n);assert.equal(f.step('verify'),'blocked',String(change));
    n.textContent=f.text;assert.equal(f.step('verify'),'blocked');
    assert.equal(f.send.clicks,1);
  }
});

test('既知の送信操作でもラベル・タイトル・表示文・識別子の矛盾があれば押さない',()=>{
  for(const [key,value] of [['title','Delete'],['aria-label','Delete conversation'],['textContent','Cancel edit'],
    ['data-action','archive'],['data-testid','delete-button'],['aria-label','Unknown operation']]){
    const f=fixture();assert.equal(f.step('stage'),'staged');f.send.disabled=false;
    f.send.attrs={'data-testid':'send-button','aria-label':'Send','title':'送信','data-action':'send-message'};
    if(key==='textContent')f.send.textContent=value;else f.send.attrs[key]=value;
    assert.equal(f.step('send'),'blocked',key);assert.equal(f.send.clicks,0);
  }
});

test('一致する多言語の送信ラベルと識別子で送信操作を1回だけ行う',()=>{
  for(const label of ['送信','Send message','发送','傳送訊息','메시지 보내기','Envoyer','Enviar','Senden',
    'Invia','Verzenden','Отправить','Wyślij','Gönder','إرسال','भेजें','Kirim','ส่ง','Gửi']){
    const f=fixture();f.send.attrs={'data-testid':'composer-submit-button','aria-label':label,'title':label};
    f.send.textContent=label;f.click();
    assert.equal(f.step('send'),'blocked');assert.equal(f.send.clicks,1);
  }
});

test('照合間に元に戻された移動・本文変更も拒否し、解除後に変更監視を残さない',()=>{
  for(const move of [false,true]){
    const f=fixture(),observers=new Set();
    class MutationObserver {
      constructor(cb){this.callback=cb;this.targets=new Map();observers.add(this);}
      observe(node,options){this.targets.set(node,options);}
      disconnect(){observers.delete(this);}
    }
    const invoke=runInNewContext('('+dotPurpose.toString()+')',{
      document:f.body.parentElement,location:f.location,HTMLTextAreaElement,InputEvent,MutationObserver,
      getComputedStyle:el=>({visibility:el.visibility}),Date:{now:()=>1000},setTimeout(){},clearTimeout(){}
    });
    const step=action=>invoke(action,'job',url,action==='stage'?f.text:'',12000);
    const old=turn(f,'old');
    assert.equal(step('stage'),'staged');f.send.disabled=false;
    assert.equal(step('send'),'clicked');f.editor.value='';f.send.disabled=true;
    const fresh=turn(f,'new');
    assert.equal(step('verify'),'echo');
    for(const obs of observers){
      if(move&&obs.targets.get(f.body)?.childList)obs.callback([{removedNodes:[fresh]}]);
      if(!move&&obs.targets.get(old)?.characterData)obs.callback([{type:'characterData'}]);
    }
    assert.equal(step('verify'),'blocked');assert.equal(step('release'),'released');
    assert.equal(observers.size,0);
  }
});
