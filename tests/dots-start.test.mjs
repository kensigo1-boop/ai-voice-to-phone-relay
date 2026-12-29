import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {voiceSession} from '../extension/voice-session.js';

// Only exercise the isolated Dots control. No browser, microphone or network.
function fixture(){
  const url='https://chatgpt.com/dots/fixture',location={href:url};
  const notices=[],events={},pending=[];
  let observer,tick,now=0;
  const button=label=>({
    attrs:{'aria-label':label},textContent:'',clicks:0,
    getClientRects:()=>[{}],getAttribute(k){return this.attrs[k]??null;},
    matches:()=>true,click(){this.clicks++;this.after?.();}
  });
  const start=button('通話を開始'),end=button('通話を終了'),buttons=[start];
  const document={
    querySelectorAll:()=>buttons,addEventListener(k,fn){events[k]=fn;},removeEventListener(k){delete events[k];}
  };
  class MutationObserver {
    constructor(fn){this.fn=fn;}
    observe(){observer=this;}
    takeRecords(){return pending.splice(0);}
    disconnect(){observer=null;}
  }
  const run=runInNewContext('('+voiceSession.toString()+')',{
    location,document,MutationObserver,getComputedStyle:el=>({visibility:'visible',...el.style}),
    Date:{now:()=>now},setInterval(fn){tick=fn;return 1;},clearInterval(){tick=null;},
    chrome:{runtime:{async sendMessage(m){notices.push({...m});}}}
  });
  const step=(action,details=true)=>{
    const result=run(action,'job:1',url,null,details);
    return details?{...result}:result;
  };
  function remove(...removedNodes){pending.push({type:'childList',target:document,removedNodes});}
  function lost(reason){
    assert.deepEqual(step('poll'),{state:'unknown',reason});
    assert.equal(step('end',false),'unknown');
    assert.deepEqual(notices,[{to:'worker',type:'ownershipLost',id:'job:1',reason}]);
    assert.equal(end.clicks,0);
    assert.ok(!observer&&!tick);
  }
  return {step,start,end,buttons,button,events,remove,lost,pending,notices,
    flush:()=>observer?.fn(observer.takeRecords()),expire(){now+=18001;tick?.();}};
}

// Dedicated Chrome on 2026-12-28: the original Start toggled disabled
// and aria-pressed in place. A separate End appeared in the same update.
function livePair(reverse=false){
  const f=fixture();
  f.start.tagName='BUTTON';f.start.attrs['aria-pressed']='false';
  assert.equal(f.step('start').state,'started');
  f.start.disabled=true;f.start.attrs.disabled='';f.start.attrs['aria-pressed']='true';
  for(const [attributeName,oldValue] of [['disabled',null],['aria-pressed','false']])
    f.pending.push({type:'attributes',target:f.start,attributeName,oldValue});
  if(reverse)f.buttons.unshift(f.end);else f.buttons.push(f.end);
  f.flush();
  return f;
}
test('Dots 実機の押下済み・無効な開始ボタンと独立した終了ボタンを同じ通話として追跡',()=>{
  for(const reverse of [true,false]){
    const f=livePair(reverse);
    assert.equal(f.step('poll').state,'active');
    assert.equal(f.step('poll').state,'active');
    assert.equal(f.step('end').state,'ending');
    f.buttons.splice(0,2,f.start);f.start.disabled=false;f.start.attrs['aria-pressed']='false';
    f.remove(f.end);f.flush();
    assert.equal(f.step('end').state,'idle');
    assert.equal(f.end.clicks,1);assert.equal(f.start.clicks,1);
    assert.deepEqual(f.notices,[]);
  }
});
test('Dots 無効な開始ボタンでも別要素・再有効化・終了候補の追加や交換なら操作しない',()=>{
  for(const change of [
    f=>f.buttons.push(f.button('通話を終了')),
    f=>{f.buttons[1]=f.button('通話を終了');},
    f=>{f.buttons[0]={...f.start};},
    f=>{f.start.disabled=false;},
    f=>{f.start.attrs['aria-pressed']='false';},
    f=>{f.pending.push({type:'attributes',target:f.start,attributeName:'aria-pressed',oldValue:'true'});},
    f=>{f.start.attrs['data-call-id']='replacement';},
    f=>{f.buttons.splice(0,1);f.remove(f.start);}
  ]){
    const f=livePair();
    assert.equal(f.step('poll').state,'active');change(f);f.flush();
    assert.equal(f.step('end').state,'unknown');
    assert.equal(f.end.clicks,0);assert.equal(f.start.clicks,1);
  }
});
test('Dots 起動と同時に無効な送信ボタンや別の操作が消えても、終了ボタンの確認まで待つ',()=>{
  const f=fixture(),send=f.button('送信'),extra=f.button('');
  send.disabled=true;
  extra.textContent='追加';
  f.buttons.push(send,extra);
  f.start.after=()=>{
    f.buttons.splice(0);
    Object.defineProperty(extra,'textContent',{get(){assert.fail('detached text');}});
    f.remove(f.start,send,extra);
  };
  assert.deepEqual(f.step('start'),{state:'started',reason:''});
  assert.deepEqual(f.step('poll'),{state:'pending',reason:''});
  f.end.disabled=true;f.end.attrs.disabled='';
  f.buttons.push(f.end);f.flush();
  assert.equal(f.step('poll').state,'pending');
  assert.equal(f.end.clicks,0);
  f.end.disabled=false;delete f.end.attrs.disabled;
  f.pending.push({type:'attributes',target:f.end,attributeName:'disabled',oldValue:''});
  f.flush();
  assert.deepEqual(f.step('poll'),{state:'active',reason:''});
  assert.equal(f.step('end').state,'ending');
  assert.equal(f.step('end').state,'ending');
  assert.equal(f.start.clicks,1);assert.equal(f.end.clicks,1);
});

