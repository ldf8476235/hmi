// Start this HD release at full quality even where previous builds stored lite.
// Leave the old preference intact for rollback and remember subsequent choices.
const key='rw-render-quality-v2';
const fpsKey='rw-render-fps-limit';
const validFps=value=>value===30||value===60||value===120;
const valid=value=>value==='auto'||value==='high'||value==='lite'||value==='ultra';
export function initialRenderQuality(){
  try{
    const saved=localStorage.getItem(key);
    if(valid(saved))return saved;
  }catch{} // Private browsing and offline file:// may disable storage.
  return 'high';
}
export function initialFpsLimit(){
  try{
    const saved=Number(localStorage.getItem(fpsKey));
    if(validFps(saved))return saved;
  }catch{}
  return 60;
}
export function createFrameGate(initial=60){
  let interval=1000/(validFps(initial)?initial:60),next=null;
  return {
    reset(){next=null;},
    setLimit(value){if(validFps(value)){interval=1000/value;next=null;}},
    allow(now){
      if(next!==null&&now+.75<next)return false;
      // Keep the phase across refresh rates; after a missed slot, don't replay it.
      next=next===null||now-next>=interval?now+interval:next+interval;
      return true;
    }
  };
}
export function bindRenderQuality(world){
  const select=document.querySelector('#renderQuality');
  select.value=initialRenderQuality();
  select.disabled=false;
  let edit=0;
  async function apply(value,remember=false){
    const mine=++edit;
    const effective=await world.setQuality(value);
    if(mine!==edit)return;
    select.value=valid(effective)?effective:value;
    if(remember)try{localStorage.setItem(key,select.value);}catch{}
  }
  if(select.value==='ultra')void apply('ultra');
  select.addEventListener('change',()=>{
    if(valid(select.value))void apply(select.value,true);
  });
  const fps=document.querySelector('#renderFpsLimit');
  fps.value=String(initialFpsLimit());
  fps.disabled=false;
  fps.addEventListener('change',()=>{
    const value=Number(fps.value);
    if(!validFps(value))return;
    world.setFpsLimit(value);
    try{localStorage.setItem(fpsKey,fps.value);}catch{}
  });
  window.addEventListener('storage',event=>{
    if(event.key===key||event.key===null){
      select.value=initialRenderQuality();
      void apply(select.value);
    }
    if(event.key===fpsKey||event.key===null){
      fps.value=String(initialFpsLimit());
      world.setFpsLimit(Number(fps.value));
    }
  });
}
export function qualityLevel(mode,autoStart){
  return mode==='high'||mode==='ultra'?0:mode==='lite'?2:autoStart;
}
export function renderScale(mode,dpr,area,hmi){
  if(mode==='ultra')return Math.min(dpr,3,Math.sqrt(8_300_000/area));
  const cap=mode==='high'?1.55:mode==='lite'?1:hmi?1:1.55;
  return Math.min(dpr,cap,Math.sqrt(2150000/area));
}
export function createFrameMeter(publish){
  let start=null,last=null,frames=0;
  function reset(){
    if(start!==null)publish('— FPS');
    start=last=null;frames=0;
  }
  return {
    reset,
    skip(now){if(last!==null&&now-last>500)reset();},
    render(now){
      last=now;
      if(start===null){start=now;return;}
      ++frames;
      const elapsed=now-start;
      if(elapsed<750)return;
      publish(Math.max(1,Math.round(1000*frames/elapsed))+' FPS');
      start=now;frames=0;
    }
  };
}
