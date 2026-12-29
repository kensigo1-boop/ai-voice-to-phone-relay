import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {dotControl,voice} from '../extension/adapters.js';

// One isolated world, a synthetic DOM, simulated mutation delivery and a fake clock.
// No browser, real user data, network traffic or media.
const url='https://chatgpt.com/dots/mock';
function fixture(){
  const location={href:url},listeners=new Map(),pending=[],notices=[];
  let observer,timer,now=0;
  const emit=(type,target,props={})=>listeners.get(type)?.({type,target,isTrusted:true,...props});
  const button=(label,parentElement=null)=>({
    parentElement,attrs:{'aria-label':label},clicks:0,textContent:'',isConnected:true,
    getClientRects(){return [{}];},getAttribute(k){return this.attrs[k]??null;},
    contains(n){for(;n;n=n.parentElement)if(n===this)return true;return false;},
    click(){this.clicks++;emit('click',this,{isTrusted:false});this.after?.();}
  });
  const buttons=[button('Start call')];
  const document={
    querySelectorAll:()=>buttons,
    addEventListener(t,cb){listeners.set(t,cb);},
    removeEventListener(t,cb){if(listeners.get(t)===cb)listeners.delete(t);}
  };
  class MutationObserver {
    constructor(cb){this.cb=cb;}
    observe(root,opts){
      assert.equal(root,document);assert.ok(opts.subtree&&opts.attributeOldValue);
      assert.ok(!opts.characterDataOldValue);observer=this;
    }
    takeRecords(){return pending.splice(0);}
    disconnect(){observer=null;}
  }
  const fn=runInNewContext('('+dotControl.toString()+')',{
    document,location,MutationObserver,getComputedStyle:e=>({visibility:'visible',...e.style}),
    Date:{now:()=>now},setInterval(cb){timer=cb;return 1;},clearInterval(){timer=null;},
    chrome:{runtime:{async sendMessage(m){notices.push({...m});}}}
  });
  const step=(action,id='test:1')=>fn(action,id,url);
  const attr=(target,attributeName,value)=>{
    pending.push({type:'attributes',target,attributeName,oldValue:target.getAttribute(attributeName)});
    target.attrs[attributeName]=value;
  };
  const flush=()=>observer?.cb(observer.takeRecords());
  const expiry=()=>{now+=18001;timer?.();};
  const begin=(end=button('End call'))=>{
    assert.equal(step('start'),'started');
    buttons[0]=end;
    assert.equal(step('poll'),'active');
    return end;
  };
  return {step,attr,emit,flush,expiry,begin,button,buttons,location,notices,pending,
    released(){assert.ok(!timer&&!observer&&!listeners.size);}};
}

