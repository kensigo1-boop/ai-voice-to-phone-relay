import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Script} from 'node:vm';
import {bundle} from './build-muse.mjs';

const read=name=>readFileSync(new URL('../extension/'+name,import.meta.url),'utf8');
const hash=s=>createHash('sha256').update(s,'utf8').digest('base64');
const script=html=>html.match(/<script type="module">([\s\S]+?)<\/script>/)[1];
const sample=(entry,transform=(_,src)=>src)=>bundle(name=>transform(name,name==='muse-sim.js'?entry:read(name)));

test('Muse 単体版は追加ファイル不要。改行コードにかかわらず埋め込んだ JS と CSS だけを許可',()=>{
  const html=bundle();
  assert.equal(html,bundle(name=>'\uFEFF'+read(name).replace(/^\uFEFF/,'').replace(/\r?\n/g,'\r\n')));
  assert(!html.includes('\r'));
  const js=script(html),css=html.match(/<style>([\s\S]+?)<\/style>/)[1];
  const policy=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.equal(policy,"default-src 'none'; script-src 'sha256-"+hash(js)+"'; style-src 'sha256-"+hash(css)+
    "'; connect-src 'none'; base-uri 'none'; form-action 'none'");
  assert.ok(html.indexOf(policy)<html.indexOf('<style>'));
  assert.doesNotMatch(html,/<(?:script|link|iframe|img|audio|video|object|embed)\b[^>]*\b(?:src|href|data)=/i);
  assert.doesNotMatch(css,/@import\b|url\s*\(/i);
  assert.doesNotThrow(()=>new Script(js));
});

test('Muse 単体版は本番の電話・音声共有・権限・通信・保存機能を含まない',()=>{
  const html=bundle(),js=script(html);
  assert.match(js,/class MuseSimulation/);
  assert.doesNotMatch(js,/\b(?:chrome|browser)\s*\.|\b(?:getUserMedia|Audio|AudioContext|webkitAudioContext|RTCPeerConnection|fetch|XMLHttpRequest|WebSocket|sendBeacon|EventSource|Worker|SharedWorker|postMessage|MediaRecorder|speechSynthesis)\s*[.(]/i);
  assert.doesNotMatch(js,/\b(?:location|cookie|localStorage|sessionStorage|indexedDB|mediaDevices|innerHTML|outerHTML|insertAdjacentHTML|eval|tabCapture|approvedMessage|validToken|validTab|virtualLabel|virtualDefault|dotControl|dotPurpose)\b/);
  assert.doesNotMatch(html.replaceAll('http://www.w3.org/2000/svg',''),/\b(?:https?|wss?|chrome-extension):\/\/|127\.0\.0\.1|17854|localhost|\b(?:worker|adapters|offscreen)\.js/i);
});

test('Muse 単体版と同じ組み立てで、模擬時計と応答後の中継を外部 API なしで実行',()=>{
  const html=sample("import {MuseSimulation} from './muse-sim-engine.js';\n"+
    "const s=new MuseSimulation(0);\n"+
    "s.arm({when:30000,purpose:'Good morning',locale:'en',aiFirst:true,recipient:'iphone',ring:45,limit:60,retry:false});\n"+
    "s.advance(30000); results.push(s.snapshot().phase,s.snapshot().ai,s.preview().includes('speak first'));\n"+
    "s.answer(); results.push(s.snapshot().gate); s.advance(60000); results.push(s.snapshot().phase,s.snapshot().gate);");
  const results=[];
  new Script(script(html)).runInNewContext({results,crypto:{getRandomValues:bytes=>bytes.fill(3)}},{timeout:1000});
  assert.deepEqual(results,['calling',false,true,true,'done',false]);
});

test('Muse 単体版は対象外の依存関係・読み込み・接続・スクリプトの追加を拒否',()=>{
  for(const src of [
    "import {voice} from './adapters.js';",
    "import {validToken} from './core.js';",
    "import './worker.js';",
    "import('./popup.js');",
    "fetch('/check');",
    "chrome.runtime.sendMessage({});",
    "const spoof='</script><script>';",
    "const destination='https://example.invalid';"
  ])assert.throws(()=>sample(src),/Unsupported|Unexpected|Unsafe/);
  assert.throws(()=>sample('',(name,src)=>name==='muse-sim.html'?src+'<script></script>':src),/Unexpected/);
  assert.throws(()=>sample('',(name,src)=>name==='muse-sim.html'?src.replace('Content-Security-Policy','missing'):src),/Expected/);
});
