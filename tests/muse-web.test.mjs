import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {voiceSession} from '../extension/voice-session.js';
import {museWeb} from '../extension/muse-web.js';

// Recreate executeScript serialization with a local document and a fake clock.
// End-button identifiers remain candidates until a real, user-started call.
const url='https://muse.ai/';
function fixture(en=false,modern=false,floating=false,primary=false){
  const location={href:url},listeners=new Map(),pending=[],notices=[];
  const makeHeader=()=>({
    isConnected:true,
    getAttribute:k=>k==='data-testid'?'hatch-chat-trailing-controls':null,
    contains(el){return el===this||el?.parentElement===this;}
  });
  const rows=[{innerText:en?' Main Chat ':'メインチャット'}],logs=[{}],header=makeHeader();
  let timer,now=0,modal=false;
  const emit=(type,target,isTrusted=true)=>listeners.get(type)?.({type,target,isTrusted});
  function button(tag='voice_start_call',name=en?'Call':'通話',parentElement=header){
    return {
      parentElement,attrs:{'data-pel-click':tag,'aria-label':name},textContent:name,clicks:0,isConnected:true,
      getAttribute(k){return this.attrs[k]??null;},getClientRects(){return [{}];},
      matches(s){return s==='button';},
      closest(s){
        if(s==='button')return this;
        if(s==='[data-testid="hatch-chat-trailing-controls"]')return this.parentElement?.getAttribute?.('data-testid')==='hatch-chat-trailing-controls'?this.parentElement:null;
        return this.region&&s.split(',').includes(this.region)?this:null;
      },
      click(){this.clicks++;emit('click',this,false);}
    };
  }
  const start=button(),buttons=[start];
  const pane={contains:el=>!el.outside};
  const panels=[],pills=[];
  const shell={isConnected:true,contains:el=>el===pane||el===bounds&&!el.outside};
  const bounds={contains:el=>panels.includes(el)};
  const bar={contains:el=>el?.floating===true};
  if(floating)pane.closest=s=>s==='[data-hatch-full-page-shell="true"]'?shell:null;
  function makeFloating(){
    const panel={contains:el=>pills.includes(el),closest:s=>s==='[data-hatch-voice-control-bounds="true"]'?bounds:null};
    const pill={contains:el=>el===bar};
    const b=button('voice_end_call','通話を終了',null);
    b.outside=true;b.floating=true;
    const originalClosest=b.closest;
    b.closest=function(s){
      if(s==='[data-testid="voice-video-controls"][data-video-control="true"]')return bar;
      if(s==='[data-hatch-voice-call-control="true"]')return panel;
      if(s==='[data-hatch-voice-call-pill="true"]')return pill;
      return originalClosest.call(this,s);
    };
    panels.push(panel);pills.push(pill);return b;
  }
  const route={getAttribute:k=>k==='data-hatch-route-key'?'main':null,contains:el=>logs.includes(el),
    closest:s=>s==='[data-hatch-chat-content="true"]'?pane:null};
  const marker={attrs:{'data-hatch-link-entry-point':JSON.stringify({entry_point:'chat',screen:'main_chat',is_primary_thread:true})},getAttribute(k){return this.attrs[k]??null;},contains(el){return logs.includes(el)||buttons.includes(el)&&!el.outside;}};
  const markers=primary?[marker]:[];
  route.querySelectorAll=s=>s==='[data-hatch-link-entry-point]'?markers:[];
  if(modern){
    rows[0].textContent=rows[0].innerText;rows[0].innerText='';
    logs[0]={getClientRects:()=>[{}],closest:()=>null};
  }
  // Modern End may live outside the header in the same pane. A legacy
  // document has no pane, so its positive example stays in the Start header.
  const end=()=>button(en?'voice_hang_up':'voice_end_call',en?'Hang up':'通話を終了',modern?null:header);
  const document={
    querySelectorAll(s){
      if(s==='button')return buttons;
      if(s==='[data-hatch-voice-call-control="true"]')return panels;
      if(s==='[data-hatch-voice-call-pill="true"]')return pills;
      if(s==='[data-hatch-route-key]')return modern?[route]:[];
      if(s==='[data-testid="hatch-thread-row"][aria-current="page"]')return rows;
      if(s==='#hatch-chat-scroll [data-hatch-chat-column][role="log"]')return logs;
      throw Error('Unexpected selector '+s);
    },
    querySelector(s){assert.equal(s,'[aria-modal="true"],dialog[open]');return modal;},
    addEventListener(t,cb){listeners.set(t,cb);},removeEventListener(t){listeners.delete(t);}
  };
  class MutationObserver{
    observe(root,opts){assert.equal(root,document);assert.ok(opts.attributeFilter.includes('data-pel-click'));}
    takeRecords(){return pending.splice(0);}
    disconnect(){}
  }
  const run=runInNewContext('('+voiceSession.toString()+')',{
    document,location,MutationObserver,Date:{now:()=>now},getComputedStyle:()=>({visibility:'visible'}),
    setInterval(fn){timer=fn;return 1;},clearInterval(){timer=null;},
    chrome:{runtime:{async sendMessage(msg){notices.push({...msg});}}}
  });
  const step=(action,id='job:1',expected=url,details=false)=>run(action,id,expected,structuredClone(museWeb.rules),details);
  function begin(){
    assert.equal(step('start'),'started');
    assert.equal(start.clicks,1);
    buttons[0]=end();
    assert.equal(step('poll'),'active');
    return buttons[0];
  }
  return {step,begin,start,end,button,buttons,rows,route,logs,header,makeHeader,location,emit,pending,notices,makeFloating,panels,pills,bounds,shell,marker,markers,
    showModal(){modal=true;},expire(){now+=18001;timer?.();},unwatched(){return !timer&&!listeners.size;}};
}

