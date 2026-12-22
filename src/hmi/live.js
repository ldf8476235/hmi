import {liveData} from './live-data.js';
import {vehicleNotice} from './vehicle-notice.js';
import {readVehicleId} from './vehicle-query.js';
import {matchRoute,routeSwitchTracker,socketBase} from './live-route.js';
import {direction} from '../section.js';
import {route} from './samples.js';
import {mappedMergeStation} from '../corridor-network.js';

const channels=[
  ['ego','主车','vehicle',{dataType:'VEH'}],
  ['perception','感知','vehicle/perception',{dataType:'FUSION',distance:200}],
  ['event','事件','event',{}]
];

export function startLive(state,params,status,invalidate,onDirection=()=>{}){
  const vehicleId=readVehicleId(params);
  const appId=globalThis.rwHmiAppId||'18P5Q8';
  Object.assign(state,{vehicleId,external:true,liveEvents:[],tracks:[],speed:null,quality:'position',
    assist:'未知',telemetry:{},feed:{events:new Map(),strategies:new Map()}});
  // Standalone frozen preview. No socket or live vehicle is involved.
  if(vehicleId===undefined){
    if(params.get('preview')==='451'){
      const preview=liveData(state,1,true);
      preview.event({alertType:'451',alert:'前方有边坡垮塌，请注意',alertPoints:['116.21339,39.16761'],
        timestamp:1797496325551,uuid:'ea3c34c0-12aa-5c56-96fb-ee91ba5df3d4'},0);
      const slope=state.liveEvents[0];
      if(slope?.located)Object.assign(state,{position:Math.max(0,slope.from-22),
        lane:route.lanes[slope.lane],speed:60,quality:'lane'});
      return preview;
    }
    if(params.get('preview')==='407'){
      const preview=liveData(state,1,true);
      const water={alertType:'407',alert:'前方道路积水，请谨慎驾驶',lastStopTime:3,
        regionId:'RACK-G18-1-A-001',timestamp:1797496325060,uuid:'668f1c71-1fc8-5489-8e6c-7198fb08424f'};
      // Optional preview coordinates are not part of the incoming sample.
      if(params.get('points')==='1')water.alertPoints=['116.17036,39.17052','116.17067,39.17056'];
      preview.event(water,0);
      const event=state.liveEvents[0];
      Object.assign(state,{position:0,lane:'l2',speed:60,quality:'lane'});
      if(event?.located)Object.assign(state,{position:Math.max(0,event.from-18),
        lane:route.lanes[event.lane],lateral:event.lateral});
      return preview;
    }
    if(params.get('preview')==='6520'){
      const preview=liveData(state,1,false);
      if(Number.isFinite(mappedMergeStation)){
        Object.assign(state,{position:mappedMergeStation-68,lane:'l4',speed:80,quality:'lane',
          tracks:[{id:'ramp-preview',kind:'sedan',lane:'ramp',position:mappedMergeStation-40,speed:60}]});
      }
      preview.event({alertType:'6520',alert:'注意前方汇入车辆',lastStopTime:3,
        attach:{devSendTime:1797494283980,hmiSource:'E_EDGE2VEH_RAMP_ASSIST'},
        uuid:'ET_0_I1000002_6520_1797494255565_00228'},0);
      return preview;
    }
    if(params.get('preview')==='401'){
      const preview=liveData(state,1,true);
      preview.event({alertType:'401',alertPoints:['116.17036,39.17052'],
        alert:'前方有遗撒物，请谨慎驾驶',timestamp:1797490140993,
        uuid:'879afccc-06fb-56e5-bd0d-c2e9a2952f0d'},0);
      const debris=state.liveEvents[0];
      if(debris?.located)Object.assign(state,{position:Math.max(0,debris.from-16),
        lane:route.lanes[debris.lane],lateral:debris.lateral,speed:60,quality:'lane'});
      return preview;
    }
    if(params.get('preview')==='100'){
      const preview=liveData(state,1,true);
      preview.event({alertType:'100',alertPoints:['116.18844,39.17147'],
        alert:'前方发生交通事故，谨慎驾驶',timestamp:1797472768679,
        uuid:'6962e37d-a39b-54af-9e7a-63bdb847bcf3'},0);
      const accident=state.liveEvents[0];
      if(accident?.located)Object.assign(state,{position:Math.max(0,accident.from-34),lane:'l3',speed:60,quality:'lane'});
      return preview;
    }
    if(params.get('preview')==='6518'){
      const preview=liveData(state,1,false);
      Object.assign(state,{position:0,lane:'l2',speed:85,quality:'good',tracks:[
        {id:'bg-01',kind:'van',lane:'l2',position:27,speed:52},
        {id:'bg-02',kind:'sedan',lane:'l2',position:120,speed:50}
      ]});
      preview.event({alertType:'6518',eventVehicle:'bg-02',eventVehiclePoints:['116.23174,39.17062'],timestamp:1},0);
      return preview;
    }
    if(params.get('preview')==='5506'){
      const preview=liveData(state,1,false);
      preview.ego({longitude:116.17991,latitude:39.17158,heading:90,speed:90},0);
      const point={longitude:116.180611,latitude:39.1716};
      const target={...point,uuid:'slow-preview',vehicleId:'preview-target',targetType:2,speed:12};
      preview.perception({targets:[target],timestamp:1},0);
      preview.event({alertType:'5506',eventVehiclePoints:['116.180611,39.1716'],
        alert:'注意前方低速车辆',timestamp:1},0);
      return preview;
    }
    const preview=liveData(state,1,true);
    const distanceM=33.7;
    preview.event({alertType:'501',alertPoints:['116.19271,39.17063'],
      alert:`前方${distanceM}米处车道占道施工，注意避让`,timestamp:1797418521931},0);
    const zone=state.liveEvents[0];
    if(zone?.located)Object.assign(state,{position:zone.from-distanceM,lane:'l3',speed:0,quality:'lane'});
    return preview;
  }
  const coord=params.get('coord')?.toLowerCase();
  const coordinateSystem=coord!=='wgs84';
  state.liveEgo=true;
  state.direction=direction;
  const data=liveData(state,params.get('speedUnit')==='mps'?3.6:1,coordinateSystem);
  if(!vehicleId){
    status.textContent='请在地址中填写 vehicleId';
    return data;
  }
  const base=socketBase();
  const notice=vehicleNotice(document.getElementById('vehicleOffline'),state,invalidate);
  notice.set('offline');
  let routePending=!['east','west'].includes(params.get('direction'));
  let activeDirection=direction,routeSwitch=routeSwitchTracker(activeDirection);
  function publishDirection(){
    if(state.direction!==activeDirection){
      activeDirection=state.direction;
      routeSwitch=routeSwitchTracker(activeDirection);
      onDirection(activeDirection);
    }
  }
  const labels={ego:'连接中',perception:'连接中',event:'连接中'};
  let pending=false;
  function paint(){
    if(pending)return;
    pending=true;
    requestAnimationFrame(()=>{
      pending=false;
      const text=channels.map(([key,name])=>name+' '+labels[key]).join(' · ');
      if(status.textContent!==text)status.textContent=text;
      invalidate();
    });
  }
  function subscribe([key,,path,options]){
    let socket,retry,attempt=0,received=0,latest=-Infinity;
    function resetChannel(){
      if(key==='event')return;
      if(key==='ego'){routeSwitch.reset();notice.set('offline');}
      data.reset(key);
    }
    function reconnect(){
      if(socket){
        socket.onclose=socket.onmessage=socket.onopen=null;
        socket.close();
        socket=null;
      }
      resetChannel();
      labels[key]='重连中';
      paint();
      retry=setTimeout(connect,Math.min(30000,1000*2**attempt++));
    }
    function connect(){
      received=performance.now();
      try{socket=new WebSocket(base+'/hmi/ws/'+path);}
      catch{reconnect();return;}
      socket.onclose=reconnect;
      socket.onopen=()=>{
        socket.send(JSON.stringify({appId,msgType:'SUB',vehicleId,...options}));
        labels[key]=key==='event'?(state.liveEvents.some(event=>!event.stale)?'已接收':'已连接'):'等待数据';
        received=performance.now();
        paint();
      };
      socket.onmessage=message=>{
        let value;
        try{value=JSON.parse(message.data);}catch{labels[key]='格式异常';paint();return;}
        if(!value||typeof value!=='object')return;
        if((value.receiveVehicle&&value.receiveVehicle!==vehicleId)||
          (key==='ego'&&value.vehicleId&&value.vehicleId!==vehicleId))return;
        if(value.error?.length||value.success===false||value.msgType==='ACK'&&Number(value.code)>0&&Number(value.code)!==200){
          labels[key]='服务异常';
          resetChannel();
          paint();return;
        }
        if(value.msgType==='ACK'||(key!=='event'&&!Number.isFinite(value.timestamp)))return;
        if(key==='perception'&&!Array.isArray(value.targets))return;
        if(key==='ego'&&!(Number.isFinite(value.longitude)&&Number.isFinite(value.latitude)
          ||Number.isFinite(value.speed)&&value.speed>=0))return;
        if(key!=='event'&&value.timestamp<=latest)return;
        const now=performance.now();
        let fix;
        if(key==='ego'&&routePending){
          fix=matchRoute(value,{coordinateSystem});
        }
        const considerOpposite=()=>routeSwitch.observe({
          label:'未匹配当前路段',value,now,coordinateSystem:data.coordinateSystem
        });
        const label=key==='ego'?data.ego(value,now,fix,considerOpposite):data[key](value,now);
        if(!label)return;
        if(key==='ego'){
          if(label==='已定位'){
            routePending=false;
            routeSwitch.reset();
            publishDirection();
          }
          notice.update(label,value,now);
        }
        if(key!=='event')latest=value.timestamp;
        attempt=0;received=now;
        labels[key]=label;
        paint();
      };
    }
    connect();
    const watchdog=setInterval(()=>{
      const now=performance.now();
      // Expire banners even while the connection is retrying and no socket exists.
      if(key==='event'){
        let changed=data.expireFcw(now);
        for(const event of state.liveEvents){
          if(event.stale||now<event.freshUntil)continue;
          event.stale=true;
          changed=true;
        }
        if(changed){
          if(labels.event==='已接收'&&!state.liveEvents.some(event=>!event.stale))labels.event='已连接';
          paint();
        }
      }
      if(!socket)return;
      const age=now-received;
      if(age>10000&&(socket.readyState!==WebSocket.OPEN||key!=='event')){reconnect();return;}
      if(key!=='event'&&age>2000&&labels[key]!=='数据超时'){
        resetChannel();labels[key]='数据超时';paint();
      }
    },250);
    return ()=>{
      clearInterval(watchdog);clearTimeout(retry);
      if(socket){socket.onclose=socket.onmessage=socket.onopen=null;socket.close();}
      if(key==='ego'){routeSwitch.reset();notice.set('offline');}
      data.reset(key);
    };
  }
  let stops=channels.map(subscribe);
  window.addEventListener('pagehide',()=>{for(const stop of stops)stop();});
  window.addEventListener('pageshow',e=>{if(e.persisted)stops=channels.map(subscribe);});
  paint();
  return data;
}
