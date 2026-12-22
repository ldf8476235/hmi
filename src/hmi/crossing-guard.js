// A GPS fix alone cannot distinguish decks. Never commit a transverse
// heading as the last valid pose: it would also turn the chase camera.
const transverse=Math.cos(55*Math.PI/180);
export const aligned=Math.cos(30*Math.PI/180);

export function crossingGuard(){
  let hidden=false,recovery=null;
  function reset(){
    hidden=false;
    recovery=null;
  }

  function observe({pose,side,alignment,at,now}){
    if(!hidden){
      // The opposite carriageway is handled by the normal U-turn tracker.
      if(Number.isFinite(alignment)&&Math.abs(alignment)<=transverse)hidden=true;
      return hidden;
    }
    if(!pose||!Number.isFinite(alignment)||alignment<aligned){
      recovery=null;
      return true;
    }
    if(!recovery||recovery.side!==side||at-recovery.last>600||now-recovery.arrived>600){
      recovery={side,count:0,start:at,firstArrival:now};
    }
    recovery.last=at;
    recovery.arrived=now;
    recovery.count++;
    if(recovery.count>=3&&at-recovery.start>=150&&now-recovery.firstArrival>=150)reset();
    return hidden;
  }
  return {observe,reset};
}
