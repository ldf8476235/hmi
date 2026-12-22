// Filter only the vertical part of the view. Keep the horizontal camera
// anchor tied to the displayed fix, including while entering the mainline.
export function liveCameraProfile(){
  let last=null;
  function reset(){last=null;}
  function update(x,y,z,slope,now){
    const target=Math.max(-.085,Math.min(.085,slope));
    if(!last||now-last.time>500||Math.hypot(x-last.x,z-last.z)>15||Math.abs(y-last.height)>1.5){
      last={x,z,time:now,height:y,grade:target};
    }else{
      const dt=Math.max(0,Math.min(.1,(now-last.time)/1000));
      // Follow elevation quickly; changes of pitch have much more leverage
      // over a chase camera, so ease them in over a longer interval.
      last.height+=(y-last.height)*(1-Math.exp(-14*dt));
      last.grade+=(target-last.grade)*(1-Math.exp(-4.5*dt));
      last.x=x;last.z=z;last.time=now;
    }
    if(Math.abs(last.height-y)<.002)last.height=y;
    if(Math.abs(last.grade-target)<.00015)last.grade=target;
    return {height:last.height,grade:last.grade,pending:last.height!==y||last.grade!==target};
  }
  return {update,reset};
}