test('Muse probe reports idle or active without clicking or adopting an existing call',()=>{
  assert.equal(museWeb.control,voiceSession);
  const f=fixture();
  assert.deepEqual({...f.step('probe')},{voiceReady:true,activeCall:false,endReady:false});
  f.buttons[0]=f.end();
  assert.deepEqual({...f.step('probe')},{voiceReady:false,activeCall:true,endReady:true});
  for(const op of ['inspect','start','poll','end'])assert.equal(f.step(op),'unknown');
  f.expire();
  assert.ok(f.unwatched());assert.equal(f.start.clicks+f.buttons[0].clicks,0);
});

test('Muse JA/EN permits one header Start and only the observed End for this attempt',()=>{
  for(const en of [false,true]){
    const f=fixture(en);
    for(const region of ['[data-message-item]','[data-hatch-composer-root]','#hatch-chat-scroll']){
      const decoy=f.end();decoy.region=region;f.buttons.push(decoy);
    }
    assert.equal(f.step('inspect'),'idle');
    const b=f.begin();
    assert.equal(f.step('end','job:2'),'unknown');assert.equal(b.clicks,0);
    assert.equal(f.step('end'),'ending');assert.equal(f.step('end'),'ending');
    assert.equal(b.clicks,1);assert.ok(f.buttons.slice(1).every(node=>node.clicks===0));
    f.buttons[0]=f.button();assert.equal(f.step('poll'),'idle');assert.ok(f.unwatched());
  }
});

test('Muse requires exact URL, main thread, single log, header, action and consistent labels',()=>{
  for(const change of [f=>f.rows[0].innerText='別のチャット',f=>f.rows.push({...f.rows[0]}),f=>f.logs.push({}),
      f=>f.showModal(),f=>f.start.parentElement=null,f=>f.buttons.push(f.button()),f=>f.start.disabled=true,
      f=>delete f.start.attrs['data-pel-click'],f=>f.start.attrs['data-testid']='end-call',
      f=>f.start.attrs['aria-label']='通話を終了',f=>f.start.attrs.title='Cancel',f=>f.start.textContent='通話を開始しない',
      f=>f.start.attrs['aria-labelledby']='unknown',f=>f.start.attrs['aria-haspopup']='true']){
    const f=fixture();change(f);
    assert.equal(f.step('probe').voiceReady,false,String(change));
    assert.equal(f.step('start'),'unknown');assert.ok(f.buttons.every(b=>b.clicks===0));
  }
  const f=fixture();f.location.href+='?thread=main';
  assert.equal(f.step('probe'),'moved');assert.equal(f.step('start','job:1',f.location.href),'moved');
  assert.equal(f.start.clicks,0);
});

