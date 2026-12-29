import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {dotPurpose} from '../extension/dot-purpose.js';

// Only local metadata. Reading a previous turn or textarea body, dispatching
// input or clicking a control will fail this preflight fixture.
class Node extends EventTarget {
  constructor(tag,attrs={},parent=null){
    super();
    this.tagName=tag.toUpperCase();this.attrs=attrs;this.parentElement=parent;
    this.childNodes=[];this.isConnected=true;this.nodeType=1;
  }
  add(tag,attrs){const node=new Node(tag,attrs,this);this.childNodes.push(node);return node;}
  get children(){return this.childNodes.filter(n=>n.nodeType===1);}
  get firstElementChild(){return this.children[0];}
  get firstChild(){return this.childNodes[0];}
  get parentNode(){return this.parentElement;}
  get textContent(){return this.childNodes.map(n=>n.data??n.textContent).join('');}
  set textContent(data){this.replaceChildren({nodeType:3,length:data.length,data});}
  replaceChildren(...nodes){
    for(const child of this.childNodes)child.parentElement=null;
    this.childNodes=nodes;
    for(const child of nodes)child.parentElement=this;
  }
  createTextNode(data){return {nodeType:3,length:data.length,data};}
  createElement(tag){return new Node(tag);}
  get id(){return this.attrs.id;}
  getAttribute(name){return this.attrs[name]??null;}
  getClientRects(){return [{}];}
  get value(){assert.fail('draft body');}
  get innerText(){assert.fail('turn text');}
  matches(list){
    return list.split(',').some(s=>{
      const match=/^([\w-]+)?(?:\[([\w-]+)(?:(\*?=)"([^"]*)")?\])?$/.exec(s);
      assert.ok(match,s);
      const [,tag,key,op,val]=match;
      if(tag&&tag.toUpperCase()!==this.tagName)return false;
      if(!key)return true;
      const attr=this.getAttribute(key);
      return attr!==null&&(!op||(op==='*='?attr.includes(val):attr===val));
    });
  }
  contains(el){return !!el&&(el===this||this.contains(el.parentElement));}
  closest(s){return this.matches(s)?this:this.parentElement?.closest(s);}
  querySelectorAll(s){return this.children.flatMap(el=>[...(el.matches(s)?[el]:[]),...el.querySelectorAll(s)]);}
  querySelector(s){return this.querySelectorAll(s)[0];}
}

function fixture(rich=false,articles=false){
  const document=new Node('html'),main=document.add('main'),form=main.add('form');
  if(!articles){
    const old=main.add('div',{'data-message-author-role':'user','data-message-id':'before'});
    Object.defineProperty(old,'textContent',{get(){assert.fail('history body');}});
  }
  const editor=rich?form.add('div',{id:'prompt-textarea',contenteditable:'true'}):form.add('textarea',{placeholder:'Message'});
  const p=rich&&editor.add('p'),br=rich&&p.add('br');
  if(rich)Object.defineProperty(editor,'innerText',{get(){
    return p.childNodes.map(n=>n.data??(n.tagName==='BR'?'\n':n.textContent)).join('');
  }});
  editor.textLength=0;
  const send=form.add('button',{'aria-label':'送信'});
  send.disabled=true;
  const location={href:'https://chatgpt.com/dots/fixture'};
  const invoke=runInNewContext('('+dotPurpose.toString()+')',{
    location,document,Date:{now:()=>1},getComputedStyle:()=>({visibility:'visible'}),
    ...(rich&&{InputEvent:Event,setTimeout(){},clearTimeout(){}})
  });
  const text=articles?'Request\n[0123456789abcdef0123]\nWake me up':'fixture';
  return {main,form,editor,send,p,br,text,step:action=>invoke(action,'job',location.href,text,100)};
}

test('Dots diagnosis shares the same read-only checks as inspect and stage',()=>{
  for(const [reason,change] of [
    ['empty',()=>{}],
    ['dialog-open',f=>f.main.add('dialog',{open:''})],
    ['generating',f=>f.form.add('button',{'data-testid':'stop-button'})],
    ['editor-missing',f=>{f.editor.readOnly=true;}],
    ['editor-ambiguous',f=>f.form.add('textarea',{placeholder:'Message'})],
    ['editor-not-empty',f=>{f.editor.textLength=1;}],
    ['composer-extra',f=>f.form.add('div',{'data-upload-id':'file'})],
    ['send-missing',f=>{f.send.attrs['aria-label']='unknown';}],
    ['send-ambiguous',f=>f.form.add('button',{'aria-label':'Send'})],
    ['send-conflict',f=>{f.send.attrs['data-action']='delete';}],
    ['send-enabled',f=>{f.send.disabled=false;}],
    ['history-ambiguous',f=>f.main.add('div',{'data-message-author-role':'user','data-message-id':'before'})]
  ]){
    const f=fixture();change(f);
    assert.equal(f.step('diagnose'),reason);
    assert.equal(f.step('inspect'),reason==='empty'?'empty':'blocked',reason);
    if(reason!=='empty')assert.equal(f.step('stage'),'blocked',reason);
  }
});

test('Dots allows just one plain empty paragraph, restores the same break and protects edits',()=>{
  const f=fixture(true);
  assert.equal(f.step('diagnose'),'empty');assert.equal(f.step('inspect'),'empty');
  assert.equal(f.p.firstChild,f.br);
  assert.equal(f.step('stage'),'staged');assert.equal(f.p.textContent,'fixture');
  assert.equal(f.step('diagnose'),'draft-active');
  assert.equal(f.step('release'),'released');assert.equal(f.p.firstChild,f.br);
  for(const change of [
    f=>f.p.add('img'),f=>f.editor.add('p'),f=>f.p.attrs.contenteditable='false',
    f=>f.editor.childNodes.push({nodeType:3,length:1,data:' '}),
    f=>f.p.childNodes.push({nodeType:3,length:1,data:' '})
  ]){
    const g=fixture(true);change(g);
    assert.equal(g.step('diagnose'),'editor-not-empty');
    assert.equal(g.step('stage'),'blocked');assert.equal(g.p.firstChild,g.br);
  }
  for(const edit of [f=>{f.p.add('img');},f=>f.editor.dispatchEvent(new Event('input'))]){
    const g=fixture(true);assert.equal(g.step('stage'),'staged');edit(g);g.send.disabled=false;
    assert.equal(g.step('send'),'blocked');
    assert.equal(g.step('release'),'released');assert.equal(g.p.textContent,'fixture');
  }
  let clicks=0;
  f.send.click=()=>{clicks++;};
  assert.equal(f.step('stage'),'staged');f.send.disabled=false;
  assert.equal(f.step('send'),'clicked');assert.equal(f.step('send'),'blocked');assert.equal(clicks,1);
});

test('Dots article echo requires a new own post, its linked heading, inner ID and exact body',()=>{
  for(const change of ['ok','assistant','stale-id','stale-body','mismatched-label','mismatched-id','duplicate-body','replayed-reference']){
    const f=fixture(true,true);
    const thread=f.main.add('div',{role:'group','aria-label':'会話'}).add('div',{'data-keyboard-replies':''});
    function post(id,author='あなた'){
      const article=thread.add('article',{'data-message-id':id,'data-dot-quote-author':author,'aria-labelledby':'head'+id});
      const inner=article.add('div').add('div',{'data-message-id':id});
      const h=inner.add('h4',{id:'head'+id,'data-markdown-copy':''});
      h.add('span').textContent=author;
      const body=inner.add('div').add('div',{'data-dot-selectable-message':'true'});
      article.add('time');
      return {article,h,inner,body};
    }
    const old=post('1');
    Object.defineProperty(old.body,'textContent',{get(){assert.fail('old body');}});
    assert.equal(f.step('diagnose'),'empty');
    assert.equal(f.step('stage'),'staged');
    assert.equal(f.editor.innerText,f.text);
    assert.equal(f.p.children.length,2);
    f.send.disabled=false;f.send.click=()=>{};
    assert.equal(f.step('send'),'clicked');f.send.disabled=true;
    f.p.replaceChildren(f.br);
    assert.equal(f.step('verify'),'pending');
    const fresh=post(change==='stale-id'?'1':'2',change==='assistant'?'Assistant':'あなた');
    if(change==='stale-body')fresh.body.parentElement.replaceChildren(old.body);
    if(change==='mismatched-id')fresh.inner.attrs['data-message-id']='3';
    if(change==='mismatched-label')fresh.h.textContent='Assistant';
    if(change==='duplicate-body')fresh.inner.add('div',{'data-dot-selectable-message':'true'});
    if(change!=='assistant')Object.defineProperty(fresh.body,'innerText',{
      value:change==='replayed-reference'?f.text.replace('0123','4321'):f.text
    });
    const expected=change==='ok'?'echo':change==='assistant'?'pending':'blocked';
    assert.equal(f.step('verify'),expected,change);
    assert.equal(f.step('verify'),expected,change);
  }
});