test('Dots 初期表示でだけ無効な終了ボタンでも、入れ替え・別セッション・手動操作・期限切れを拒否',()=>{
  for(const [reason,change] of Object.entries({
    replaced:f=>{f.buttons[0]=f.button('End call');},
    session:f=>{f.end.attrs['data-call-id']='changed';},
    manual:f=>f.events.pointerdown({type:'pointerdown',target:f.end,isTrusted:true}),
    'start-timeout':f=>f.expire()
  })){
    const f=fixture();
    assert.equal(f.step('start').state,'started');
    f.end.attrs['aria-disabled']='true';
    f.buttons[0]=f.end;f.flush();
    assert.equal(f.step('poll').state,'pending');
    change(f);delete f.end.attrs['aria-disabled'];f.flush();f.expire();
    f.lost(reason);
    assert.equal(f.buttons[0].clicks,0);
  }
});

test('Dots 最初の監視前に別の終了ボタンが消えたら、同じ部分ツリーに開始ボタンがあっても中断',()=>{
  const f=fixture(),old=f.button('End call');
  Object.defineProperty(old,'textContent',{get(){assert.fail('detached text');}});
  f.start.after=()=>{
    f.buttons[0]=f.end;
    f.remove({contains:el=>el===f.start,querySelectorAll:()=>[f.start,old]});
  };
  assert.deepEqual(f.step('start'),{state:'unknown',reason:'transition'});
  f.lost('transition');
});

test('Dots 内容を差し替えた直後に消えた無印の操作は、以前の判定を使い回さない',()=>{
  const f=fixture(),extra=f.button('');
  extra.textContent='追加';extra.closest=selector=>selector.startsWith('button')?extra:null;
  f.buttons.push(extra);
  f.start.after=()=>{
    f.buttons.splice(0,2,f.end);
    f.pending.push({type:'childList',target:extra,removedNodes:[]});
    f.remove(extra);
  };
  assert.deepEqual(f.step('start'),{state:'unknown',reason:'transition'});
  f.lost('transition');
});

test('Dots 矛盾したボタン名や例外の内容を診断に含めず、旧形式の文字列にも対応',()=>{
  const f=fixture();
  f.start.attrs['data-action']='unexpected-page-value';
  assert.deepEqual(f.step('inspect'),{state:'unknown',reason:'conflict'});
  assert.equal(f.step('inspect',false),'unknown');
  delete f.start.attrs['data-action'];
  assert.equal(f.step('start').state,'started');
  f.buttons[0]=f.end;
  f.end.getAttribute=()=>{throw Error('unexpected-page-value');};
  f.flush();f.lost('exception');
});
