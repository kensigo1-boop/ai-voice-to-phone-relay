// Runs in the extension's isolated world, in the pinned top document only.
// No page API, clipboard, keystrokes or AI response text. Return status codes only.
export function dotPurpose(action, id, expected, envelope, expires, mode='dot') {
  const personal=mode==='chatgpt-web';
  const key=personal?'__asaChatGPTDraft060':'__asaPrivateDraft040';
  const state=globalThis[key];
  if(location.href!==expected || !(personal?
    /^https:\/\/chatgpt\.com\/c\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(expected):
    mode==='dot'&&/^https:\/\/chatgpt\.com\/dots\/[^/?#]+\/?(?:[?#].*)?$/.test(expected)))return 'moved';
  const owned=state?.id===id;
  const visible=el=>el.isConnected && el.getClientRects().length &&
    getComputedStyle(el).visibility==='visible' && !el.closest('[inert],[hidden],[aria-hidden="true"]');
  const blocked=el=>el.disabled||el.readOnly||el.getAttribute('aria-disabled')==='true';
  const trim=el=>(el.getAttribute('aria-label')||el.getAttribute('title')||'').trim();
  const read=el=>el.tagName==='TEXTAREA'?el.value:el.innerText;
  const plain=el=>!el.children.length||(el.children.length===1&&el.firstElementChild.tagName==='BR');
  const content=el=>el.children.length===1&&el.firstElementChild.tagName==='P'?el.firstElementChild:el;
  // A Dots rich editor may have exactly one blank paragraph. Count real
  // nodes, including whitespace, rather than trimming a possible draft.
  const single=(el,child)=>!!child&&el.childNodes?.length===1&&el.firstChild===child;
  function isEmpty(el){
    if(el.tagName==='TEXTAREA')return (el.textLength??el.value.length)===0;
    const target=content(el);
    if(!personal&&target!==el){
      const br=target.firstElementChild;
      return br?.tagName==='BR'&&single(el,target)&&single(target,br)&&!br.childNodes.length&&
        visible(target)&&!blocked(target)&&target.getAttribute('contenteditable')===null;
    }
    if(!plain(target))return false;
    if(personal||!el.childNodes)return !el.textContent;
    return [...el.childNodes].every(n=>n.nodeType!==3||n.length===0)&&!el.firstElementChild?.childNodes.length;
  }
  const ownedMessages=personal?'[data-message-author-role="user"]':
    '[data-message-author-role="user"],[data-author-role="user"],[data-testid="user-message"]';
  const messageRegion='[data-message-author-role],[data-author-role],[data-testid="user-message"],[data-testid="assistant-message"],article[data-dot-quote-author]';
  const buttonSelector='button,[role="button"]';
  const unsafe='[role="alert"],[aria-busy="true"],[data-status="error"],[data-status="failed"],[data-status="sending"],[data-status="pending"]';
  const generating=b=>!b.closest(messageRegion)&&(b.getAttribute('data-testid')==='stop-button'||
    /^(Stop generating|生成を停止|送信を停止|Stop response|応答を停止)$/i.test(trim(b)||b.textContent.trim()));
  // Labels and machine-readable hints are independent. A positive hint must
  // never override a second, conflicting or unrecognised action.
  const labels=new Set([
    '送信','メッセージを送信','プロンプトを送信','send','send message','send a message','send prompt',
    '发送','發送','传送','傳送','发送消息','發送訊息','傳送訊息','보내기','전송','메시지 보내기','메시지 전송',
    'enviar','enviar mensaje','enviar mensagem','envoyer','envoyer un message','envoyer le message',
    'senden','nachricht senden','absenden','invia','invia messaggio','verzenden','bericht verzenden',
    'отправить','отправить сообщение','wyślij','wyślij wiadomość','gönder','mesaj gönder',
    'إرسال','إرسال رسالة','שליחה','שלח','भेजें','संदेश भेजें','kirim','kirim pesan','ส่ง','ส่งข้อความ',
    'gửi','gửi tin nhắn','skicka','lähetä','odeslat','надіслати'
  ]);
  function sendKind(button){
    if(button.closest(messageRegion))return 'other';
    const words=[button.getAttribute('aria-label'),button.getAttribute('title'),button.textContent]
      .map(t=>(t||'').trim().toLowerCase()).filter(Boolean);
    const tags=[button.getAttribute('data-testid'),button.getAttribute('data-action')]
      .map(t=>(t||'').trim()).filter(Boolean);
    const hints=[...words.map(w=>labels.has(w)),...tags.map(t=>
      /^(send|send-button|send-message|send-prompt|composer-submit-button|composer-submit|composer-send-button)$/.test(t))];
    if(personal&&hints.some(Boolean)&&(
      button.tagName!=='BUTTON'||!words.length||!tags.length||!trim(button)||
      !/^(send-button|composer-submit-button|composer-send-button)$/.test(button.getAttribute('data-testid')||'')||
      button.getAttribute('data-composer-voice-start')!==null||
      button.getAttribute('aria-labelledby')||button.getAttribute('aria-haspopup')==='true'))return 'conflict';
    return !hints.some(Boolean)?'other':hints.every(Boolean)?'send':'conflict';
  }
  function hasExtras(container){
    if(container.querySelector('[data-testid*="attachment"],[data-testid*="file-preview"],[data-attachment-id],[data-upload-id],[role="progressbar"],[aria-busy="true"]')||
       [...container.querySelectorAll('input[type="file"]')].some(f=>f.files?.length))return true;
    return [...container.querySelectorAll(buttonSelector)].some(b=>visible(b)&&(generating(b)||
      /^(Cancel edit|編集をキャンセル|Remove attachment|添付ファイルを削除)$/i.test(trim(b))));
  }
  function locate(){
    if(document.querySelector('[aria-modal="true"],dialog[open]'))return {reason:'dialog-open'};
    if([...document.querySelectorAll(buttonSelector)].some(b=>visible(b)&&generating(b)))return {reason:'generating'};
    // Count both ChatGPT layouts before filtering visibility. A hidden old
    // composer alongside the current one is still an ambiguous target.
    const legacy=personal?document.querySelectorAll('#prompt-textarea'):[];
    const markdown=personal?document.querySelectorAll(
      'div.ProseMirror[contenteditable="true"][data-composer-markdown][role="textbox"][aria-multiline="true"]'):[];
    if(personal&&!legacy.length&&!markdown.length)return {reason:'editor-missing'};
    if(legacy.length+markdown.length>1)return {reason:'editor-ambiguous'};
    const editors=[...document.querySelectorAll('textarea,[contenteditable="true"],[contenteditable="plaintext-only"]')]
      .filter(e=>visible(e)&&!blocked(e)&&!e.closest('article,'+messageRegion))
      .filter(e=>e===markdown[0]||e.id==='prompt-textarea'||e.getAttribute('data-testid')==='composer-input'||
        /^(メッセージ|メッセージを入力|Message|Type a message|Send a message)$/i.test(trim(e)||e.getAttribute('placeholder')||e.getAttribute('aria-placeholder')||''));
    if(editors.length!==1)return {reason:editors.length?'editor-ambiguous':'editor-missing'};
    const editor=editors[0];
    const form=editor.closest('form')||editor.closest('[data-testid="composer"],[data-testid="chat-composer"]');
    if(form&&hasExtras(form))return {reason:'composer-extra'};
    if(personal){
      const roots=document.querySelectorAll('main');
      if(!form||roots.length!==1||!roots[0].contains(form)||editor!==(legacy[0]||markdown[0])||
         form.querySelector('[data-testid*="reply"],[data-testid*="edit"],[data-testid*="upload"]'))return {reason:'composer-extra'};
      if(markdown.length){
        const forms=document.querySelectorAll('form[data-chatgpt-composer][data-composer-placement="thread"][data-thread-find-composer="true"]');
        if(forms.length!==1||forms[0]!==form||
           editor.closest('fieldset[disabled],[aria-disabled="true"],[data-message-id],[data-testid^="conversation-turn-"]'))
          return {reason:'composer-extra'};
      }
      const controls=[...form.querySelectorAll(buttonSelector)].filter(visible);
      const kinds=controls.map(sendKind);
      const sends=controls.filter((button,i)=>kinds[i]==='send');
      if(kinds.includes('conflict')||sends.length>1)return {reason:'send-conflict'};
      return {editor,host:form,send:sends[0]||null,markdown:!!markdown.length};
    }
    let host=editor.parentElement;
    for(let n=0;n<6 && host && !['BODY','HTML','MAIN'].includes(host.tagName);n++,host=host.parentElement){
      const buttons=[...host.querySelectorAll(buttonSelector)].filter(visible);
      if(hasExtras(host))return {reason:'composer-extra'};
      const kinds=buttons.map(sendKind);
      if(kinds.includes('conflict'))return {reason:'send-conflict'};
      const sends=buttons.filter((b,i)=>kinds[i]==='send');
      if(sends.length>1)return {reason:'send-ambiguous'};
      if(sends.length!==1)continue;
      if(form&&!form.contains(sends[0]))return {reason:'send-conflict'};
      return {editor,send:sends[0],host};
    }
    return {reason:'send-missing'};
  }
  // One gate for read-only preflight, delegation and writing the draft.
  // Reasons are constants. Never include DOM values, message IDs or text.
  function inspect(ui){
    if(state)return 'draft-active';
    if(ui.reason)return ui.reason;
    if(!isEmpty(ui.editor))return 'editor-not-empty';
    if(ui.send&&!blocked(ui.send))return 'send-enabled';
    return history()?'empty':'history-ambiguous';
  }
  function unchanged(entry){
    const {el,paragraph,text}=entry;
    if(!personal&&!paragraph&&content(el)!==el)return false;
    if(paragraph){
      if(!single(el,paragraph)||!visible(paragraph)||blocked(paragraph)||
         paragraph.getAttribute('contenteditable')!==null)return false;
      // ProseMirror can rebuild the inline nodes. The original paragraph
      // must still contain exactly the approved plain text and hard breaks.
      let raw='';
      for(const n of paragraph.childNodes){
        if(n.nodeType===3)raw+=n.data;
        else if(n.tagName==='BR'&&!n.childNodes.length)raw+='\n';
        else return false;
      }
      if(raw!==text)return false;
    }
    return read(el)===text;
  }
  function replace(entry,value){
    const {el,paragraph}=entry;
    if(el.tagName==='TEXTAREA'){
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,value);
    }else if(paragraph){
      if(value){
        entry.br=paragraph.firstElementChild;
        // Literal newlines in one text node may be folded into spaces by
        // the rich editor. Never parse the approved text as HTML/Markdown.
        const nodes=[];
        for(const [i,line] of value.split('\n').entries()){
          if(i)nodes.push(document.createElement('br'));
          if(line)nodes.push(document.createTextNode(line));
        }
        paragraph.replaceChildren(...nodes);
      }else{
        if(entry.br.parentNode)return false;
        paragraph.replaceChildren(entry.br);
      }
    }else {
      // Never replace markup or a rich draft. Only a plain, empty editor is supported.
      if(!plain(content(el)))return false;
      content(el).textContent=value;
    }
    el.dispatchEvent(new InputEvent('input',{bubbles:true,composed:true,inputType:value?'insertText':'deleteContentBackward',data:value||null}));
    return true;
  }
  // Dots identifies text posts by a quote author and a separate, labelled
  // heading. Some older turns have media or replies and no simple text body.
  // Record their identity without reading any past conversation text.
  function articleHistory(articles){
    const rows=[],ids=new Set();
    const thread=articles[0]?.closest('[role="group"]');
    if(!thread||!/^(会話|Conversation)$/i.test(thread.getAttribute('aria-label')))return null;
    for(const node of articles){
      const mid=node.getAttribute('data-message-id');
      if(!node.isConnected||!mid||mid.trim()!==mid||ids.has(mid)||
        node.closest('[role="group"]')!==thread||node.parentElement?.closest('article'))return null;
      ids.add(mid);
      const author=node.getAttribute('data-dot-quote-author');
      if(!/^(あなた|You)$/i.test(author))continue;
      const label=node.getAttribute('aria-labelledby');
      const headings=[...node.querySelectorAll('h4[data-markdown-copy]')].filter(h=>h.id===label);
      if(!label||headings.length!==1||headings[0].textContent!==author||
         node.getAttribute('data-testid')==='assistant-message'||
         ['data-message-author-role','data-author-role'].some(k=>node.getAttribute(k)!==null))return null;
      rows.push({node,mid,parent:node.parentElement,heading:headings[0],thread,author});
    }
    return rows;
  }
  // Preserve order and identity, including hidden turns. Never inspect old
  // message text. A recycled element, lost history, or ambiguous ID is fatal.
  function history(){
    const rows=[],ids=new Set();
    const legacy=document.querySelectorAll(ownedMessages);
    if(!personal&&document.querySelector('article[data-dot-quote-author]')){
      if([...document.querySelectorAll('article[data-dot-quote-author]')].some(a=>!a.getAttribute('data-message-id')))return null;
      return legacy.length?null:articleHistory(document.querySelectorAll('article[data-message-id]'));
    }
    for(const node of legacy){
      const holder=node.closest('[data-message-id]');
      const mid=holder?.getAttribute('data-message-id')??null;
      if(personal&&(!mid||!node.closest('main')))return null;
      if(!node.isConnected||node.parentElement?.closest(messageRegion)||
         ['data-message-author-role','data-author-role'].some(a=>{
           const role=node.getAttribute(a);return role!==null&&role!=='user';
         })||node.getAttribute('data-testid')==='assistant-message')return null;
      if(holder){
        if(!mid||mid.trim()!==mid||ids.has(mid))return null;
        const outer=holder.parentElement?.closest('[data-message-id]');
        if(outer&&outer.getAttribute('data-message-id')!==mid)return null;
        ids.add(mid);
      }
      rows.push({node,holder,mid,parent:node.parentElement});
    }
    if(ids.size&&ids.size!==rows.length)return null;
    return rows;
  }
  function sameRow(a,b){
    return a.node===b.node&&a.parent===b.parent&&a.holder===b.holder&&a.mid===b.mid&&
      a.heading===b.heading&&a.thread===b.thread&&a.author===b.author;
  }
  function snapshot(){
    const before=history();
    if(!before)return false;
    state.before=before;
    // Also reject an old non-user element converted into a user message.
    state.existing=new WeakSet();
    const stack=[document];
    while(stack.length){
      const el=stack.pop();state.existing.add(el);
      for(const child of el.children)stack.push(child);
    }
    state.priorIds=new Set([...document.querySelectorAll('[data-message-id]')].map(n=>n.getAttribute('data-message-id')));
    // Catch DOM reuse even between consecutive polls. No oldValue or text
    // content is collected. Release this observer with the short-lived draft.
    if(typeof MutationObserver==='function'){
      state.observer=new MutationObserver(()=>{state.invalid=true;});
      state.lineage=new WeakSet();
      state.moves=new MutationObserver(records=>{
        for(const record of records)for(const node of record.removedNodes){
          if(state.lineage.has(node))state.invalid=true;
        }
      });
      for(const row of before)watch(row);
    }
    return true;
  }
  function watch(row){
    if(!state.observer)return;
    state.observer.observe(row.node,{subtree:true,childList:true,characterData:true,attributes:true,
      attributeFilter:['data-message-id','data-message-author-role','data-author-role','data-testid',
        'aria-labelledby','data-dot-quote-author','data-dot-selectable-message']});
    if(row.holder&&row.holder!==row.node)state.observer.observe(row.holder,{attributes:true,attributeFilter:['data-message-id']});
    // A turn removed and reinserted at the same index between polls is not stable.
    for(let node=row.node;node?.parentElement&&!state.lineage.has(node);node=node.parentElement){
      state.lineage.add(node);
      state.moves.observe(node.parentElement,{childList:true});
    }
  }
  function verify(){
    if(state.invalid)return 'blocked';
    const rows=history(),n=state.before.length;
    if(!rows||rows.length<n||rows.length>n+1||state.before.some((row,i)=>!sameRow(row,rows[i])))return 'blocked';
    if(rows.length===n)return state.candidate?'blocked':'pending';
    const row=rows[n],el=row.node;
    if(state.existing.has(el)||state.priorIds.has(row.mid)||
       (row.holder&&state.existing.has(row.holder))||
       (state.candidate&&!sameRow(state.candidate,row)))return 'blocked';
    if(!state.candidate){state.candidate=row;watch(row);}
    if(!visible(el))return 'pending';
    if(row.heading){
      // A *new* plain text turn must have a unique matching inner ID and
      // body. Exclude timestamps, actions, quotes and all assistant turns.
      const inner=el.querySelectorAll('[data-message-id]');
      const bodies=el.querySelectorAll('[data-dot-selectable-message="true"]');
      if(inner.length!==1||inner[0]!==row.heading.parentElement||inner[0].getAttribute('data-message-id')!==row.mid||
        bodies.length!==1||!inner[0].contains(bodies[0])||!visible(bodies[0])||
        [row.heading,inner[0],bodies[0]].some(n=>state.existing.has(n))||
        bodies[0].innerText!==state.text)return 'blocked';
    }else if(el.innerText!==state.text)return 'blocked';
    if(el.closest(unsafe)||el.querySelector(unsafe))return 'pending';
    if(ui.reason||!isEmpty(ui.editor)||(ui.send&&!blocked(ui.send)))return 'pending';
    if(personal&&(ui.editor!==state.el||ui.host!==state.host||ui.markdown!==state.markdown||ui.editor.closest('main')!==state.thread))return 'blocked';
    return 'echo';
  }
  function dispose(entry){
    if(entry.edited)entry.el.removeEventListener('input',entry.edited,true);
    entry.observer?.disconnect();entry.moves?.disconnect();delete globalThis[key];
  }
  function forget(){
    if(!owned)return;
    clearTimeout(state.timer);dispose(state);
    if(!state.sent&&!state.touched&&state.el.isConnected&&unchanged(state))replace(state,'');
  }
  if(action==='release'){forget();return 'released';}
  if(personal&&(!Number.isFinite(expires)||(state&&state.expected!==expected)))return 'blocked';
  if(Date.now()>=expires)return 'expired';
  const canSend=button=>button&&!blocked(button)&&(!personal||(
    !button.closest('fieldset[disabled],[aria-disabled="true"]')&&
    getComputedStyle(button).pointerEvents!=='none'&&getComputedStyle(button).opacity!=='0'));
  const diagnose=!personal&&action==='diagnose';
  if(action==='inspect'||diagnose||(personal&&action==='probe')){
    const ui=locate();
    if(!state&&action==='probe'&&!ui.reason&&!isEmpty(ui.editor)&&canSend(ui.send))return 'send-ready';
    const result=inspect(ui);
    return diagnose||result==='empty'?result:'blocked';
  }
  if(action==='stage'){
    const ui=locate();
    if(!envelope||inspect(ui)!=='empty')return 'blocked';
    if(personal&&(!id||!/\[[a-f0-9]{20}\]\n\S/.test(envelope)))return 'blocked';
    const entry=globalThis[key]={id,el:ui.editor,host:ui.host,text:envelope,sent:false};
    if(personal){entry.expected=expected;entry.thread=ui.editor.closest('main');entry.markdown=ui.markdown;}
    else if(content(ui.editor)!==ui.editor)entry.paragraph=content(ui.editor);
    entry.timer=setTimeout(()=>{
      if(globalThis[key]!==entry)return;
      dispose(entry);
      if(!entry.sent&&!entry.touched&&location.href===expected&&entry.el.isConnected&&unchanged(entry))replace(entry,'');
    },20000);
    if(!replace(entry,envelope))return 'blocked';
    if(personal||entry.paragraph){
      entry.edited=()=>{if(!entry.sent)entry.touched=true;};
      entry.el.addEventListener('input',entry.edited,true);
    }
    return 'staged';
  }
  if(!owned)return 'missing';
  const ui=locate();
  if(action==='send'){
    if(state.sent||state.touched||ui.reason||ui.editor!==state.el||ui.host!==state.host||!unchanged(state))return 'blocked';
    if(personal&&(ui.markdown!==state.markdown||ui.editor.closest('main')!==state.thread))return 'blocked';
    if(!canSend(ui.send))return 'pending';
    if(!snapshot())return 'blocked';
    state.sent=true;
    ui.send.click();
    return 'clicked';
  }
  if(action==='verify'&&state.sent){
    const result=verify();
    if(result==='blocked')state.invalid=true;
    return result;
  }
  return 'blocked';
}
