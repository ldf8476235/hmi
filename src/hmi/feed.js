import {route} from './samples.js';

const kinds=new Set(['work','flow','merge','blind','debris','maint','accident','water','slope']);
const number=Number.isFinite;
const identifier=value=>typeof value==='string' && value.length>0 && value.length<=100;
const laneIndex=id=>route.lanes.indexOf(id);
const interval=geometry=>{
  if(geometry?.kind==='point' && number(geometry.atM))return [geometry.atM,geometry.atM];
  if(geometry?.kind==='interval' && number(geometry.fromM) && number(geometry.toM) && geometry.toM>=geometry.fromM)return [geometry.fromM,geometry.toM];
  return null;
};
const kindsText={work:'前方施工',flow:'前方道路拥堵',merge:'前方匝道合流',blind:'前方慢车',debris:'前方路面遗撒',maint:'前方养护作业',accident:'前方交通事故',water:'前方路面积水',slope:'路侧边坡风险'};

export function updateFeed(previous,events=[],strategies=[]){
  if(!Array.isArray(events)||!Array.isArray(strategies)||events.length>128||strategies.length>128)return null;
  const feed={events:new Map(previous?.events),strategies:new Map(previous?.strategies)};
  for(const e of events){
    if(!e || !identifier(e.eventId) || !Number.isSafeInteger(e.version) || e.version<0)return null;
    if((feed.events.get(e.eventId)?.version??-1)>=e.version)continue;
    if(e.state==='cleared'){
      feed.events.set(e.eventId,{...feed.events.get(e.eventId),id:e.eventId,version:e.version,clear:true});continue;
    }
    const bounds=interval(e.geometry);
    if(!kinds.has(e.type)||!identifier(e.segmentId)||!identifier(e.directionId)||e.state!=='active')return null;
    const lane=laneIndex(e.affectedLaneIds?.[0]);
    feed.events.set(e.eventId,{id:e.eventId,version:e.version,type:e.type,title:kindsText[e.type],
      short:kindsText[e.type].replace(/^前方/,''),segment:e.segmentId,direction:e.directionId,
      lane:lane===-1?null:lane,located:!!bounds,from:bounds?.[0]??0,to:bounds?.[1]??0,
      range:number(e.rangeM)?Math.max(0,e.rangeM):320,priority:e.type==='debris'?0:['accident','water','slope'].includes(e.type)?1:e.type==='flow'?3:2,
      start:e.validFromMs,end:e.validToMs});
  }
  for(const s of strategies){
    if(!s||!identifier(s.strategyId)||!identifier(s.eventId)||!Number.isSafeInteger(s.version)||s.version<0 ||
      !Number.isSafeInteger(s.eventVersion)||!['pending','effective','restored','expired'].includes(s.state))return null;
    if((feed.strategies.get(s.strategyId)?.version??-1)>=s.version)continue;
    if(!Array.isArray(s.affectedLaneIds)||s.affectedLaneIds.some(id=>laneIndex(id)<0))return null;
    if(s.limitKmh!=null && (!number(s.limitKmh)||s.limitKmh<0))return null;
    feed.strategies.set(s.strategyId,{...s,scope:interval(s.geometry)??feed.events.get(s.eventId)});
  }
  return feed;
}

export function availableFeedEvents(state){
  if(!state.feed)return [];
  const {feed,clockMs=0}=state;
  return [...feed.events.values()].filter(e=>!e.clear && (e.start==null||clockMs>=e.start) && (e.end==null||clockMs<e.end));
}

export function resolveFeed(state,lanes,rank,precise,mapped,available=availableFeedEvents(state)){
  const {feed,clockMs=0}=state;
  const filtered=rank(available,state);
  for(const p of feed.strategies.values()){
    const e=feed.events.get(p.eventId);
    // A restored event layer and the associated lane policy have independent lifetimes.
    if(!e || (e.segment && (e.segment!==state.segment || e.direction!==state.direction)))continue;
    if(p.state==='restored')continue;
    const range=Array.isArray(p.scope)?p.scope:[p.scope?.from,p.scope?.to];
    if(range[1]!=null && precise && state.position>range[1]+4)continue;
    if(range[0]!=null && precise && range[0]-state.position>(e.range??320))continue;
    const expired=p.state==='expired' || (p.validToMs!=null && clockMs>=p.validToMs);
    const pending=p.state==='pending'||(p.validFromMs!=null && clockMs<p.validFromMs);
    for(const id of p.affectedLaneIds){
      const l=lanes[laneIndex(id)];
      if(!mapped || !precise || state.quality==='strategy' || expired || (!e.clear && e.version!==p.eventVersion)){
        Object.assign(l,{status:'待确认',limit:null,closed:false,pending:null});continue;
      }
      if(pending){l.pending=p.limitKmh??null;continue;}
      if(id==='shoulder' && p.laneState==='open'){
        if(!Array.isArray(p.vehicleIds) || !p.vehicleIds.includes(state.vehicleId) || range[0]==null || range[1]==null || state.position<range[0] || state.position>range[1])continue;
        l.status='已开放';l.limit=p.limitKmh??null;
      }else if(p.laneState==='closed'){l.closed=true;l.status='封闭';}
      else if(p.limitKmh!=null)l.limit=p.limitKmh;
    }
  }
  return filtered.map(e=>{
    const closed=lanes[e.lane]?.closed?e.lane:undefined;
    const authorized=lanes[4].status==='已开放';
    return {...e,closed,shoulderOpen:authorized && e.type==='flow',
      fine:precise && mapped && e.located && e.lane!==null,
      distance:precise && e.located?Math.max(0,Math.round(e.from-state.position)):null,
      tone:closed!=null||e.type==='debris'?'danger':e.type==='water'?'water':authorized?'open':'warning'};
  });
}
