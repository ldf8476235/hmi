import * as T from 'three';
import {elevation} from '../roadway.js';
import {lengthM} from '../section.js';
import {alertGlyph,alertIdentity} from './alerts.js';
import {route} from './samples.js';
import {roadPose} from './traffic-safety.js';

const names={
  debris:'遗撒物',work:'施工区',maint:'养护作业',water:'积水区',slope:'边坡风险',
  accident:'事故点',merge:'匝道汇入',flow:'拥堵区',blind:'前方慢车',slow:'低速车辆'
};

export function sceneLabelAnchors(frame){
  if(!frame.precise||!frame.mapReady||frame.egoOutside)return [];
  const side=frame.side??1, ahead=d=>side*(d-frame.position);
  const anchors=[];
  for(const event of frame.events){
    if(event.clear||event.located===false)continue;
    const from=side===1?event.from:event.to,to=side===1?event.to:event.from;
    if(!Number.isFinite(from)||!Number.isFinite(to))continue;
    const near=ahead(from),far=ahead(to);
    if(far<0||near>340)continue;
    const moving=event.targetId?frame.tracks.find(actor=>actor.id===event.targetId):
      event.type==='maint'?frame.support.find(actor=>actor.id==='@maintenance'):
      event.type==='blind'&&!frame.liveEvents?frame.tracks.find(actor=>actor.id==='bg-02'):null;
    const target=(moving?.side??1)===side?moving:null;
    // Stable point objects stay at their actual station. If already driving
    // through a long interval, pin the part of that same interval still ahead.
    const pin=near>=0?from:frame.position+side*Math.min(22,far);
    const lane=event.laneId??route.lanes[event.closed??event.lane];
    if(!target&&!route.lanes.includes(lane))continue;
    const actor=target??{lane,side,lateral:event.lateral,position:Math.max(0,Math.min(lengthM,pin)),kind:'sedan'};
    const distance=ahead(actor.position);
    if(distance<0||distance>340)continue;
    const pose=roadPose(actor);
    const title=event.fcw?'前碰撞预警':names[event.type]??event.short??event.title??'道路事件';
    // Staleness hides the alert banner, not the appearance of the road marker.
    const tone=event.type==='water'?'water':
      event.fcw||event.tone==='danger'||event.closed!=null?'danger':event.tone==='open'?'open':'warning';
    const speed=event.slow&&Number.isFinite(target?.speed)?' · '+Math.round(target.speed)+' km/h':'';
    const metres=Math.round(Math.max(0,target?distance:near));
    const detail=(near<0&&!target?'影响范围内':metres+' m')+speed;
    anchors.push({id:event.id,title,detail,tone,icon:alertIdentity(event,frame.assist),
      x:pose.x,y:elevation(actor.position)+(target?1.15:.12),z:pose.z,metres});
  }
  const priority={danger:0,warning:1,water:1,open:1};
  return anchors.sort((a,b)=>priority[a.tone]-priority[b.tone]||a.metres-b.metres);
}

const edge=8,gap=8;
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const overlaps=(a,b)=>a.left<b.right+gap&&a.right>b.left-gap&&a.top<b.bottom+gap&&a.bottom>b.top-gap;

function placeCard(x,y,w,h,width,height,occupied){
  if(w+2*edge>width||h+2*edge>height)return null;
  const rect=(left,top)=>({left,top,right:left+w,bottom:top+h});
  const centered=clamp(x-w/2,edge,width-w-edge);
  const above=y-h-18,below=y+18;
  const candidates=[rect(centered,above),rect(centered,below)];
  // Use the real alert rectangle(s), not a fixed top-of-screen offset.
  // Try both sides of each obstruction and below the bottom edge of the stack.
  for(const block of occupied){
    candidates.push(rect(centered,Math.max(below,block.bottom+gap)),
      rect(block.left-w-gap,clamp(y-h/2,edge,height-h-edge)),
      rect(block.right+gap,clamp(y-h/2,edge,height-h-edge)));
  }
  const fits=r=>r.left>=edge&&r.right<=width-edge&&r.top>=edge&&r.bottom<=height-edge&&
    !occupied.some(block=>overlaps(r,block));
  if(fits(candidates[0]))return candidates[0];
  let best=null,cost=Infinity;
  const reach=Math.min(165,Math.max(76,height*.28));
  for(const candidate of candidates.slice(1)){
    if(!fits(candidate))continue;
    const dx=x-clamp(x,candidate.left,candidate.right),dy=y-clamp(y,candidate.top,candidate.bottom);
    const length=Math.hypot(dx,dy);
    if(length<=reach&&length<cost){best=candidate;cost=length;}
  }
  return best;
}

