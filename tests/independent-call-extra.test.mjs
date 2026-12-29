import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {dotControl} from '../extension/adapters.js';

function fixture() {
  const location={href:'https://chatgpt.com/dots/fixture'};
  const buttons=[];
  let watchdog=null;
  const fn=runInNewContext('('+dotControl.toString()+')',{
    location,document:{querySelectorAll:()=>buttons},
    getComputedStyle:()=>({visibility:'visible'}),
    setInterval(cb){watchdog=cb;return 1;},clearInterval(){watchdog=null;}
  });
  const make=(attrs,text='')=>({
    textContent:text,attrs,clicks:0,
    getAttribute(k){return this.attrs[k]??null;},getClientRects(){return [{}];},
    closest(){return this.inMessage?{}:null;},
    click(){this.clicks++;}
  });
  const step=(action,id='this',url=location.href)=>fn(action,id,url);
  return {buttons,make,step,watching:()=>!!watchdog};
}
test('ボタンの表示言語に依存しない動作識別子でも、自分で開始した通話だけを終了',()=>{
  const f=fixture();
  const button=f.make({'data-testid':'start-voice-call','aria-label':'Anrufen'});
  f.buttons.push(button);
  assert.equal(f.step('inspect'),'idle');
  assert.equal(f.step('start'),'started');assert.equal(button.clicks,1);
  button.attrs={'data-action':'end-call','aria-label':'Auflegen'};
  assert.equal(f.step('poll'),'active');
  assert.equal(f.step('end','other'),'unknown');assert.equal(button.clicks,1);
  assert.equal(f.step('end'),'ending');assert.equal(button.clicks,2);
  f.step('end');assert.equal(button.clicks,2);
  button.attrs={'aria-label':'通話を開始'};
  assert.equal(f.step('end'),'idle');assert(!f.watching());
});
test('表示名と動作が矛盾、押下済み、重複、本文中、別タブの操作を拒否',()=>{
  for(const issue of ['conflict','multiple','pressed','disabled','message','moved','ambiguous']){
    const f=fixture();
    const button=f.make({'aria-label':'Start call'});
    f.buttons.push(button);
    if(issue==='conflict')button.attrs['data-action']='end-call';
    if(issue==='multiple')f.buttons.push(f.make({'aria-label':'通話を開始'}));
    if(issue==='pressed')button.attrs['aria-pressed']='true';
    if(issue==='disabled')button.attrs['aria-disabled']='true';
    if(issue==='message')button.inMessage=true;
    if(issue==='ambiguous')f.buttons.push(f.make({'aria-label':'End call'}));
    f.step('start','this',issue==='moved'?'https://chatgpt.com/dots/different':undefined);
    assert(f.buttons.every(b=>b.clicks===0),issue);assert(!f.watching());
  }
});

test('Independent QA: a new manual call in the same tab must not inherit the old ownership',()=>{
  const f=fixture();
  const start=f.make({'aria-label':'Start call'});
  f.buttons.push(start);
  assert.equal(f.step('start'),'started');
  const end1=f.make({'aria-label':'End call'});
  f.buttons.splice(0,1,end1);
  assert.equal(f.step('poll'),'active');
  // Original call ended and a different call started before next poll.
  f.buttons.splice(0,1,f.make({'aria-label':'Start call'}));
  const end2=f.make({'aria-label':'End call'});
  f.buttons.splice(0,1,end2);
  f.step('end');
  assert.equal(end2.clicks,0,'Cleanup clicked the end button of a different call');
});