// Each case presents a single valid-looking End. It must never be adopted,
// or clicked even if the change happens after the first successful poll.
for(const [issue,change] of [
  ['unrelated End outside the header',f=>f.buttons[0].parentElement=null],
  ['different header with identical attributes',f=>f.buttons[0].parentElement=f.makeHeader()],
  ['replaced transcript',f=>f.logs[0]={...f.logs[0]}],
  ['removed and restored transcript',f=>f.pending.push({type:'childList',removedNodes:[f.logs[0]]})],
  ['removed and restored Start header',f=>f.pending.push({type:'childList',removedNodes:[f.header]})]
]){
  test('Muse legacy refuses '+issue+' before and after binding, including watchdog expiry',()=>{
    for(const bound of [false,true])for(const timeout of [false,true]){
      const f=fixture();
      assert.equal(f.step('start'),'started');
      const end=f.buttons[0]=f.end();
      if(bound)assert.equal(f.step('poll'),'active');
      change(f);
      if(timeout)f.expire();
      else assert.equal(f.step(bound?'end':'poll'),'unknown');
      assert.equal(f.step('end'),'unknown');
      assert.equal(end.clicks,0);
      assert.ok(f.unwatched());
      if(timeout)assert.deepEqual(f.notices,[{to:'worker',type:'ownershipLost',id:'job:1'}]);
      // Restoring the old layout cannot revive the lost job.
      end.parentElement=f.header;
      assert.equal(f.step('poll'),'unknown');
      assert.equal(f.step('end'),'unknown');
      f.expire();
      assert.equal(end.clicks,0);
    }
  });
}

test('Muse modern permits End in the same pane outside the Start header',()=>{
  const f=fixture(false,true),end=f.begin();
  assert.equal(end.parentElement,null);
  assert.equal(f.step('end'),'ending');
  assert.equal(end.clicks,1);
  f.buttons[0]=f.button();
  assert.equal(f.step('poll'),'idle');
  assert.ok(f.unwatched());
});

test('Muse pins the selected row, route, transcript and pane before adopting or clicking End',()=>{
  for(const change of [
    f=>f.buttons[0].outside=true,
    f=>f.rows.splice(0),
    f=>f.logs[0]={...f.logs[0]},
    f=>f.pending.push({type:'attributes',target:f.route,attributeName:'data-hatch-route-key',oldValue:'other'}),
    f=>f.pending.push({type:'attributes',target:f.rows[0],attributeName:'aria-current',oldValue:'page'}),
    f=>f.pending.push({type:'childList',removedNodes:[f.logs[0]]})
  ])for(const before of [true,false]){
    const f=fixture(false,true);
    assert.equal(f.step('start'),'started');
    const end=f.buttons[0]=f.end();
    if(!before)assert.equal(f.step('poll'),'active');
    change(f);
    assert.equal(f.step(before?'poll':'end'),'unknown',String(change));
    f.expire();assert.equal(end.clicks,0);
    assert.equal(f.step('end'),'unknown');
  }
});
test('Muse rejects conflicting, unknown or ambiguous End controls without adopting them',()=>{
  for(const change of [(f,b)=>b.attrs['data-action']='start-call',(f,b)=>b.attrs['data-pel-click']='voice_new_end_call',
      (f,b)=>b.attrs.title='Delete',(f,b)=>b.textContent='End call recording',(f,b)=>delete b.attrs['aria-label'],
      (f,b)=>b.disabled=true,f=>f.buttons.push(f.end())]){
    const f=fixture();assert.equal(f.step('start'),'started');
    const b=f.buttons[0]=f.end();change(f,b);
    assert.equal(f.step('probe').endReady,false,String(change));
    assert.equal(f.step('poll'),'unknown');assert.equal(f.step('end'),'unknown');
    f.expire();assert.ok(f.buttons.every(node=>node.clicks===0));
  }
});

