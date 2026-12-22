
import {stations,startName,endName,lengthM,forward,lateral,oppositeX} from '../section.js';
import {ways} from '../corridor-network.js';

const w=510,h=250;
const full=stations.at(-1).along;
const project=([x,z])=>{
  const t=-z/full;
  return [55+400*t-x*.014,174-102*t+x*.029];
};
const route=stations.map(p=>[p.x,-p.along]);
const nearby=ways.filter(f=>['river','motorway_link','secondary','trunk','tertiary','residential'].includes(f.type))
  .map(f=>({points:f.points.map(project),river:f.type==='river',major:f.type==='motorway_link'||f.type==='trunk'}));
let base;
let baseTheme;
function path(ctx,points,ink,width){
  if(!points.length)return;
  ctx.beginPath();ctx.moveTo(...points[0]);
  for(const point of points.slice(1))ctx.lineTo(...point);
  ctx.strokeStyle=ink;ctx.lineWidth=width;ctx.lineCap='round';ctx.lineJoin='round';ctx.stroke();
}
const at=(distance,side=1)=>project([(side===-1?oppositeX:lateral)(distance),-forward(distance)]);
const colors={
  day:{terrain:'#eef6f0',shade:'#adccc6',water:'#5796ab',major:'#799398',local:'#a0b5b59c',road:'#415f67',edge:'#f6ffff',guidance:'#116dac',text:'#24434a'},
  dusk:{terrain:'#f1e4d4',shade:'#bdb4a4',water:'#648c9a',major:'#948b82',local:'#ab9e8ca0',road:'#544e4a',edge:'#fff6e9',guidance:'#215f8a',text:'#3e3730'},
  night:{terrain:'#223449',shade:'#111b27',water:'#3e7493',major:'#7996aeaa',local:'#90a4bd55',road:'#5e7489',edge:'#92acbd',guidance:'#79ddff',text:'#e4f2f8'}
};
function background(theme,paint){
  if(base&&baseTheme===theme)return base;
  base=document.createElement('canvas');base.width=w;base.height=h;baseTheme=theme;
  const ctx=base.getContext('2d');
  const ground=ctx.createLinearGradient(0,0,0,h);
  ground.addColorStop(0,paint.terrain);ground.addColorStop(1,paint.shade);
  ctx.fillStyle=ground;ctx.fillRect(0,0,w,h);
  for(const f of nearby) if(f.river)path(ctx,f.points,paint.water,2.9);
  for(const f of nearby) if(!f.river)path(ctx,f.points,f.major?paint.major:paint.local,f.major?2:1.15);
  const main=route.map(project);
  path(ctx,main.map(([x,y])=>[x,y+5]),'#0c293056',11);
  path(ctx,main,paint.edge,12);
  path(ctx,main,paint.road,8);
  ctx.font='650 19px "Microsoft YaHei UI",sans-serif';ctx.fillStyle=paint.text;
  for(const [station,name] of [[0,startName],[lengthM,endName]]){
    const [x,y]=at(station);
    ctx.beginPath();ctx.arc(x,y,4.5,0,2*Math.PI);ctx.fill();
    ctx.textAlign=station===0?'left':'right';
    ctx.fillText(name,x+(station===0?-14:16),y+(station===0?29:-14));
  }
  return base;
}
export function overviewEvents(frame){
  if(!frame.precise||!frame.mapReady)return [];
  const isOnRoute=e=>e.located!==false&&Number.isFinite(e.from)&&Number.isFinite(e.to)&&e.from<=lengthM&&e.to>=0;
  const local=frame.events.filter(isOnRoute).map(e=>({...e,inRange:true}));
  const ids=new Set(local.map(e=>e.id));
  const beyond=(frame.horizon??[]).filter(e=>isOnRoute(e)&&!ids.has(e.id))
    .map(e=>({...e,inRange:false})).sort((a,b)=>a.from-b.from);
  return [...local,...beyond];
}
const eventPalette={
  warning:{fill:'#a95717',edge:'#fff5e4'},danger:{fill:'#a82d45',edge:'#ffe9ec'},
  water:{fill:'#146b97',edge:'#e2f7ff'},open:{fill:'#167758',edge:'#defaf0'}
};
function drawEventSymbol(ctx,event,x,y,ink,radius){
  const u=radius*.53;
  ctx.save();ctx.translate(x,y);ctx.scale(u/8,u/8);
  ctx.strokeStyle=ink;ctx.lineWidth=2.7;ctx.lineJoin='round';ctx.lineCap='round';
  ctx.beginPath();
  if(event.type==='water'){
    ctx.moveTo(-8,-3);ctx.bezierCurveTo(-5,-8,-2,2,1,-3);ctx.bezierCurveTo(4,-8,6,2,9,-3);
    ctx.moveTo(-8,4);ctx.bezierCurveTo(-5,-1,-2,9,1,4);ctx.bezierCurveTo(4,-1,6,9,9,4);
  }else if(event.type==='work'||event.type==='maint'){
    ctx.moveTo(-7,6);ctx.lineTo(0,-7);ctx.lineTo(7,6);ctx.closePath();
    ctx.moveTo(-2,1);ctx.lineTo(2,1);
  }else if(event.tone==='open'){
    ctx.moveTo(0,7);ctx.lineTo(0,-7);
    ctx.moveTo(-5,-2);ctx.lineTo(0,-7);ctx.lineTo(5,-2);
  }else{
    ctx.moveTo(0,-7);ctx.lineTo(0,1);ctx.moveTo(0,6);ctx.lineTo(0,6.3);
  }
  ctx.stroke();ctx.restore();
}
function drawEventPin(ctx,marker,selected){
  const {event,x,y,head}=marker;
  const {fill,edge}=eventPalette[event.tone]??eventPalette.warning;
  const live=event.inRange;
  path(ctx,[[x,y],[x,head]],edge,live?4:3);
  path(ctx,[[x,y],[x,head]],fill,live?2:1.3);
  ctx.save();
  ctx.shadowColor='#13242a88';ctx.shadowBlur=live?6:3;ctx.shadowOffsetY=2;
  ctx.fillStyle=live?fill:edge;ctx.strokeStyle=live?edge:fill;ctx.lineWidth=live?2.6:1.55;
  const radius=live?12:10;
  ctx.beginPath();ctx.arc(x,head,radius,0,2*Math.PI);ctx.fill();
  ctx.shadowBlur=0;ctx.shadowOffsetY=0;ctx.stroke();
  if(selected){
    ctx.beginPath();ctx.arc(x,head,radius+3.8,0,2*Math.PI);
    ctx.strokeStyle=fill;ctx.lineWidth=1.8;ctx.stroke();
  }
  drawEventSymbol(ctx,event,x,head,live?edge:fill,radius);
  ctx.restore();
}
export function drawOverview(canvas,frame,theme,events,selected){
  const ctx=canvas.getContext('2d'),paint=colors[theme]??colors.day;
  ctx.clearRect(0,0,w,h);ctx.drawImage(background(theme,paint),0,0);
  if(!frame.precise)return [];
  const side=frame.side??1;
  const aheadStations=stations.filter(p=>side*(p.metre-frame.position)>0);
  if(side===-1)aheadStations.reverse();
  const upcoming=[at(frame.position,side),...aheadStations.map(p=>at(p.metre,side))];
  path(ctx,upcoming,paint.guidance,5);
  for(const event of [...events].reverse()){
    const from=Math.max(0,event.from),to=Math.min(event.to,lengthM),palette=eventPalette[event.tone]??eventPalette.warning;
    if(to-from>4&&event.inRange){
      const side=event.side??1;
      const range=[at(from,side),...stations.filter(p=>p.metre>from&&p.metre<to).map(p=>at(p.metre,side)),at(to,side)];
      path(ctx,range,palette.edge,12);path(ctx,range,palette.fill,7);
    }
  }
  const pins=[];
  for(const event of events){
    const [x,y]=at(Math.max(0,(event.side===-1?event.to:event.from)),event.side);
    const head=[y-25,y-51,y+26,y+51].find(level=>level>=15&&level<=h-15
      &&!pins.some(pin=>Math.hypot(pin.x-x,pin.head-level)<24));
    if(head==null)continue;
    const marker={event,x,y,head};
    pins.push(marker);drawEventPin(ctx,marker,selected===event.id);
  }
  const point=frame.reportedPoint?project([frame.reportedPoint.x,frame.reportedPoint.z]):at(frame.position,side);
  const onRamp=frame.reportedPoint&&Number.isFinite(frame.reportedPoint.y);
  const look=delta=>onRamp?project([frame.reportedPoint.x-delta*Math.sin(frame.egoYaw),
    frame.reportedPoint.z-delta*Math.cos(frame.egoYaw)]):at(Math.max(0,Math.min(lengthM,frame.position+side*delta)),side);
  const ahead=look(40),behind=look(-40);
  const angle=Math.atan2(ahead[1]-behind[1],ahead[0]-behind[0]);
  ctx.save();ctx.translate(...point);ctx.rotate(angle);
  ctx.shadowColor='#13242a88';ctx.shadowBlur=8;ctx.shadowOffsetY=3;
  ctx.fillStyle='#f8feff';ctx.beginPath();ctx.moveTo(15,0);ctx.lineTo(-9,-9);ctx.lineTo(-6,0);ctx.lineTo(-9,9);ctx.closePath();ctx.fill();
  ctx.shadowBlur=0;ctx.shadowOffsetY=0;ctx.fillStyle=paint.guidance;
  ctx.beginPath();ctx.moveTo(8,0);ctx.lineTo(-5,-5);ctx.lineTo(-2.5,0);ctx.lineTo(-5,5);ctx.closePath();ctx.fill();ctx.restore();
  return pins;
}

