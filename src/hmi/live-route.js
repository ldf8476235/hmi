import routes from '../extended-routes.js';
import {worldPoint} from '../section.js';
import {bayLocation} from '../road-bays.js';

// Forward GCJ-02 displacement at a WGS84 point, in degrees.
function gcjOffset(longitude,latitude){
  const x=longitude-105,y=latitude-35,rad=Math.PI/180;
  const sin=t=>Math.sin(t*Math.PI);
  const common=(20*sin(6*x)+20*sin(2*x))*2/3;
  const east=300+x+2*y+.1*x*x+.1*x*y+.1*Math.sqrt(Math.abs(x))+common
    +(20*sin(x)+40*sin(x/3)+150*sin(x/12)+300*sin(x/30))*2/3;
  const north=-100+2*x+3*y+.2*y*y+.1*x*y+.2*Math.sqrt(Math.abs(x))+common
    +(20*sin(y)+40*sin(y/3)+160*sin(y/12)+320*sin(y/30))*2/3;
  const e2=.006693421622965943,lat=latitude*rad;
  const w=1-e2*Math.sin(lat)**2;
  const radius=6378245/Math.sqrt(w);
  return [east/(rad*radius*Math.cos(lat)),north*w/(rad*radius*(1-e2))];
}

// Solve WGS84 + offset(WGS84) = reported GCJ-02 for the G18 corridor.
export function toWgs84(longitude,latitude){
  let lon=longitude,lat=latitude;
  for(let i=0;i<6;i++){
    const [dx,dy]=gcjOffset(lon,lat);
    const nextLon=longitude-dx,nextLat=latitude-dy;
    const change=Math.max(Math.abs(nextLon-lon),Math.abs(nextLat-lat));
    lon=nextLon;
    lat=nextLat;
    if(change<1e-9)break;
  }
  return [lon,lat];
}

export const socketBase=()=>location.protocol==='https:'?'wss://'+location.host:'ws://222.222.182.203:20001';

// Compare both carriageways on the first valid vehicle position, without blocking page startup.
export function matchRoute({longitude,latitude,heading,speed},{coordinateSystem=true,strict=false}={}){
  if(!Number.isFinite(longitude)||!Number.isFinite(latitude))return;
  const bearing=Number.isFinite(heading)&&heading>=0&&heading<360&&speed!==0?heading*Math.PI/180:null;
  if(strict&&(bearing===null||!Number.isFinite(speed)||speed<=0))return;
  let best=Infinity,result;
  const gcj=coordinateSystem!==false;
  const [lon,lat]=gcj?toWgs84(longitude,latitude):[longitude,latitude];
  const bay=bayLocation(...worldPoint([lon,lat]));
  if(bay&&!strict)return {direction:bay.direction,gcj};
  const scale=111320*Math.cos(lat*Math.PI/180);
  const closest=[];
  for(const direction of ['east','west']){
    const line=routes[direction].lineWGS84;
    let nearest=null;
    for(let i=1;i<line.length;i++){
      const [x,y]=line[i-1],dx=(line[i][0]-x)*scale,dy=(line[i][1]-y)*111100;
      const length2=dx*dx+dy*dy;
      if(!length2)continue;
      const u=(lon-x)*scale,v=(lat-y)*111100;
      const t=Math.max(0,Math.min(1,(u*dx+v*dy)/length2));
      const distance=Math.hypot(u-dx*t,v-dy*t);
      const alignment=bearing===null?1:Math.cos(bearing-Math.atan2(dx,dy));
      if(strict){
        if(!nearest||distance<nearest.distance)nearest={direction,distance,alignment};
        continue;
      }
      if(distance>15)continue;
      const score=distance+6*(1-alignment);
      if(score<best){best=score;result={direction,gcj};}
    }
    if(nearest)closest.push(nearest);
  }
  if(strict&&closest.length===2){
    closest.sort((a,b)=>a.distance-b.distance);
    const [first,other]=closest;
    if((first.distance<=15||bay?.direction===first.direction)&&other.distance-first.distance>=3&&first.alignment>=.5&&first.distance<best){
      best=first.distance;result={direction:first.direction,gcj};
    }
  }
  return result;
}

// A single heading reversal or GPS jump does not prove a carriageway change.
export function routeSwitchTracker(direction){
  let pending=null;
  return {
    reset(){pending=null;},
    observe({label,value,now,coordinateSystem}){
      const fix=label==='未匹配当前路段'?matchRoute(value,{coordinateSystem,strict:true}):null;
      if(!fix||fix.direction===direction){pending=null;return;}
      const time=value.timestamp;
      if(pending&&time<=pending.last)return;
      if(!pending||pending.gcj!==fix.gcj||time-pending.last>2500||now-pending.lastArrival>2500){
        pending={gcj:fix.gcj,start:time,last:time,arrived:now,lastArrival:now,count:1};
        return;
      }
      pending.last=time;
      pending.lastArrival=now;
      if(++pending.count>=3&&time-pending.start>=700&&now-pending.arrived>=700){
        pending=null;
        return fix.direction;
      }
    }
  };
}