test('A removed Muse call container before the first poll invalidates its replacement',()=>{
  const f=fixture();
  assert.equal(f.step('start'),'started');
  f.pending.push({type:'childList',removedNodes:[{
    querySelector:s=>s==='button[data-pel-click="voice_end_call"]'?{}:null
  }]});
  const replacement=f.buttons[0]=f.end();
  assert.equal(f.step('poll'),'unknown');
  assert.equal(f.step('end'),'unknown');
  f.expire();assert.equal(replacement.clicks,0);
});
test('Muse never ends a replacement call on cancellation or watchdog expiry',()=>{
  for(const timeout of [false,true])for(const change of [f=>f.buttons[0]=f.end(),f=>f.rows[0]={...f.rows[0]},
      f=>f.rows[0].innerText='Other',f=>f.emit('pointerdown',f.buttons[0]),
      f=>f.pending.push({type:'attributes',target:f.buttons[0],attributeName:'data-pel-click',oldValue:'voice_start_call'}),
      f=>f.pending.push({type:'childList',target:{},removedNodes:[f.buttons[0]]})]){
    const f=fixture(),original=f.begin();change(f);
    if(timeout)f.expire();
    assert.equal(f.step('end'),'unknown',String(change));assert.ok(f.unwatched());
    assert.equal(original.clicks+f.buttons[0].clicks,0);
    if(timeout)assert.deepEqual(f.notices,[{to:'worker',type:'ownershipLost',id:'job:1'}]);
  }
  const f=fixture(),b=f.begin();
  f.expire();assert.equal(b.clicks,1);assert.equal(f.step('end'),'ending');assert.equal(b.clicks,1);
});

test('Observed Muse floating video panel: sidebar disappears after Start, same main chat remains, End is pinned',()=>{
  const f=fixture(false,true,true);
  assert.equal(f.step('start'),'started');
  const row=f.rows.pop();row.isConnected=false;
  f.pending.push({type:'childList',removedNodes:[row]});
  f.buttons.splice(0);
  assert.equal(f.step('poll'),'pending');
  const end=f.makeFloating();f.buttons.push(end);
  assert.equal(f.step('poll'),'active');
  assert.equal(f.step('end'),'ending');assert.equal(end.clicks,1);
  f.buttons[0]=f.button(); f.panels.splice(0); f.pills.splice(0);
  assert.equal(f.step('poll'),'idle');
});
test('A pre-existing floating call panel is never adopted',()=>{
  const f=fixture(false,true,true);
  f.makeFloating();
  assert.equal(f.step('start'),'unknown');assert.equal(f.start.clicks,0);
});
test('Floating End requires original chat identity, unique panel and same shell',()=>{
  for(const change of [f=>f.logs[0]={...f.logs[0]},f=>f.rows.push({innerText:'Other chat'}),
    f=>f.bounds.outside=true,f=>f.panels.push({}),f=>f.pills.push({}),
    f=>f.pending.push({type:'childList',removedNodes:[f.logs[0]]})]){
    const f=fixture(false,true,true);assert.equal(f.step('start'),'started');
    const row=f.rows.pop();row.isConnected=false;const end=f.makeFloating();f.buttons[0]=end;
    change(f);assert.equal(f.step('poll'),'unknown');assert.equal(f.step('end'),'unknown');assert.equal(end.clicks,0);
  }
});
test('Closed sidebar alone never authorizes an unrelated End or an unselected initial Start',()=>{
  const f=fixture(false,true,true); const row=f.rows.pop();row.isConnected=false;
  assert.equal(f.step('start'),'unknown');assert.equal(f.start.clicks,0);
  const g=fixture(false,true,true);assert.equal(g.step('start'),'started');
  const r=g.rows.pop();r.isConnected=false;const end=g.end();g.buttons[0]=end;end.outside=true;
  assert.equal(g.step('poll'),'unknown');assert.equal(end.clicks,0);
});
test('Floating panel replacement after successful start is never ended',()=>{
  const f=fixture(false,true,true);assert.equal(f.step('start'),'started');
  const r=f.rows.pop();r.isConnected=false;const end=f.makeFloating();f.buttons[0]=end;
  assert.equal(f.step('poll'),'active');f.panels.splice(0);f.pills.splice(0);
  const replacement=f.makeFloating();f.buttons[0]=replacement;
  assert.equal(f.step('end'),'unknown');assert.equal(end.clicks+replacement.clicks,0);
});

