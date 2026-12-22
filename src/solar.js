// Representative seasonal solar paths at the G18 corridor, in China Standard Time.
const rad=Math.PI/180, twoPi=2*Math.PI;
const lat=39.17*rad, sinL=Math.sin(lat),cosL=Math.cos(lat);
const noon=720+(120-116.19)*4;
const sunDeclination={spring:0,summer:23.44,autumn:0,winter:-23.44};
const wrap=m=>((m%1440)+1440)%1440;
const smooth=(a,b,x)=>{const q=Math.max(0,Math.min(1,(x-a)/(b-a)));return q*q*(3-2*q);};
export function solarPreset(mode,season){
  const dec=(sunDeclination[season]??0)*rad;
  const H=Math.acos((Math.sin(1.4*rad)-sinL*Math.sin(dec))/(cosL*Math.cos(dec)));
  return mode==='dawn'?Math.round(noon-H*720/Math.PI):
    mode==='dusk'?Math.round(noon+H*720/Math.PI):mode==='night'?0:720;
}
export function solarAt(minutes,season,roadNorth,dest){
  const dec=(sunDeclination[season]??0)*rad;
  const sinD=Math.sin(dec),cosD=Math.cos(dec);
  const H=(wrap(minutes)-noon)*twoPi/1440;
  const E=-cosD*Math.sin(H), N=cosL*sinD-sinL*cosD*Math.cos(H);
  const U=sinL*sinD+cosL*cosD*Math.cos(H);
  dest.x=E*Math.cos(roadNorth)-N*Math.sin(roadNorth);
  dest.y=U;
  dest.z=-E*Math.sin(roadNorth)-N*Math.cos(roadNorth);
  const a=Math.asin(Math.max(-1,Math.min(1,U)))/rad;
  const twilight=smooth(-12,-2,a)*(1-smooth(1.5,17,a));
  return {elevation:a,day:smooth(-5,20,a),night:1-smooth(-13,0,a),twilight,
    direct:smooth(-.75,3.9,a)*(.45+.55*smooth(0,33,a)),
    disk:smooth(-.63,.04,a),warm:1-smooth(0,19,a)};
}
export const minuteValue=n=>Math.floor(wrap(n));
export function parseClock(s){
  const match=/^(\d{1,2}):(\d{2})$/.exec(s??'');
  if(!match)return null;
  const h=Number(match[1]),m=Number(match[2]);
  return h===24&&m===0 ? 0 : h<24&&m<60 ? h*60+m : null;
}
export function formatClock(minutes){
  const m=minuteValue(minutes);
  return String(m/60|0).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
}
