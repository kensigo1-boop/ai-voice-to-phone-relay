// Serialized into the pinned tab's isolated world. No requests, private APIs,
// Enter fallback or returned DOM data. The worker authorizes and counts sends.
export function musePurpose(action,id,expected,envelope,expires) {
  const key='__asaMuseDraft050',entry=globalThis[key];
  if(expected!=='https://muse.ai/'||location.href!==expected)return 'moved';
  const attr=(node,name)=>node.getAttribute(name);
  const visible=node=>node?.isConnected&&node.getClientRects().length&&
    !node.closest('[hidden],[inert],[aria-hidden="true"]')&&
    getComputedStyle(node).visibility==='visible'&&getComputedStyle(node).opacity!=='0';
  const disabled=node=>node.disabled||node.readOnly||node.closest('[aria-disabled="true"],fieldset[disabled]')||
    getComputedStyle(node).pointerEvents==='none';
  const one=(scope,selector)=>{
    const found=scope?.querySelectorAll(selector);
    return found?.length===1?found[0]:null;
  };
  const unsafe='[role="alert"],[aria-busy="true"],[data-status="error"],[data-status="failed"],[data-status="pending"],[data-status="sending"]';
  const extras='[data-attachment-id],[data-upload-id],[data-file-id],[role="progressbar"],[data-hatch-composer-attachment],[data-hatch-composer-reply],[data-hatch-composer-edit],[data-testid*="attachment-preview"],[data-testid*="file-preview"],[data-testid*="reply"],[data-testid*="edit"]';
  function locate(){
    const rows=document.querySelectorAll('[data-testid="hatch-thread-row"][aria-current="page"]');
    const routes=document.querySelectorAll('[data-hatch-route-key]');
    if(rows.length>1||routes.length>1)return null;
    const route=routes[0],thread=rows[0];
    // Match the same scoped heading as voiceSession. Do not read a preview
    // or take a mention of Main Chat elsewhere in the row as its name.
    const titles=thread?.querySelectorAll('span[title]')||[],heading=titles[0];
    let name;
    if(heading||thread?.getAttribute('data-pel-click')==='chat_thread_options_open'){
      if(titles.length!==1||attr(thread,'role')!=='button'||attr(thread,'data-pel-click')!=='chat_thread_options_open'||
         thread.querySelector(':scope > div > p > span[title]')!==heading)return null;
      name=heading.textContent.trim().toLowerCase();
      if(attr(heading,'title').trim().toLowerCase()!==name)return null;
    }else name=thread?.innerText?.trim()||thread?.textContent?.trim();
    if(name&&!/^(メインチャット|main chat)$/i.test(name))return null;
    const log=one(document,'#hatch-chat-scroll [data-hatch-chat-column][role="log"]');
    const pane=route?.closest('[data-hatch-chat-content="true"]');
    if(!route&&log?.closest('[data-hatch-chat-content="true"]'))return null;
    if(route&&(!pane||attr(route,'data-hatch-route-key')!=='main'||!log||!route.contains(log)))return null;
    const marks=pane?.querySelectorAll?.('[data-hatch-link-entry-point]')||route?.querySelectorAll?.('[data-hatch-link-entry-point]')||[];
    const primary=[...marks].filter(el=>{
      try{const m=JSON.parse(attr(el,'data-hatch-link-entry-point'));
        return m.entry_point==='chat'&&m.screen==='main_chat'&&m.is_primary_thread===true;}
      catch{return false;}
    });
    const main=route&&pane?.closest?.('[data-hatch-full-page-shell="true"]')&&primary.length===1?primary[0]:null;
    if(primary.length>1||(!name&&!main))return null;
    const selected=main||thread;
    const root=one(document,'[data-hatch-composer-root]');
    const chrome=one(root,'[data-hatch-composer-chrome]');
    const editor=one(chrome,'textarea[data-hatch-composer-prehydration-input]');
    // The composer lives in a separate shell layer, outside the chat pane.
    if(!selected?.isConnected||![log,root,editor].every(visible)||
       (route&&!root.closest('[data-hatch-shell-composer-layer]'))||
       document.querySelector('[aria-modal="true"],dialog[open]')||disabled(editor)||
       !['aria-label','placeholder'].every(k=>/^(メッセージ|message|type a message)$/i.test(attr(editor,k)))||
       one(root,'textarea,[contenteditable="true"],[contenteditable="plaintext-only"]')!==editor||
       root.querySelector(extras)||root.querySelector(unsafe)||root.closest('[aria-busy="true"]')||
       [...root.querySelectorAll('input[type="file"]')].some(node=>node.files?.length||node.value)||
       [...root.querySelectorAll('[data-hatch-composer-lock-status]')].some(node=>node.textContent.trim()))return null;
    return {thread:selected,heading:main?null:heading,route,pane,log,root,chrome,editor,primary:main};
  }
  function ready(ui){
    const call=one(document,'button[data-pel-click="voice_start_call"]');
    return visible(call)&&!disabled(call)&&!call.closest('[data-message-item],[data-hatch-composer-root]')&&
      (!ui.pane||(ui.pane.contains(call)&&call.closest('[data-testid="hatch-chat-trailing-controls"]')));
  }
  function labelsMatch(node,pattern){
    const labels=[attr(node,'aria-label'),attr(node,'title'),node.textContent].map(t=>(t||'').trim()).filter(Boolean);
    return labels.length>0&&labels.every(t=>pattern.test(t));
  }
  // In the empty composer the mic occupies the action area. Only a newly
  // identified Send control is eligible. Never infer by position or icon.
  function controls(ui){
    let attach=false,mic=false,send=null;
    for(const button of ui.root.querySelectorAll('button,[role="button"]')){
      if(button===ui.chrome||!visible(button))continue;
      if(button.tagName!=='BUTTON')return null;
      const tag=attr(button,'data-pel-click');
      if(!attach&&tag==='chat_tap_attachment'&&labelsMatch(button,/^(ファイルを添付|attach files?|add files?)$/i)){
        attach=true;
      }else if(!mic&&tag==='chat_tap_dictation'&&button.closest('[data-hatch-composer-dictation="mic"]')&&
        labelsMatch(button,/^(メッセージを音声入力|dictate( a)?( message)?|voice input)$/i)){
        mic=true;
      }else if(!send&&labelsMatch(button,/^(送信|メッセージを送信|send( (a )?message)?)$/i)&&
        (tag===null||/^(chat_tap_send|chat_tap_send_message|chat_send_message)$/.test(tag))&&
        ['data-testid','data-action'].every(k=>attr(button,k)===null||
          /^(send|send-button|send-message|composer-send-button|hatch-composer-send|hatch-composer-send-button)$/.test(attr(button,k)))&&
        !button.closest('[data-hatch-composer-dictation="mic"]')&&!button.matches('[aria-labelledby],[aria-haspopup="true"]')){
        send=button;
      }else return null;
    }
    return attach&&(mic||send)?{send}:null;
  }
  function empty(ui){
    return ui&&ui.editor.value===''&&controls(ui)?.send===null;
  }
  function replace(editor,text){
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(editor,text);
    editor.dispatchEvent(new InputEvent('input',{bubbles:true,composed:true,
      inputType:text?'insertText':'deleteContentBackward',data:text||null}));
  }
  // IDs are local to the pinned column. Never read prior turn text, other
  // threads, or the assistant's reply. Both role and side must identify us.
  function history(log){
    const ids=new Set(),rows=[];
    for(const node of log.children){
      const role=attr(node,'data-message-role'),side=attr(node,'data-message-side');
      const mid=attr(node,'data-message-id');
      if(mid!==null){
        if(!mid||mid.trim()!==mid||ids.has(mid))return null;
        ids.add(mid);
      }
      if(role!=='user'&&side!=='user')continue;
      if(!mid||role!=='user'||side!=='user'||!node.matches('[data-message-item]'))return null;
      rows.push({node,mid});
    }
    return {rows,ids};
  }
  const same=(a,b)=>a.node===b.node&&a.mid===b.mid;
  const identity=['data-message-item','data-message-role','data-message-side','data-message-id'];
  function watch(state,node){
    state.changes.observe(node,{attributes:true,attributeFilter:identity});
    for(let el=node;el?.parentElement&&!state.pins.has(el);el=el.parentElement){
      state.pins.add(el);
      state.moves.observe(el.parentElement,{childList:true});
    }
  }
  function pin(state){
    const invalidate=()=>{state.invalid=true;};
    state.pins=new WeakSet();
    state.changes=new MutationObserver(invalidate);
    state.moves=new MutationObserver(records=>{
      for(const r of records)for(const node of r.removedNodes)if(state.pins.has(node))invalidate();
    });
    for(const node of [state.log,state.editor,state.thread])watch(state,node);
    if(state.primary)state.changes.observe(state.thread,{attributes:true,attributeFilter:['data-hatch-link-entry-point']});
    else state.changes.observe(state.thread,{attributes:true,attributeFilter:['aria-current','data-testid','title','role','data-pel-click'],characterData:true,childList:true,subtree:true});
    // Observe route identity, not normal messages appended below that route.
    if(state.route){
      state.changes.observe(state.route,{attributes:true,attributeFilter:['data-hatch-route-key']});
      state.changes.observe(state.pane,{attributes:true,attributeFilter:['data-hatch-chat-content']});
    }
    for(const row of state.before.rows)watch(state,row.node);
    state.edited=()=>{state.touched=true;invalidate();};
    state.editor.addEventListener('input',state.edited,true);
  }
  function forget(state){
    if(globalThis[key]!==state)return;
    clearTimeout(state.timer);
    state.changes.disconnect();
    state.moves.disconnect();
    state.editor.removeEventListener('input',state.edited,true);
    delete globalThis[key];
    if(!state.sent&&!state.touched&&location.href===expected&&state.editor.isConnected&&state.editor.value===state.text){
      // The shell can reuse the same editor after the user changes chats.
      // An identical string in that new chat is not ours to delete.
      const ui=locate();
      if(ui&&Object.keys(ui).every(k=>ui[k]===state[k]))replace(state.editor,'');
    }
  }
  function verify(ui,rows){
    const n=entry.before.rows.length;
    if(rows.length===n)return entry.candidate?'blocked':'pending';
    const row=rows[n],node=row.node;
    if(rows.length!==n+1||entry.existing.has(node)||entry.before.ids.has(row.mid)||
       (entry.candidate&&!same(entry.candidate,row)))return 'blocked';
    if(!entry.candidate){
      entry.candidate=row;
      watch(entry,node);
    }
    const body=one(node,'p[dir]');
    if(!visible(node)||!visible(body)||node.closest(unsafe)||node.querySelector(unsafe))return 'pending';
    if(body.innerText!==entry.text)return 'blocked';
    if(!entry.body){
      entry.body=body;
      entry.changes.observe(body,{childList:true,characterData:true,subtree:true});
    }
    if(entry.body!==body)return 'blocked';
    return empty(ui)?'echo':'pending';
  }
  if(action==='release'){
    if(entry&&entry.id===id)forget(entry);
    return 'released';
  }
  if(!Number.isFinite(expires)||Date.now()>=expires)return 'expired';
  if(action==='inspect'||action==='probe'||action==='stage'){
    const ui=locate();
    if(entry||!ui||!ready(ui))return 'blocked';
    const before=history(ui.log);
    if(!before)return 'blocked';
    // Read-only compatibility check of a user-typed draft. Never take
    // ownership, report its contents or length, dispatch input, or click.
    if(action==='probe'&&ui.editor.value!==''){
      const send=controls(ui)?.send;
      return send&&!disabled(send)?'send-ready':'blocked';
    }
    if(!empty(ui))return 'blocked';
    if(action!=='stage')return 'empty';
    if(!id||typeof envelope!=='string'||!/\[[a-f0-9]{20}\]\n\S/.test(envelope))return 'blocked';
    const state=globalThis[key]={...ui,id,before,text:envelope,sent:false};
    state.timer=setTimeout(()=>forget(state),20000);
    replace(ui.editor,envelope);
    pin(state);
    return ui.editor.value===envelope?'staged':'blocked';
  }
  if(!entry||entry.id!==id)return 'missing';
  const fail=()=>{entry.invalid=true;return 'blocked';};
  const ui=locate();
  if(entry.invalid||!ui||Object.keys(ui).some(k=>ui[k]!==entry[k]))return fail();
  const current=history(ui.log),before=entry.before;
  if(!current||current.rows.length<before.rows.length||
     before.rows.some((row,i)=>!same(row,current.rows[i])))return fail();
  if(action==='send'){
    if(entry.sent||ui.editor.value!==entry.text||current.rows.length!==before.rows.length||!ready(ui))return fail();
    const buttons=controls(ui);
    if(!buttons)return fail();
    if(!buttons.send||disabled(buttons.send))return 'pending';
    entry.existing=new WeakSet(ui.log.querySelectorAll('*'));
    for(const mid of current.ids)before.ids.add(mid);
    if(Date.now()>=expires)return 'expired';
    entry.sent=true;
    buttons.send.click();
    return 'clicked';
  }
  if(action==='verify'&&entry.sent){
    const result=verify(ui,current.rows);
    return result==='blocked'?fail():result;
  }
  return 'blocked';
}
