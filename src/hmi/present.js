import {drawOverview,overviewEvents} from './overview.js';
import {alertStack} from './alerts.js';
const byId=id=>document.getElementById(id);
const modes={NOA:'NOA · 导航辅助',LCC:'LCC · 车道居中',AEB:'AEB · 紧急制动',人工:'人工驾驶'};
const qualityLabels={position:'定位待确认',lane:'车道未匹配',map:'道路级显示',strategy:'授权待确认'};
function laneView(container,lanes){
  container.replaceChildren(...lanes.map(l=>{
    const card=document.createElement('div');card.className='lane'+(l.current?' current':'');
    const title=document.createElement('b'),sign=document.createElement('span'),detail=document.createElement('small');
    title.textContent=l.name;
    sign.className='sign '+(l.closed?'closed':l.limit===null?'neutral':l.id==='shoulder'?'open':'');
    sign.textContent=l.closed?'×':l.limit??(l.status==='应急专用'?'!':'—');
    detail.textContent=l.pending!=null?l.pending+' 待生效':l.current && l.status==='通行'?'● 当前车道':l.status;
    const kind=l.closed?'closed':l.status==='已开放'?'open':l.pending!=null?'pending':'normal';
    card.dataset.state=kind;
    if(kind==='pending'){sign.className='sign pending';sign.textContent=l.pending;detail.textContent=l.limit==null?'待生效':'现行 '+l.limit;}
    if(l.closed)sign.textContent='−';
    if(l.status==='应急专用')sign.textContent='⊘';
    card.append(title,sign,detail);return card;
  }));
}
export function presenter(display) {
  let previousLanes='';
  const renderAlerts=alertStack(byId('alert'),byId('voice'));
  const map=byId('map'),banner=byId('mapEvent'),horizon=byId('mapHorizon');
  let mapFrame=null,mapTheme='day',events=[],pins=[],selectedId=null,mapPaintKey='';
  function updateOverview(){
    const selected=events.find(event=>event.id===selectedId)??events[0];
    banner.hidden=!selected;
    const beyond=events.filter(event=>!event.inRange);
    horizon.hidden=!beyond.length;
    horizon.textContent=beyond.length?'沿线 '+beyond.length:'';
    horizon.title=beyond.some(event=>event.wasPreview)?'沿线事件预览':'前方路网事件';
    if(selected){
      banner.dataset.tone=selected.tone;
      byId('mapEventName').textContent=selected.short||selected.title;
      const side=mapFrame.side??1;
      const position=Math.max(0,side*((side===-1?selected.to:selected.from)-mapFrame.position));
      const metres=selected.workZone&&position<100?position.toFixed(1):Math.round(position);
      byId('mapEventRange').textContent=position<1?'影响范围内':position<1000?'前方 '+metres+' m':'前方 '+(position/1000).toFixed(1)+' km';
    }
    map.setAttribute('aria-label',events.length?'荣乌高速路段和本车位置，事件：'+events.map(e=>e.short||e.title).join('、'):'荣乌高速路段和本车位置');
    map.classList.toggle('selectable',events.length>0);
    map.tabIndex=events.length?0:-1;
    const paintKey=[mapTheme,Math.round(mapFrame.position/3),mapFrame.precise,mapFrame.side,selected?.id,
      ...events.map(event=>[event.id,event.tone,event.inRange,Math.round(event.from/3),Math.round(event.to/3)].join(':'))].join('|');
    if(paintKey!==mapPaintKey){
      mapPaintKey=paintKey;pins=drawOverview(map,mapFrame,mapTheme,events,selected?.id);
    }
  }
  map.addEventListener('click',event=>{
    const bounds=map.getBoundingClientRect();
    const x=(event.clientX-bounds.left)*map.width/bounds.width,y=(event.clientY-bounds.top)*map.height/bounds.height;
    const hit=pins.find(pin=>Math.hypot(x-pin.x,y-pin.head)<16);
    if(hit){event.stopPropagation();selectedId=hit.event.id;updateOverview();}
  });
  map.addEventListener('keydown',event=>{
    if(!events.length||!['ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();
    const i=Math.max(0,events.findIndex(item=>item.id===selectedId));
    const next=(i+(event.key==='ArrowRight'?1:events.length-1))%events.length;
    selectedId=events[next].id;updateOverview();
  });
  const telemetry=byId('telemetry');
  const brake=byId('brakeReadout'),lanePanel=byId('lanePanel');
  const gear=byId('gearReadout'),gearExtra=byId('gearExtra');
  const gearLabels=[...gear.querySelectorAll('[data-gear]')];
  let previousGear;
  function updateGear(value){
    if(previousGear===value)return;
    previousGear=value;
    const known=gearLabels.some(label=>label.dataset.gear===value);
    for(const label of gearLabels)label.classList.toggle('engaged',label.dataset.gear===value);
    gearExtra.hidden=known;gearExtra.textContent=known?'':value??'—';
    gear.setAttribute('aria-label',value?'当前挡位 '+value:'挡位待确认');
  }
  const rows=[...telemetry.querySelectorAll('[data-vehicle-field]')];
  const refreshTelemetry=()=>{telemetry.hidden=!display.telemetry||!rows.some(row=>!row.hidden);};
  return {
    render(frame,theme){
      byId('speed').textContent=Number.isFinite(frame.speed)?Math.round(frame.speed):'—';
      byId('speedMeter').style.setProperty('--speed-fill',String(Math.max(0,Math.min(100,(frame.speed??0)/160*100))));
      updateGear(frame.telemetry.gear??null);
      const brakeOn=frame.telemetry.brakeOn;
      brake.dataset.state=brakeOn===true?'on':brakeOn===false?'off':'unknown';
      brake.textContent=brakeOn===true?'开启':brakeOn===false?'关闭':'—';
      for(const row of rows){
        const key=row.dataset.vehicleField,value=frame.telemetry[key];
        row.hidden=!display[key];
        if(key==='throttlePct'){
          row.querySelector('dd').textContent=value==null?'—':Math.round(value)+'%';
          row.style.setProperty('--position',(value??0)+'%');
        }
      }
      refreshTelemetry();
      byId('assist').textContent=modes[frame.assist]??'辅助状态待确认';
      lanePanel.hidden=!frame.events.some(event=>event.type==='flow');
      if(!lanePanel.hidden){
        byId('laneStatus').textContent=qualityLabels[frame.quality]??(frame.lanes.some(l=>l.pending!=null)?'新限速待生效':'内侧 → 外侧');
        const key=JSON.stringify(frame.lanes);
        if(previousLanes!==key){laneView(byId('lanes'),frame.lanes);previousLanes=key;}
      }
      renderAlerts(frame);
      if(!frame.liveEvents)byId('currentScene').textContent=frame.sceneName;
      map.closest('.overview').hidden=!display.overview;
      if(display.overview&&!document.body.classList.contains('embed')){
        if(mapFrame?.id!==frame.id||mapFrame?.event?.id!==frame.event?.id)selectedId=null;
        mapFrame=frame;mapTheme=theme;events=overviewEvents(frame);
        if(!events.some(event=>event.id===selectedId))selectedId=null;
        updateOverview();
      }
    }
  };
}


