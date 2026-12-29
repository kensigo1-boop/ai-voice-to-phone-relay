// Serialized by chrome.scripting into one document's isolated world. Keep helpers inside.
export function voiceSession(action,id,expected,rules=null,details=false) {
  // Only return short, fixed diagnostic codes. Never forward page data or errors.
  const detailed=details===true&&(!rules||rules.url==='https://muse.ai/');
  const reply=(state,reason='')=>detailed?{state,reason}:state;
  const personal=rules?.family==='chatgpt-web';
  const matchesUrl=()=>location.href===expected&&(!rules||(personal?
    /^https:\/\/chatgpt\.com\/c\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(expected):expected===rules.url));
  const key=rules?.key||'__asaOwner030', prior=globalThis[key];
  const selector=rules?.selector||'button,[role="button"],[role="switch"],[role="checkbox"],input[type="checkbox"]';
  const hiddenOrMessage='[inert],[hidden],[aria-hidden="true"],[data-message-author-role],[data-author-role],[data-testid="user-message"]';
  const excluded=hiddenOrMessage+',[contenteditable="true"]'+(rules?','+rules.exclude:'');
  const hints=['data-testid','data-action','aria-label','title'];
  if(rules)hints.push(rules.action,'aria-current','aria-labelledby');
  if(personal)hints.push(rules.composer.voice,rules.composer.primary);
  else if(rules)hints.push('data-hatch-route-key','data-hatch-chat-content','data-hatch-link-entry-point','data-hatch-full-page-shell');
  const session=['data-call-id','data-call-session-id','data-session-id','data-voice-call-id','data-voice-session-id'];
  const toggles=['aria-pressed','aria-checked','checked','disabled','aria-disabled','role','data-state','data-call-state'];
  const hidden=['hidden','aria-hidden','inert'];
  const token=x=>{
    const label=(x||'').trim();
    if(rules){
      for(const op of ['start','end'])if(rules[op].ids.includes(label)||rules[op].names.includes(label.toLowerCase()))return op;
      return '';
    }
    if(/^(start-call|start-voice-call|通話を開始|音声通話を開始|Start call|Start voice call|Anrufen)$/i.test(label))return 'start';
    if(/^(end-call|end-voice-call|通話を終了|音声通話を終了|End call|End voice call|Auflegen)$/i.test(label))return 'end';
    return '';
  };
  // On narrow screens Muse can hide the list while the main route and
  // its transcript are still mounted. Never use the homepage URL alone.
  function museThread(start,pinned=null){
    const rows=document.querySelectorAll(rules.thread);
    const routes=document.querySelectorAll(rules.route);
    if(rows.length>1||routes.length>1)return {reason:'thread-ambiguous'};
    // "main" was observed only in Main Chat. It could also be a layout
    // name. Require positive selection evidence even when the list is hidden.
    const route=routes[0],row=rows[0];
    // In a collapsed list, the whole row can contain unrelated controls.
    // Only the selected row's own heading can identify this conversation.
    const titles=row?.querySelectorAll?.('span[title]')||[],heading=titles[0];
    let name;
    if(heading||row?.getAttribute?.('data-pel-click')==='chat_thread_options_open'){
      if(titles.length!==1||row.getAttribute('role')!=='button'||
         row.getAttribute('data-pel-click')!=='chat_thread_options_open'||
         row.querySelector(':scope > div > p > span[title]')!==heading)return {reason:'thread-ambiguous'};
      name=heading.textContent.trim().toLowerCase();
      if(heading.getAttribute('title').trim().toLowerCase()!==name)return {reason:'thread-ambiguous'};
    }else name=(row?.innerText?.trim()||row?.textContent?.trim()||'').toLowerCase();
    if((name&&!rules.names.includes(name))||(route&&route.getAttribute('data-hatch-route-key')!=='main'))
      return {reason:'thread-other'};
    // Only an already selected and pinned main route may survive the
    // modern voice UI automatically removing the sidebar.
    const closedList=!row&&!name&&!!pinned?.shell;
    const logs=document.querySelectorAll(rules.log);
    if(logs.length!==1||route&&!route.contains(logs[0]))return {reason:'log-unavailable'};
    const log=logs[0],pane=route?.closest(rules.pane);
    if(!route&&log.closest?.(rules.pane))return {reason:'log-unavailable'};
    if(route){
      if(!pane||start&&!pane.contains(start))return {reason:'voice-unverified'};
      if(start&&(!log.getClientRects().length||log.closest(hiddenOrMessage)||getComputedStyle(log).visibility!=='visible'))
        return {reason:'log-unavailable'};
    }
    // The old layout has no chat pane. Bind to the actual header that
    // contained Start, never to another element matching the same selector.
    const header=!route&&start?start.closest(rules.start.container):null;
    if(!route&&start&&!header)return {reason:'voice-unverified'};
    const shell=pane?.closest?.('[data-hatch-full-page-shell="true"]')||null;
    // A stable, independent Main Chat marker in the route was observed
    // in the real idle UI even when the sidebar is completely closed.
    const markers=pane?.querySelectorAll?.('[data-hatch-link-entry-point]')||route?.querySelectorAll?.('[data-hatch-link-entry-point]')||[];
    const primary=[...markers].filter(el=>{
      try{const m=JSON.parse(el.getAttribute('data-hatch-link-entry-point'));
        return m.entry_point==='chat'&&m.screen==='main_chat'&&m.is_primary_thread===true&&
          (!start||el.contains(start));}catch{return false;}
    });
    const main=route&&shell&&primary.length===1?primary[0]:null;
    if(!name&&!main&&!closedList)return {reason:'main-thread'};
    if(closedList&&(!main&&pinned.thread?.isConnected!==false||!route||route!==pinned.route||pane!==pinned.pane||
       log!==pinned.log||shell!==pinned.shell))return {reason:'main-thread'};
    if(primary.length>1)return {reason:'thread-ambiguous'};
    return {thread:main||(closedList?pinned.thread:row),route,pane,log,
      heading:main?null:(closedList?pinned.heading:heading),header,shell,closedList,primary:main};
  }
  function mainThread(start){
    if(!personal)return museThread(start).thread||null;
    const rows=document.querySelectorAll(rules.thread);
    return rows.length===1?rows[0]:null;
  }
  function threadStart(el){
    const c=rules.composer,form=el.closest(c.form),trailing=el.closest(c.trailing);
    return el.getAttribute(c.voice)==='true'&&el.getAttribute(c.primary)===''&&
      el.getAttribute('type')==='button'&&el.getAttribute('aria-label')?.trim()&&
      form&&trailing&&form.contains(trailing)&&form===el.closest(rules.start.container);
  }
  function kind(el){
    if(!el?.getAttribute)return '';
    if(rules){
      const tag=el.getAttribute(rules.action);
      let op=rules.start.ids.includes(tag)?'start':rules.end.ids.includes(tag)?'end':'';
      if(personal&&el.getAttribute(rules.composer.voice)!=null){
        if(!threadStart(el))return 'invalid';
        op='start'; // The existing ID and label checks below still apply.
      }
      if(!op){
        // A changed call control cannot be validated by wording alone.
        if(personal){
          const tag2=el.getAttribute('data-action');
          const labels=[el.getAttribute('aria-label'),el.getAttribute('title')];
          return [tag,tag2,...labels].some(token)?'invalid':'';
        }
        if((el.closest(rules.start.container)&&rules.start.names.includes((el.getAttribute('aria-label')||'').trim().toLowerCase()))||
          /^voice_.*(?:end_call|hang_?up|start_call|stop_call|leave_call)$/.test(tag||'')||
          /^(通話を終了|電話を切る|通話を切る|end call|hang up)$/i.test(el.getAttribute('aria-label')||''))return 'invalid';
        return '';
      }
      const spec=rules[op];
      if(spec.container&&!el.closest(spec.container))return 'invalid';
      const label=el.getAttribute('aria-label')||el.getAttribute('title');
      if(!label?.trim()||el.getAttribute('aria-labelledby')||el.getAttribute('aria-haspopup')==='true')return 'invalid';
      const labels=[el.getAttribute('aria-label'),el.getAttribute('title'),el.textContent].filter(x=>x?.trim());
      const ids=['data-testid','data-action'].map(k=>el.getAttribute(k)).filter(Boolean);
      return labels.every(x=>spec.names.includes(x.trim().toLowerCase()))&&
        ids.every(x=>spec.ids.includes(x)||(!personal&&(x===op+'-call'||x===op+'-voice-call')))?op:'invalid';
    }
    const labels=[...hints.map(k=>el.getAttribute(k)),el.textContent].filter(x=>x?.trim());
    const actions=labels.map(token);
    if(!actions.some(Boolean))return '';
    // Unknown non-empty labels alongside a call identifier might describe another action.
    return actions.every(x=>x===actions[0])?actions[0]:'invalid';
  }
  // A disabled send button (and other unrelated controls) can disappear
  // together with Start. Remember non-call nodes without retaining labels.
  const unrelated=new WeakSet();
  function disabledReason(el){
    // Only an explicit notice on a disabled voice control can indicate a cap.
    // Never search chat history, tooltips elsewhere or inferred account state.
    const notice=/音声(?:会話|モード|機能)?.{0,24}(?:上限に達|制限に達|使い切)|(?:reached|hit|used up).{0,36}voice.{0,28}limit|voice.{0,28}limit (?:has been )?reached/i;
    return personal&&['aria-description','title'].some(k=>notice.test(el.getAttribute(k)||''))?'voice-limit':'voice-disabled';
  }
  function state(starting,toggle,pinnedScope=null){
    let found=null,marker=false;
    for(const el of document.querySelectorAll(selector)){
      if(el.isConnected===false||!el.getClientRects().length||el.closest?.(excluded))continue;
      const role=kind(el);
      if(!role){if(!rules)unrelated.add(el);continue;}
      unrelated.delete(el);
      const style=getComputedStyle(el);
      if(style.visibility!=='visible'||style.display==='none')continue;
      // Dots keeps the exact header button we pressed in the page, disabled
      // and aria-pressed=true, beside a separate, newly mounted End button.
      // This is only a status indicator. Never authorize End from it alone.
      if(toggle&&role==='start'&&el===toggle.el&&el.disabled===true&&
         el.getAttribute('aria-pressed')==='true'&&samePin(toggle,el)){
        marker=true;continue;
      }
      // Muse animates the exact Start we pressed out of the composer. It
      // can temporarily acquire a different accessible label/disabled
      // state while the new call panel mounts. Never click it again; only
      // a validated new End may establish ownership.
      if(pinnedScope?.shell&&el===(starting||initial.start)&&
         rules?.start.ids.includes(el.getAttribute(rules.action))&&
         (starting||el.disabled||el.getAttribute('aria-disabled')==='true'||
          style.pointerEvents==='none'||style.opacity==='0'))continue;
      if(found)return {invalid:true,reason:'multiple'};
      const disabled=el.disabled||el.getAttribute('aria-disabled')==='true'||
        (rules&&el.closest('fieldset[disabled],[aria-disabled="true"]'))||
        style.pointerEvents==='none'||style.opacity==='0';
      if(role==='invalid'||typeof el.click!=='function'){
        // An exact Muse End ID can mount before its accessible label or
        // other attributes settle. Wait for the same node in the observed
        // floating panel, but never click or dial on this tentative state.
        if(starting&&pinnedScope?.shell&&typeof el.click==='function'&&
           el.getAttribute(rules.action)==='voice_end_call'&&floatingEnd(el)){
          found={waitingEnd:el};continue;
        }
        // A visible name alone can help explain a mismatch to the user.
        // It never establishes identity or authorizes clicking this control.
        if(personal&&action==='probe'&&rules.start.names.includes((el.getAttribute('aria-label')||'').trim().toLowerCase())){
          found={invalid:true,reason:disabled?disabledReason(el):'voice-unverified'};continue;
        }
        return {invalid:true,reason:'conflict'};
      }
      const pressed=el.checked||el.getAttribute('aria-checked')==='true'||el.getAttribute('aria-pressed')==='true';
      if(disabled||(role==='start'&&pressed)){
        if(rules&&role==='start'&&disabled&&action==='probe'){
          found={invalid:true,reason:disabledReason(el)};continue;
        }
        // During Dots startup a unique End may be rendered before it
        // becomes usable. Track that exact node but do not authorize it.
        if(starting&&role==='end'&&(!rules||pinnedScope?.shell)){found={candidate:el};continue;}
        if(role!=='start'||el!==starting)return {invalid:true,reason:'disabled'};
        // The same start button can be disabled during connection. It is not yet proof of a call.
        found={waiting:true};continue;
      }
      found={[role]:el};
    }
    if(marker&&found?.start)return {invalid:true,reason:'multiple'};
    if(marker)return {...found,marker:true};
    if(rules&&found?.start){
      if(document.querySelector('[aria-modal="true"],dialog[open]'))return {invalid:true};
      if(personal){
        if(!mainThread())return {invalid:true};
      }else{
        const scope=museThread(found.start,pinnedScope);
        if(scope.reason)return {invalid:true,reason:scope.reason};
        found.scope=scope;
      }
    }
    if(personal&&found?.start){
      const form=found.start.closest(rules.start.container);
      const c=rules.composer,legacy=document.querySelectorAll('#prompt-textarea'),markdown=document.querySelectorAll(c.editor);
      const editor=legacy[0]||markdown[0];
      if(markdown.length||found.start.getAttribute(c.voice)!=null){
        const forms=document.querySelectorAll(c.form);
        if(markdown.length!==1||forms.length!==1||forms[0]!==form||
           editor.closest('fieldset[disabled],[aria-disabled="true"]')||
           form.querySelector('[data-testid*="reply"],[data-testid*="edit"],[data-testid*="upload"]'))return {invalid:true};
      }
      if(legacy.length+markdown.length!==1||!mainThread().contains(form)||!form.contains(editor)||editor.closest(hiddenOrMessage+','+rules.exclude)||
         (editor.tagName!=='TEXTAREA'&&!['true','plaintext-only'].includes(editor.getAttribute('contenteditable')))||
         editor.readOnly||editor.disabled||!editor.getClientRects().length||getComputedStyle(editor).visibility!=='visible'||
         form.querySelector('[data-attachment-id],[data-upload-id],[role="progressbar"],[aria-busy="true"],[data-testid="stop-button"],[data-testid*="attachment"],[data-testid*="file-preview"]')||
         [...form.querySelectorAll('input[type="file"]')].some(el=>el.files?.length))return {invalid:true};
      const value=editor.tagName==='TEXTAREA'?editor.value:editor.textContent;
      if(value&&!staging())return {invalid:true};
    }
    return found||{};
  }
  function identity(el){
    const parts=[];
    for(let node=el;node;node=node.parentElement){
      for(const k of session){
        const value=node.getAttribute?.(k);
        if(value!=null)parts.push({node,k,value});
      }
    }
    return parts;
  }
  function samePin(pin,el){
    if(pin.el!==el)return false;
    const ids=identity(el);
    return pin.ids.length===ids.length&&pin.ids.every(({node,k,value},i)=>
      ids[i].node===node&&ids[i].k===k&&ids[i].value===value);
  }
  // ChatGPT may replace Voice with Send as soon as our text appears.
  // Only the originating job may inspect that exact pinned draft, and
  // this exception never authorizes a click or starting a voice session.
  function staging(){
    const draft=globalThis.__asaChatGPTDraft060;
    return personal&&action==='inspect'&&draft?.id&&id===draft.id+':1'&&!draft.sent&&!draft.invalid&&!draft.touched&&
      draft.expected===expected&&draft.thread===mainThread()&&draft.el.isConnected&&draft.host.contains(draft.el)&&
      (draft.el.tagName==='TEXTAREA'?draft.el.value:draft.el.innerText)===draft.text;
  }
  if(action==='probe'&&rules){
    if(!matchesUrl())return 'moved';
    const view=state();
    const result={voiceReady:!!view.start&&!prior?.step,activeCall:!!view.end||!!prior?.step,endReady:!!view.end};
    if(!personal&&view.end){
      const s=museThread();
      result.endReady=!!s.thread&&(s.pane?s.pane.contains(view.end):
        !!view.end.closest(rules.start.container));
    }
    // Explain only observations. A disabled button does not identify the cause,
    // and a hidden Muse sidebar does not prove which chat is selected.
    if(!result.voiceReady&&!result.activeCall){
      if(!personal){
        const thread=museThread();
        if(document.querySelector('[aria-modal="true"],dialog[open]'))result.reason='dialog-open';
        else if(thread.reason)result.reason=thread.reason;
        else if(view.reason==='voice-disabled'||view.reason==='log-unavailable')result.reason=view.reason;
        else result.reason=view.invalid?'voice-unverified':'voice-missing';
      }
      else if(['voice-disabled','voice-limit','voice-unverified'].includes(view.reason))result.reason=view.reason;
      else if(view.reason==='multiple')result.reason='voice-unverified';
      else if(personal&&view.invalid&&!view.reason)result.reason='voice-composer';
      else if(personal&&!view.invalid)result.reason='voice-missing';
    }
    return result;
  }
  if(!matchesUrl()){
    if(prior?.id===id)prior.release?.('unknown',false,'moved');
    return reply('moved','moved');
  }
  if(!id)return reply('unknown','owner');
  if(prior?.step)return prior.id===id?reply(prior.step(action),prior.reason):reply('unknown','owner');
  if(prior&&(!prior.lost||prior.id===id))return reply('unknown',prior.reason||'owner');
  let initial;
  try{initial=state();}catch{return reply('unknown','exception');}
  if(staging()&&!initial.end&&!initial.invalid&&mainThread()&&!document.querySelector('[aria-modal="true"],dialog[open]'))return 'idle';
  if(!initial.start)return reply('unknown',initial.reason||(initial.end?'busy':'missing'));
  if(action!=='start')return reply('idle');

  const o={id,pin:null,expires:Date.now()+18000,closing:false,thread:rules?mainThread():null,scope:initial.scope};
  const modernShell=o.scope?.shell;
  const controlSelector='[data-hatch-voice-call-control="true"]';
  const pillSelector='[data-hatch-voice-call-pill="true"]';
  // Never adopt a call panel already present before our own start.
  if(modernShell&&(document.querySelectorAll(controlSelector).length||
       document.querySelectorAll(pillSelector).length))return reply('unknown','busy');
  function floatingEnd(el){
    if(!modernShell||!el||modernShell.isConnected===false)return null;
    const controls=document.querySelectorAll(controlSelector),pills=document.querySelectorAll(pillSelector);
    if(controls.length!==1||pills.length!==1)return null;
    const panel=controls[0],pill=pills[0],
      bounds=panel.closest('[data-hatch-voice-control-bounds="true"]');
    const bar=el.closest('[data-testid="voice-video-controls"][data-video-control="true"]');
    // Observed Muse video call panel, sibling of chat inside same shell.
    if(!bounds||!bar||!modernShell.contains(bounds)||!bounds.contains(panel)||
       !panel.contains(pill)||!pill.contains(bar)||!bar.contains(el)||
       el.closest(controlSelector)!==panel||el.closest(pillSelector)!==pill)return null;
    return panel;
  }
  const toggle=!rules&&initial.start.tagName==='BUTTON'&&initial.start.getAttribute('aria-pressed')==='false'
    ?{el:initial.start,ids:identity(initial.start)}:null;
  globalThis[key]=o;
  const events=['pointerdown','click','keydown'];
  // On losing proof, retain only a tombstone. No future poll, retry or timer
  // may adopt a new end button for this command, even if the old node returns.
  function release(result,notify=false,reason='owner'){
    if(globalThis[key]!==o)return 'unknown';
    if(result==='idle')delete globalThis[key];
    else {o.reason=reason;globalThis[key]={id,lost:true,reason};}
    clearInterval(o.timer);
    o.observer?.disconnect();
    for(const type of events)document.removeEventListener?.(type,manual,true);
    globalThis.removeEventListener?.('pagehide',leave,true);
    if(notify){
      const notice={to:'worker',type:'ownershipLost',id:o.id};
      if(detailed)notice.reason=reason;
      try{globalThis.chrome?.runtime?.sendMessage?.(notice)?.catch(()=>{});}catch{}
    }
    return result;
  }
  function leave(){release('unknown',true,'moved');}
  function click(el){
    o.firing=el;
    try{el.click();}finally{o.firing=null;}
  }
  function manual(event){
    if(event.type==='click'&&event.target===o.firing&&!event.isTrusted){o.firing=null;return;}
    const path=event.composedPath?.()||[event.target];
    const target=event.target?.closest?.(selector)||event.target;
    if(path.some(el=>el===o.pin?.el||el===o.candidate?.el||el===initial.start)||
       ([...document.querySelectorAll(selector)].includes(target)&&!target.closest?.(excluded)&&kind(target))||
       (event.type==='keydown'&&event.key==='Escape'))release('unknown',true,'manual');
  }
  const within=(root,node)=>root===node||!!root?.contains?.(node);
  function removedCallControl(node){
    // No detached text reads. Check whole removed subtrees too, even if
    // Start was removed in that same subtree. A transient, unidentified
    // button not seen in a previous scan cannot safely be ruled out.
    const controls=node.matches?.(selector)?[node]:[];
    for(const el of node.querySelectorAll?.(selector)||[])controls.push(el);
    for(const el of controls){
      const labels=hints.map(k=>el.getAttribute?.(k)).filter(x=>x?.trim());
      if(labels.some(x=>token(x)==='end'))return true;
      if(el===initial.start)continue;
      if(labels.some(token)||session.some(k=>el.getAttribute?.(k)!=null))return true;
      if(!unrelated.has(el)&&!labels.length)return true;
    }
    return false;
  }
  function interrupted(records,firstEnd,closedList=false){
    // Mutation records can include a complete end -> start -> end cycle
    // even when the final element, labels and session ID look unchanged.
    const bound=o.pin?.el||o.candidate?.el;
    for(const m of records){
      // An unlabelled control whose contents changed since the last
      // scan might have been repurposed before removal in this batch.
      if(!bound&&!rules&&(m.type==='characterData'||m.type==='childList')){
        const host=m.type==='characterData'?m.target.parentElement:m.target;
        const control=host?.closest?.(selector);
        if(control)unrelated.delete(control);
      }
      if(m.type==='attributes'){
        const k=m.attributeName;
        if(toggle&&m.target===toggle.el&&(
          (k==='aria-pressed'&&m.oldValue==='true')||(k==='disabled'&&m.oldValue!=null)||
          (o.marker&&hints.includes(k))))return 'transition';
        if(o.marker&&session.includes(k)&&within(m.target,toggle.el))return 'session';
        if(rules&&m.target===o.thread&&(k==='aria-current'||k==='data-testid'||k==='data-hatch-route-key')){if(!(closedList&&k==='aria-current'&&o.thread.isConnected===false))return 'moved';}
        if(o.scope&&((k==='data-hatch-chat-content'&&m.target===o.scope.pane)||
           (k==='data-hatch-route-key'&&m.target===o.scope.route)))return 'moved';
        if(o.scope?.header&&m.target===o.scope.header&&k==='data-testid')return 'moved';
        if(o.scope?.primary&&m.target===o.scope.primary&&k==='data-hatch-link-entry-point')return 'moved';
        if(modernShell&&m.target===modernShell&&k==='data-hatch-full-page-shell')return 'moved';
        if(o.scope?.heading&&((m.target===o.scope.heading&&k==='title')||
           (m.target===o.thread&&(k==='role'||k==='data-pel-click'))))return 'moved';
        if(bound&&session.includes(k)&&within(m.target,bound))return 'session';
        if(o.transient&&session.includes(k)&&within(m.target,o.transient.el))return 'session';
        if(bound&&m.target===bound){
          // Only a pending, never-clickable End may become enabled.
          if(o.candidate&&(
            (k==='disabled'&&m.oldValue!=null&&bound.getAttribute(k)==null)||
            (k==='aria-disabled'&&m.oldValue==='true'&&bound.getAttribute(k)!=='true')))continue;
          return 'transition';
        }
        if(bound&&hidden.includes(k)&&within(m.target,bound))return 'transition';
        if(!bound&&hints.includes(k)&&token(m.oldValue)==='end'&&
          (m.target===initial.start||(!rules&&(m.target===firstEnd||m.target.matches?.(selector)))))return 'transition';
        if(!bound&&!rules&&firstEnd&&m.oldValue!=null&&session.includes(k)&&within(m.target,firstEnd))return 'session';
      }else if(m.type==='characterData'){
        if(o.scope?.heading&&within(o.scope.heading,m.target))return 'moved';
        if(bound&&within(bound,m.target))return 'transition';
      }else if(m.type==='childList'){
        if(o.scope?.heading&&within(o.scope.heading,m.target))return 'moved';
        if(bound&&within(bound,m.target))return 'transition';
        for(const node of m.removedNodes||[]){
          if(o.marker&&within(node,toggle.el))return 'replaced';
          if(bound&&within(node,bound))return 'replaced';
          if(o.transient&&within(node,o.transient.el))return 'replaced';
          if(rules&&within(node,o.thread)&&!(closedList&&o.thread.isConnected===false))return 'moved';
          if(o.scope?.heading&&within(node,o.scope.heading)&&!(closedList&&o.thread.isConnected===false))return 'moved';
          if(modernShell&&within(node,modernShell))return 'moved';
          if(o.floating&&within(node,o.floating))return 'replaced';
          if(o.scope&&(within(node,o.scope.log)||(o.scope.route&&within(node,o.scope.route))||
             (o.scope.header&&within(node,o.scope.header))))return 'moved';
          if(!bound&&!rules&&removedCallControl(node))return 'transition';
          if(!bound&&rules&&!within(node,initial.start)&&rules.end.ids.some(id=>node.getAttribute?.(rules.action)===id||
            node.querySelector?.('button['+rules.action+'="'+id+'"]')))return 'transition';
        }
      }
    }
    return false;
  }
  // All paths, including the independent expiration timer, use this one check.
  function step(request,records=[]){
    if(globalThis[key]!==o)return 'unknown';
    const lost=reason=>release('unknown',request==='watch'||request==='observe',reason);
    try{
      if(location.href!==expected||personal&&mainThread()!==o.thread)return lost('moved');
      let scope=null;
      if(o.scope){
        scope=museThread(undefined,o.scope);
        if(scope.reason)return lost(scope.reason);
        if(scope.route!==o.scope.route||scope.pane!==o.scope.pane||scope.shell!==o.scope.shell)return lost('muse-route');
        if(scope.log!==o.scope.log)return lost('muse-log');
        if(scope.primary!==o.scope.primary||scope.thread!==o.thread||scope.heading!==o.scope.heading)return lost('muse-marker');
        if(o.scope.header?.isConnected===false)return lost('moved');
      }
      const view=state(o.pin?null:initial.start,toggle,o.scope),now=Date.now();
      if(o.scope&&(view.end||view.candidate)){
        const {pane,header}=o.scope, observedEnd=view.end||view.candidate;
        const inside=pane?pane.contains(observedEnd):!!header&&observedEnd.closest(rules.start.container)===header;
        if(!inside||scope?.closedList||o.floating){
          const floating=floatingEnd(observedEnd);
          if(!floating||(o.floating&&o.floating!==floating))return lost('muse-panel');
          o.floating=floating;
        }
      }
      if(o.pin&&view.start)return release('idle');
      const queued=o.observer?.takeRecords?.()||[];
      if(view.invalid)return lost(view.reason||'conflict');
      if(o.marker&&!view.marker)return lost('replaced');
      const end=view.end||view.candidate||view.waitingEnd;
      const reason=interrupted(records,end,scope?.closedList)||interrupted(queued,end,scope?.closedList);
      if(reason)return lost(reason);
      if(o.transient&&!samePin(o.transient,end))return lost('replaced');
      if(view.waitingEnd){
        if(o.pin||o.candidate)return lost('conflict');
        if(!o.transient)o.transient={el:end,ids:identity(end)};
        if(now>=o.expires||request==='end')return lost('unconfirmed');
        return 'pending';
      }
      if(o.transient){
        if(!view.end&&!view.candidate)return lost('replaced');
        o.transient=null;
      }
      if(view.marker)o.marker=true;
      const bound=o.pin||o.candidate;
      if(bound&&!samePin(bound,end))return lost(bound.el===end?'session':'replaced');
      if(!o.pin){
        // Cancellation or timeout is not permission to claim an unobserved call.
        if(request==='end')return lost('unconfirmed');
        if(now>=o.expires)return lost('start-timeout');
        if(!view.end){
          if(view.start&&view.start!==initial.start)return lost('replaced');
          if(view.candidate&&!o.candidate)o.candidate={el:end,ids:identity(end)};
          return 'pending';
        }
        o.pin=o.candidate||{el:view.end,ids:identity(view.end)};
        o.candidate=null;
      }
      if(o.closing)return now>=o.expires?lost('end-timeout'):'ending';
      if(request==='end'||now>=o.expires){
        o.closing=true;o.expires=now+5000;
        click(o.pin.el);
        return 'ending';
      }
      if(request==='poll')o.expires=now+18000;
      return 'active';
    }catch{return lost('exception');}
  }
  o.step=step;o.release=release;
  try{
    for(const type of events)document.addEventListener?.(type,manual,true);
    globalThis.addEventListener?.('pagehide',leave,true);
    if(typeof MutationObserver==='function'){
      o.observer=new MutationObserver(records=>step('observe',records));
      o.observer.observe(document,{subtree:true,childList:true,characterData:true,
        attributes:true,attributeOldValue:true,attributeFilter:[...hints,...session,...toggles,...hidden]});
    }
    o.timer=setInterval(()=>step('watch'),1000);
    click(initial.start);
    return reply(step('observe')==='unknown'?'unknown':'started',o.reason);
  }catch{return reply(release('unknown',false,'exception'),o.reason);}
}