export function sceneEventLabels(container){
  const layer=document.createElement('div');
  layer.className='scene-event-labels';
  layer.setAttribute('aria-hidden','true'); // The text alerts already have an accessible live region.
  container.append(layer);
  const controls=[...container.querySelectorAll('#alert,.topbar,.speed,.overview,#lanePanel,#replayDock,#cameraPanel,#environmentPanel')];
  const pool=[],point=new T.Vector3();

  function create(){
    const pin=document.createElement('div'),card=document.createElement('div'),glyph=document.createElement('span');
    const line=document.createElement('span'),title=document.createElement('strong'),detail=document.createElement('span');
    pin.className='scene-event-pin';card.className='scene-event-card';line.className='scene-event-leader';
    glyph.className='scene-event-glyph';detail.className='scene-event-distance';
    card.append(glyph,title,detail);pin.append(line,card);layer.append(pin);
    return {pin,card,line,glyph,title,detail};
  }
  return (frame,camera)=>{
    const projected=[];
    for(const anchor of sceneLabelAnchors(frame)){
      if(projected.length===3)break;
      point.set(anchor.x,anchor.y,anchor.z).project(camera);
      if(!Number.isFinite(point.x)||!Number.isFinite(point.y)||Math.abs(point.x)>.83||
         point.y<-.68||point.y>.67||Math.abs(point.z)>1)continue;
      if(projected.some(p=>Math.abs(p.x-point.x)<.035&&Math.abs(p.y-point.y)<.04))continue;
      projected.push({anchor,x:point.x,y:point.y});
    }
    for(let i=projected.length;i<pool.length;i++)pool[i].pin.hidden=true;
    if(!projected.length)return;

    // Batch DOM writes before reading boxes to avoid a layout per label.
    projected.forEach(({anchor},i)=>{
      const {pin,glyph,title,detail}=pool[i]??(pool[i]=create());
      pin.hidden=false;
      if(pin.dataset.tone!==anchor.tone)pin.dataset.tone=anchor.tone;
      if(pin.dataset.icon!==anchor.icon){
        pin.dataset.icon=anchor.icon;glyph.innerHTML=alertGlyph(anchor.icon);
      }
      if(title.textContent!==anchor.title)title.textContent=anchor.title;
      if(detail.textContent!==anchor.detail)detail.textContent=anchor.detail;
    });
    const origin=layer.getBoundingClientRect();
    const width=layer.clientWidth,height=layer.clientHeight;
    const scaleX=origin.width/width||1,scaleY=origin.height/height||1;
    const occupied=[];
    for(const control of controls){
      if(control.hidden)continue;
      const r=control.getBoundingClientRect();
      if(!r.width||!r.height)continue;
      occupied.push({left:(r.left-origin.left)/scaleX,top:(r.top-origin.top)/scaleY,
        right:(r.right-origin.left)/scaleX,bottom:(r.bottom-origin.top)/scaleY});
    }
    const layout=projected.map((p,i)=>{
      const x=(p.x+1)*width/2,y=(1-p.y)*height/2;
      const card=pool[i].card,box=placeCard(x,y,card.offsetWidth,card.offsetHeight,width,height,occupied);
      if(box)occupied.push(box);
      return {x,y,box};
    });
    layout.forEach(({x,y,box},i)=>{
      const {pin,card,line}=pool[i];
      pin.style.transform='translate3d('+x.toFixed(1)+'px,'+y.toFixed(1)+'px,0)';
      const compact=box?'false':'true';
      if(pin.dataset.compact!==compact)pin.dataset.compact=compact;
      if(!box)return; // A crowded screen keeps the road pin, not another overlapping text card.
      card.style.transform='translate('+ (box.left-x).toFixed(1)+'px,'+(box.top-y).toFixed(1)+'px)';
      const dx=clamp(x,box.left,box.right)-x,dy=clamp(y,box.top,box.bottom)-y;
      line.style.width=Math.hypot(dx,dy).toFixed(1)+'px';
      line.style.transform='rotate('+Math.atan2(dy,dx)+'rad)';
    });
  };
}