test('Muse can start with a closed sidebar only with a unique positive Main Chat marker',()=>{
  const f=fixture(false,true,true,true);f.rows.splice(0);
  assert.equal(f.step('probe').voiceReady,true);
  assert.equal(f.step('start'),'started');const b=f.makeFloating();f.buttons[0]=b;
  assert.equal(f.step('poll'),'active');assert.equal(f.step('end'),'ending');assert.equal(b.clicks,1);
});
test('Closed sidebar fails on missing, duplicated, non-main or changed route marker',()=>{
  for(const change of [f=>f.markers.splice(0),f=>f.markers.push({...f.marker}),f=>f.marker.attrs['data-hatch-link-entry-point']='{"entry_point":"chat","screen":"side_chat","is_primary_thread":false}',f=>f.route.getAttribute=()=> 'side']){
    const f=fixture(false,true,true,true);f.rows.splice(0);change(f);
    assert.equal(f.step('start'),'unknown');assert.equal(f.start.clicks,0);
  }
  const g=fixture(false,true,true,true);g.rows.splice(0);assert.equal(g.step('start'),'started');
  const end=g.makeFloating();g.buttons[0]=end;g.markers[0]={...g.marker};
  assert.equal(g.step('poll'),'unknown');assert.equal(end.clicks,0);
});

test('Muse detailed diagnosis preserves refusal when the primary marker changes',()=>{
  const f=fixture(false,true,true,true);
  assert.equal(f.step('probe','job:1',url,true).voiceReady,true);
  assert.equal(f.step('start','job:1',url,true).state,'started');
  const end=f.makeFloating();f.buttons[0]=end;f.markers[0]={...f.marker};
  const result=f.step('poll','job:1',url,true);
  assert.equal(result.state,'unknown');assert.equal(result.reason,'muse-marker');
  assert.equal(f.step('end','job:1',url,true).state,'unknown');assert.equal(end.clicks,0);
});
test('Muse watchdog emits only fixed diagnostic code on lost transcript',()=>{
  const f=fixture(false,true,true,true);
  assert.equal(f.step('start','job:1',url,true).state,'started');
  const end=f.makeFloating();f.buttons[0]=end;f.logs[0]={...f.logs[0]};
  f.expire();assert.equal(f.notices[0].reason,'muse-log');assert.equal(end.clicks,0);
});
test('Muse modern waits for its exact Start to finish animating before accepting a verified End',()=>{
  const f=fixture(false,true,true,true);
  assert.equal(f.step('start'),'started');
  f.start.attrs['aria-label']='接続中';f.start.disabled=true;
  assert.equal(f.step('poll'),'pending');
  const end=f.makeFloating();f.buttons.push(end);
  assert.equal(f.step('poll'),'active');assert.equal(f.start.clicks,1);
  assert.equal(f.step('end'),'ending');assert.equal(end.clicks,1);
});
test('Muse waits for the exact new End in the observed panel to acquire a valid label',()=>{
  const f=fixture(false,true,true,true);
  assert.equal(f.step('start'),'started');
  const end=f.makeFloating();f.buttons[0]=end;
  end.attrs['aria-label']='接続中';end.textContent='接続中';
  assert.equal(f.step('poll'),'pending');assert.equal(end.clicks,0);
  end.attrs['aria-label']='通話を終了';end.textContent='通話を終了';
  assert.equal(f.step('poll'),'active');assert.equal(f.step('end'),'ending');assert.equal(end.clicks,1);
});
test('Muse never ends a replacement or unrelated unverified control during startup',()=>{
  const f=fixture(false,true,true,true);assert.equal(f.step('start'),'started');
  const end=f.makeFloating();f.buttons[0]=end;end.attrs['aria-label']='接続中';
  assert.equal(f.step('poll'),'pending');f.panels.splice(0);f.pills.splice(0);
  const replacement=f.makeFloating();f.buttons[0]=replacement;
  assert.equal(f.step('poll'),'unknown');assert.equal(f.step('end'),'unknown');assert.equal(replacement.clicks,0);
  const g=fixture(false,true,true,true);assert.equal(g.step('start'),'started');
  const unrelated=g.end(); unrelated.outside=true;unrelated.attrs['aria-label']='接続中';
  g.buttons[0]=unrelated;assert.equal(g.step('poll'),'unknown');assert.equal(unrelated.clicks,0);
});