for(const path of ['end','timer']){
  function close(f){
    if(path==='timer')f.expiry();
    assert.equal(f.step('end'),'unknown');
    f.released();
  }
  for(const [reason,change] of Object.entries({
    '同じ通話IDのまま別ノード':(f,b)=>{f.buttons[0]=f.button('End call');f.buttons[0].attrs['data-call-id']='one';},
    '同じボタンで通話ID変更':(f,b)=>{b.attrs['data-call-id']='two';},
    '祖先のセッションID変更':(f,b)=>{b.parentElement.attrs['data-session-id']='other';},
    '同じボタンの終了→再開を一括通知前に確認':(f,b)=>{
      f.attr(b,'aria-label','Start call');f.attr(b,'aria-label','End call');
    },
    '同じ識別子に復帰':(f,b)=>{f.attr(b,'data-call-id','new');f.attr(b,'data-call-id','one');},
    '同じボタンの取り外しと再挿入':(f,b)=>{f.pending.push({type:'childList',target:{},removedNodes:[b]});},
    '終了が二つ':f=>{f.buttons.push(f.button('End call'));},
    '無効な終了ボタン':(f,b)=>{b.disabled=true;},
    '終了と別の操作の矛盾':(f,b)=>{b.attrs['data-action']='delete-chat';},
    'クリック不能':(f,b)=>{b.style={pointerEvents:'none'};}
  })){
    test(path+'：'+reason+'では別の通話を切らない',()=>{
      const f=fixture(),container=f.button(''),b=f.button('End call',container);
      b.attrs['data-call-id']='one';container.attrs['data-session-id']='original';f.begin(b);
      change(f,b);close(f);
      assert.equal(b.clicks,0);
      assert.ok(f.buttons.every(x=>x.clicks===0));
      if(path==='timer')assert.deepEqual(f.notices,[{to:'worker',type:'ownershipLost',id:'test:1'}]);
    });
  }
  test(path+'：中断のない同じ通話だけを1回終了',()=>{
    const f=fixture(),b=f.begin();
    if(path==='timer')f.expiry();
    assert.equal(f.step('end'),'ending');assert.equal(f.step('end'),'ending');
    assert.equal(b.clicks,1);
    f.attr(b,'aria-label','Start call');f.flush();
    assert.equal(f.step('end'),'idle');f.released();assert.deepEqual(f.notices,[]);
  });
}
test('同じノードの通常の通話開始と終了は許可し、他の試行による終了は拒否',()=>{
  const f=fixture(),b=f.buttons[0];
  b.after=()=>f.attr(b,'aria-label',b.clicks===1?'End call':'Start call');
  assert.equal(f.step('start'),'started');
  assert.equal(f.step('poll'),'active');
  assert.equal(f.step('end','test:2'),'unknown');
  assert.equal(f.step('end'),'ending');
  assert.equal(f.step('end'),'idle');
  assert.equal(b.clicks,2);f.released();
});
for(const type of ['pointerdown','click','keydown']){
  test('手動操作 '+type+' を検知した時点で所有を放棄して1回だけ通知',()=>{
    const f=fixture(),b=f.begin();
    f.emit(type,b);f.emit(type,b);f.expiry();f.flush();
    assert.equal(f.step('end'),'unknown');assert.equal(b.clicks,0);
    assert.deepEqual(f.notices,[{to:'worker',type:'ownershipLost',id:'test:1'}]);
    f.released();
  });
}
test('手動の開始クリックが最初の終了ボタン検出より先なら取得しない',()=>{
  const f=fixture();
  assert.equal(f.step('start'),'started');
  f.emit('click',f.buttons[0]);
  const b=f.buttons[0]=f.button('End call');
  assert.equal(f.step('poll'),'unknown');f.expiry();assert.equal(b.clicks,0);f.released();
});
test('表示が一瞬でも曖昧になったら、元のボタンが戻っても取り直さない',()=>{
  const f=fixture(),b=f.begin();
  f.buttons.length=0;f.flush();f.buttons.push(b);f.expiry();
  assert.equal(f.step('poll'),'unknown');assert.equal(f.step('end'),'unknown');assert.equal(b.clicks,0);
  assert.deepEqual(f.notices,[{to:'worker',type:'ownershipLost',id:'test:1'}]);f.released();
});
test('状態監視前の終了指示だけで未確認の通話を取得しない',()=>{
  const f=fixture();
  assert.equal(f.step('start'),'started');
  const b=f.buttons[0]=f.button('End call');
  assert.equal(f.step('end'),'unknown');assert.equal(b.clicks,0);f.released();
});
test('開始直後に開始ボタンが一時無効でも待機し、有効な終了ボタンで初めて通話を確認',()=>{
  const f=fixture(),b=f.buttons[0];
  b.after=()=>{b.disabled=true;};
  assert.equal(f.step('start'),'started');
  f.flush();assert.equal(f.step('poll'),'pending');
  assert.equal(b.clicks,1);
  b.disabled=false;b.after=null;
  f.attr(b,'aria-label','End call');f.flush();
  assert.equal(f.step('poll'),'active');assert.equal(f.step('end'),'ending');
  assert.equal(b.clicks,2);f.attr(b,'aria-label','Start call');f.flush();f.released();
});
test('会話本文や削除されたテキストにはアクセスしない',()=>{
  const f=fixture(),b=f.begin();
  let reads=0;
  const text={get textContent(){reads++;return 'End call';},getAttribute(){return null;}};
  f.emit('click',text);
  f.pending.push({type:'childList',target:{},removedNodes:[text]},
    {type:'characterData',target:text,get oldValue(){reads++;return 'End call';}});
  f.flush();
  assert.equal(reads,0);assert.equal(f.step('poll'),'active');assert.equal(b.clicks,0);
});
test('同じボタンのテキスト切替は本文を読まず変更位置だけで認識して停止する',()=>{
  const f=fixture(),b=f.begin(),text={parentElement:b};
  f.pending.push({type:'characterData',target:text});
  f.flush();
  assert.equal(f.step('end'),'unknown');assert.equal(b.clicks,0);f.released();
});
test('開始を示す属性と別のアクション名の組み合わせを拒否',()=>{
  const f=fixture(),b=f.buttons[0];
  b.attrs={'data-testid':'start-call','aria-label':'Delete conversation'};
  assert.equal(f.step('start'),'unknown');assert.equal(b.clicks,0);f.released();
});
test('同じURLでも確認した文書と試行に限定',async t=>{
  const calls=[];
  let doc='first';
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'chrome');
  t.after(()=>descriptor?Object.defineProperty(globalThis,'chrome',descriptor):delete globalThis.chrome);
  globalThis.chrome={scripting:{async executeScript(x){
    calls.push(x);return [{result:'idle',frameId:0,documentId:doc}];
  }}};
  const j={mode:'dot',url,id:'job',attempt:1,tabId:3};
  assert.equal(await voice(j,'inspect'),'idle');assert.equal(j.documentId,'first');
  assert.equal(calls[0].args[1],'job:1');
  j.attempt=2;doc='second';
  assert.equal(await voice(j,'inspect'),'moved');assert.equal(j.documentId,'first');
  assert.deepEqual(calls[1].target.documentIds,['first']);assert.equal(calls[1].args[1],'job:2');
});
