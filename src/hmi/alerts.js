
const symbols={
  slow:'M4 12l2-5h12l2 5v6H4v-6Zm0 0h16M7 15h2m6 0h2M6 18v2m12-2v2',
  flow:'M7 11h10l2 3v4H5v-4l2-3Zm0 0 1.5-3h7L17 11M8 15h.01m8 0h.01M3 5h6m6 0h6',
  merge:'M8 20V4m-4 4 4-4 4 4m6 12v-4c0-4-5-5-10-6',
  blind:'M3 12s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6Zm7 0a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z',
  work:'M4 20h16L12 4 4 20Zm4-4h8m-6-4h4',
  maint:'M3 8h10v9H3V8Zm10 3h4l4 4v2h-8M7 17v2m10-2v2M5 5h6',
  accident:'M5 18h14l-7-13-7 13Zm7-8v3m0 2.4v.1',
  debris:'m12 4 7 4v8l-7 4-7-4V8l7-4ZM5 8l7 4 7-4m-7 4v8',
  water:'M3 7c3-4 6 4 9 0s6 4 9 0M3 12c3-4 6 4 9 0s6 4 9 0M3 17c3-4 6 4 9 0s6 4 9 0',
  slope:'m3 19 7-14 3 5 3-2 5 11H3Zm6-3 2-2m3 1 1 1',
  open:'M5 19V5m5 14V5m4 5 4-4 4 4m-4-4v11',
  closed:'M4 8h16v8H4V8Zm4 2-2 4m7-4-2 4m7-4-2 4M7 16v4m10-4v4',
  braking:'M8 3h8l5 5v8l-5 5H8l-5-5V8l5-5Zm4 4v6m0 3v.1',
  info:'M12 8v.1m0 3v6m9-5a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'
};

export function alertIdentity(event,assist){
  if(assist==='AEB'&&event.type==='debris')return 'braking';
  if(event.tone==='open')return 'open';
  if(event.closed!=null)return 'closed';
  return Object.hasOwn(symbols,event.type)?event.type:'info';
}

export function alertGlyph(id){
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+symbols[id]+'"/></svg>';
}

export function alertStack(container,voice){
  const seen=new Set();
  let latestId=null,card=null;
  const speech=window.speechSynthesis;
  const voiceKey='rw-g18-twin-voice';
  // Default on for a fresh browser, but respect the user's mute on reload.
  voice.checked=true;
  try{voice.checked=localStorage.getItem(voiceKey)!=='off';}catch{}
  voice.disabled=!speech;
  voice.onchange=()=>{
    try{localStorage.setItem(voiceKey,voice.checked?'on':'off');}catch{}
    speech?.cancel();
    if(card)card.spoken=null;
  };
  return frame=>{
    let event;
    if(frame.liveEvents){
      const present=new Set(frame.events.map(e=>e.id));
      for(const id of seen)if(!present.has(id))seen.delete(id);
      const active=frame.events.filter(e=>!e.stale);
      // Live snapshots are newest first. A refresh of a superseded event
      // must not replace the newest arrival or resurrect an old banner.
      const incoming=active.find(e=>!seen.has(e.id));
      for(const e of active)seen.add(e.id);
      if(incoming)latestId=incoming.id;
      event=active.find(e=>e.id===latestId);
      if(!present.has(latestId))latestId=null;
    }else{
      seen.clear();
      latestId=null;
      event=frame.events.at(-1);
    }
    container.hidden=!event;
    if(!event){
      if(card){
        card.node.remove();
        if(voice.checked)speech?.cancel();
        card=null;
      }
      return;
    }
    if(card?.id!==event.id){
      card?.node.remove();
      const node=document.createElement('div'),icon=document.createElement('span'),title=document.createElement('strong');
      node.className='alert-card';
      icon.className='alert-icon';
      icon.setAttribute('aria-hidden','true');
      node.append(icon,title);
      container.append(node);
      card={id:event.id,node,icon,title};
    }
    const icon=alertIdentity(event,frame.assist);
    if(card.node.dataset.icon!==icon){
      card.node.dataset.icon=icon;
      card.icon.innerHTML=alertGlyph(icon);
    }
    if(card.node.dataset.tone!==event.tone)card.node.dataset.tone=event.tone;
    if(card.title.textContent!==event.title)card.title.textContent=event.title;
    if(speech&&voice.checked&&card.spoken!==event.title){
      const msg=new SpeechSynthesisUtterance(event.title);
      msg.lang='zh-CN';
      speech.speak(msg);
      card.spoken=event.title;
    }
  };
}
