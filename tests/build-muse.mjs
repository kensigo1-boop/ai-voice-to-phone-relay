// Build the standalone file with Node only. No extension installation,
// development server or file:// module loading is needed to use the result.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';

const load=name=>readFileSync(new URL('../extension/'+name,import.meta.url),'utf8');
const policy='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\'; base-uri \'none\'; form-action \'none\'">';
const link='<link rel="stylesheet" href="muse-sim.css">';
const entry='<script type="module" src="muse-sim.js"></script>';
const hash=text=>"'sha256-"+createHash('sha256').update(text,'utf8').digest('base64')+"'";
function replaceOnce(source,needle,replacement){
  const parts=source.split(needle);
  if(parts.length!==2)throw Error('Expected exactly one '+needle);
  return parts.join(replacement);
}

// This is deliberately limited to these four files and named imports.
// Shared modules use top-level named declarations at column 1. Keep only
// the pure exports needed here, excluding hostnames, ports and live checks.
const modules=[
  ['core.js',['validTime','options','allowsRetry']],
  ['purpose.js',['newPurposeRef','validPurposeRef','validPurposeText','purposeMessage']],
  ['muse-sim-engine.js'],
  ['muse-sim.js']
];
function scriptSource(read){
  const built=new Map();
  const sources=modules.map(([file,names],i)=>{
    let src=read(file);
    if(names){
      if(/\bimport\b/.test(src))throw Error('Unsupported import in '+file);
      const blocks=src.split(/(?=^export )/m);
      src=names.map(name=>{
        const block=blocks.filter(b=>new RegExp('^export (?:const|function) '+name+'\\b').test(b));
        if(block.length!==1)throw Error('Missing or ambiguous export '+name+' in '+file);
        return block[0];
      }).join('\n');
    }
    const exports=[];
    src=src.replace(/^[ \t]*import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"][ \t]*;?/gm,(_,spec,path)=>{
      const dep=built.get(path);
      if(!dep)throw Error('Unsupported import in '+file+' from '+path);
      const keys=spec.split(',').map(x=>x.trim()).filter(Boolean);
      if(!keys.length||keys.some(k=>!dep.exports.includes(k)))throw Error('Unsupported binding in '+file);
      return 'const {'+keys.join(',')+'}='+dep.id+';';
    }).replace(/^export (const|function|class) (\w+)/gm,(_,kind,name)=>{
      exports.push(name);
      return kind+' '+name;
    });
    if(/\b(?:import|export)\b/.test(src))throw Error('Unsupported module syntax in '+file);
    const id='__museModule'+i;
    built.set('./'+file,{id,exports});
    return 'const '+id+'=(()=>{\n'+src+'\nreturn {'+exports.join(',')+'};\n})();\n';
  });
  const js='"use strict";\n'+sources.join('\n');
  new Script(js,{filename:'muse-offline.js'});
  return js;
}

export function bundle(reader=load){
  const read=name=>reader(name).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const template=read('muse-sim.html'),css=read('muse-sim.css'),js=scriptSource(read);
  if(/<\/script\b/i.test(js)||/<\/style\b/i.test(css))throw Error('Unsafe inline closing tag');
  const csp='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src '+hash(js)+
    '; style-src '+hash(css)+'; connect-src \'none\'; base-uri \'none\'; form-action \'none\'">';
  let html=replaceOnce(template,policy,csp);
  html=replaceOnce(html,link,'<style>'+css+'</style>');
  html=replaceOnce(html,entry,'<script type="module">'+js+'</script>');
  if(/<(?:script|style)\b/i.test(html.slice(0,html.indexOf(csp)))||
     (html.match(/<script\b/gi)||[]).length!==1||(html.match(/<style\b/gi)||[]).length!==1)
    throw Error('Unexpected executable markup');
  if(/\b(?:fetch|sendBeacon|XMLHttpRequest|WebSocket|EventSource|mediaDevices|tabCapture|localStorage|sessionStorage|indexedDB|innerHTML|outerHTML|insertAdjacentHTML|AudioContext)\b|\bchrome\s*\./i.test(js))
    throw Error('Unexpected browser capability in offline bundle');
  if(/\b(?:https?|wss?|chrome-extension):\/\//i.test(html.replaceAll('http://www.w3.org/2000/svg','')))
    throw Error('Unexpected URL in offline bundle');
  return html;
}

const pathKey=path=>process.platform==='win32'?path.toLowerCase():path;
if(process.argv[1]&&pathKey(resolve(process.argv[1]))===pathKey(fileURLToPath(import.meta.url))){
  writeFileSync(new URL('../Muse-Simulation.html',import.meta.url),bundle(),'utf8');
  console.log('Built Muse-Simulation.html');
}
