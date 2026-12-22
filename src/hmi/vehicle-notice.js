const OUTSIDE_CONFIRM_MS=1000;

export function vehicleNotice(el,state,invalidate,{
  start=setInterval,stop=clearInterval,reduced=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}={}){
  let current,timer,outsideSince=null,lastOutside=null;
  function set(next){
    outsideSince=lastOutside=null;
    if(current===next)return;
    current=next;
    if(timer!==undefined){stop(timer);timer=undefined;}
    state.egoOutside=next==='outside';
    state.egoBlinkHidden=false;
    el.hidden=next==='ready';
    el.dataset.state=next;
    if(next==='outside')el.textContent='车辆当前位置脱离高精度地图';
    if(next==='offline')el.textContent='车辆离线';
    if(state.egoOutside)timer=start(()=>{
      const hidden=!reduced()&&!state.egoBlinkHidden;
      if(hidden===state.egoBlinkHidden)return;
      state.egoBlinkHidden=hidden;
      invalidate();
    },550);
    invalidate();
  }
  return {set,update(label,point,now=performance.now()){
    const hasPosition=Number.isFinite(point.longitude)&&Number.isFinite(point.latitude);
    if(label==='未匹配当前路段'){
      // A telemetry-only packet neither locates the car nor clears its notice.
      if(!hasPosition||!state.offRoad)return;
      if(state.offRoad.nearMap){
        set('ready');
        return;
      }
      if(current==='outside')return;
      if(outsideSince===null||now-lastOutside>OUTSIDE_CONFIRM_MS||now<lastOutside){
        set('ready');
        outsideSince=now;
      }
      lastOutside=now;
      if(now-outsideSince>=OUTSIDE_CONFIRM_MS)set('outside');
      return;
    }
    set('ready');
  }};
}
