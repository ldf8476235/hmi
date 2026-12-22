// Use arrival time for expiry, independent of the device clock.
export const PERCEPTION_HOLD_MS=800;

export function observationExpired(track,now){
  return now-track.seenAt>=PERCEPTION_HOLD_MS;
}

const BUFFER_MS=150;
const GAP_MS=400;
const mix=(a,b,t)=>a+(b-a)*t;

// One timeline per vehicle. Only display poses enter this queue, never telemetry.
export function vehicleMotion(roadHeading,sampleRamp,mainHeight){
  const samples=[];
  function push(pose,at,now){
    const last=samples.at(-1);
    const point=pose.reportedPoint;
    if(last&&at<=last.at)return;
    const gap=last?at-last.at:0;
    let due=now+BUFFER_MS;
    if(last){
      const jump=Math.hypot(point.x-last.point.x,point.z-last.point.z);
      const changed=pose.side!==last.pose.side;
      if(changed||gap>GAP_MS||now-last.arrival>GAP_MS||jump>Math.max(12,gap*.09)){
        samples.length=0;
      }else{
        // Keep source intervals through network jitter. Correct clock drift gradually.
        const expected=last.due+gap;
        const adjustment=Math.max(-gap*.04,Math.min(gap*.04,due-expected));
        due=expected+adjustment;
        if(due<=now||due>now+GAP_MS){
          samples.length=0;
          due=now+BUFFER_MS;
        }
      }
    }
    const yaw=roadHeading(pose.position,pose.side)+pose.yawDelta;
    samples.push({pose,point,yaw,at,arrival:now,due});
    while(samples.length>2&&(samples[1].due<=now||samples.length>32))samples.shift();
  }
  function read(now){
    if(!samples.length)return null;
    while(samples.length>1&&samples[1].due<=now)samples.shift();
    const [a,b]=samples;
    if(!b||now<=a.due)return a.pose;
    const t=(now-a.due)/(b.due-a.due);
    const x=mix(a.point.x,b.point.x,t),z=mix(a.point.z,b.point.z,t);
    const angle=b.yaw-a.yaw;
    const yaw=a.yaw+Math.atan2(Math.sin(angle),Math.cos(angle))*t;
    const position=mix(a.pose.position,b.pose.position,t);
    const reportedPoint={x,z};
    if(Number.isFinite(a.point.y)||Number.isFinite(b.point.y)){
      const y0=a.point.y??mainHeight?.(a.pose.position)??b.point.y;
      const y1=b.point.y??mainHeight?.(b.pose.position)??a.point.y;
      reportedPoint.y=mix(y0,y1,t);
      reportedPoint.pitch=mix(a.point.pitch??0,b.point.pitch??0,t);
      // A straight chord between two fixes can cut through a change of grade.
      // Re-sample the rendered triangle without moving the horizontal fix.
      // At a merge the other endpoint is on the main deck. Keep the two
      // known heights instead of picking a different surface mid-transition.
      const onRamp=Number.isFinite(a.point.y)&&Number.isFinite(b.point.y);
      const surface=onRamp&&sampleRamp?.(x,z,yaw+(a.pose.side===-1?Math.PI:0),reportedPoint.y);
      if(surface&&Math.abs(surface.rampY-reportedPoint.y)<1){
        reportedPoint.y=surface.rampY;
        reportedPoint.pitch=surface.rampPitch;
      }
    }
    return {position,reportedPoint,lateral:mix(a.pose.lateral,b.pose.lateral,t),
      yawDelta:yaw-roadHeading(position,a.pose.side),lane:t<.5?a.pose.lane:b.pose.lane};
  }
  return {push,read,pending:()=>samples.length>1,reset(){samples.length=0;}};
}
