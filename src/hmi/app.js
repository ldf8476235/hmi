import {environmentPicker} from './environment.js';
import {seasons, seasonMode} from '../seasons.js';
import {weatherMode,weatherTypes} from '../weather.js';
import {directionSelector,lengthM,sectionName,direction} from '../section.js';
import {createHighway} from '../highway.js';
import {bindRenderQuality} from '../render-quality.js';
import {parseClock,formatClock,solarPreset} from '../solar.js';
import {clockControls,saveClock} from '../clock-controls.js';
import {scenes,groups} from './samples.js';
import {selectScene,snapshot,tick,continueScene} from './model.js';
import {presenter} from './present.js';
import {frameReceiver} from './bridge.js';
import {createSequence} from './sequence.js';
import {startLive} from './live.js';
import {readVehicleId} from './vehicle-query.js';

const el=id=>document.getElementById(id);
const drivePage=new URL(globalThis.__rwOffline?'公路漫游.html':'drive.html',location.href).href;
directionSelector(el('direction'));
el('sectionName').textContent=sectionName;
el('mapDirection').textContent=direction==='east'?'东行':'西行';
el('driveLink').href=drivePage+'?view=aerial&direction='+direction;
const params=new URLSearchParams(location.search);
const embed=params.get('embed')==='1';
const previewTitles=direction==='west'?{'100':'交通事故预览设置','451':'边坡垮塌预览设置'}:{
  '401':'遗撒物预览设置','501':'施工区预览设置','5506':'低速车辆预览设置','6518':'前碰撞预警预览',
  '6520':'匝道汇入预览设置','407':'道路积水预览设置'
};
const previewCode=params.get('preview');
const hasVehicleId=readVehicleId(params)!==undefined;
const previewTitle=!hasVehicleId&&Object.hasOwn(previewTitles,previewCode)?previewTitles[previewCode]:null;
const live=hasVehicleId||!!previewTitle;
document.body.classList.toggle('embed',embed);
const requested=params.get('scene');
const initial=!live&&Object.hasOwn(scenes,requested)?requested:'cruise';
const requestedStep=Number(params.get('step'));
let state=selectScene(initial,Number.isInteger(requestedStep)&&scenes[initial].steps[requestedStep]?requestedStep:0);
const themes=new Set(['day','dusk','night']);
const initialTheme = params.get('theme');
let world=null, theme=themes.has(initialTheme) ? initialTheme : 'day', lastPaint=0;
let currentSeason=seasonMode(params.get('season')),clockMinute=parseClock(params.get('time')),cycling=false;
const clockUI=clockControls(el('sunClock'),{
  seek(m){world?.time(m);},
  cycle(v){cycling=v;world?.cycle(v);},
  stop(){if(clockMinute!==null)saveClock(clockMinute);}
});
el('clockRange').onchange=e=>saveClock(Number(e.currentTarget.value));
let currentWeather=weatherMode(params.get('weather'));
let weatherBeforeRain=currentWeather;
const environment=environmentPicker(el('environment'),{
  onOpen:()=>showCamera(false),
  onSelect(key,value){
    if(key==='theme'){
      setTheme(value);
      saveClock(clockMinute);
      return;
    }
    if(key==='season')selectSeason(value);
    else selectWeather(value);
    const url=new URL(location.href);
    url.searchParams.set(key,value);
    history.replaceState(history.state,'',url);
  }
});
function reflectEnvironment(){
  environment.render({season:currentSeason,weather:currentWeather,theme});
}
function selectSeason(value){
  currentSeason=value;
  world?.season(value);
  reflectEnvironment();
}
function selectWeather(value){
  currentWeather=value;
  world?.weather(value);
  reflectEnvironment();
}
const display={telemetry:true,throttlePct:true,brakeOn:true,gear:true,pavementSigns:true,overview:true};
let pitch=12;
try{
  const saved=JSON.parse(localStorage.getItem('rw-g18-twin-display')||'{}');
  if(saved&&typeof saved.brakeOn!=='boolean'&&typeof saved.brakePct==='boolean')saved.brakeOn=saved.brakePct;
  for(const key of Object.keys(display))if(typeof saved?.[key]==='boolean')display[key]=saved[key];
  const stored=Number(localStorage.getItem('rw-g18-twin-pitch'));
  if(stored>=7&&stored<=29)pitch=stored;
}catch{}
const save=(key,value)=>{try{localStorage.setItem(key,value);}catch{}};
const ui=presenter(display);
const dialog=el('panel');
const sequence=createSequence(clip=>{
  if(state.id===clip.id&&clip.index===state.index+1){
    continueScene(state,clip.index);state.playing=true;world?.sceneChanged();options();update();
    return;
  }
  const nextPosition=scenes[clip.id].steps[clip.index].position;
  if(Math.abs(nextPosition-state.position)>36||clip.id!==state.id){
    const veil=el('sceneVeil');
    veil.classList.remove('fade');
    void veil.offsetWidth;
    veil.classList.add('fade');
  }
  select(clip.id,clip.index,true);
});
const dock=el('replayDock'),stepButton=el('advance'),playButton=el('play'),sequenceButton=el('sequence');
let stream;
if(live){
  document.body.classList.add('live');
  const status=document.createElement('output');
  status.setAttribute('aria-live','polite');
  dock.setAttribute('aria-label','实时连接状态');
  dock.replaceChildren(status);
  el('settingsTitle').textContent=previewTitle??'实时驾驶设置';
  for(const id of ['scene','step','quality']){
    el(id).disabled=true;
    el(id).hidden=true;
    document.querySelector('label[for="'+id+'"]').hidden=true;
  }
  stream=startLive(state,params,status,update,next=>{
    el('direction').value=next;
    el('mapDirection').textContent=next==='east'?'东行':'西行';
    el('sectionName').textContent=next===direction?sectionName:sectionName.split(' → ').reverse().join(' → ');
    // History mutation only: keep the canvas and live subscriptions mounted.
    const url=new URL(location.href);
    url.searchParams.set('direction',next);
    try{history.replaceState(history.state,'',url);}catch{}
  });
}
function renderPlayback(){
  if(live)return;
  const run=sequence.view,active=run.mode!=='idle',waiting=run.mode==='waiting',finished=run.mode==='finished';
  dock.dataset.mode=run.mode;
  el('currentScene').hidden=active;
  el('sequenceHeading').hidden=!active;
  if(active){
    el('sequenceCount').textContent=(run.group+1)+' / '+run.total;
    el('sequenceTitle').textContent=run.title;
    el('sequenceStep').textContent=waiting?'本场已播完':finished?'全部播完':run.clip.title;
    dock.style.setProperty('--sequence-progress',(run.ratio*100).toFixed(2)+'%');
  }
  sequenceButton.dataset.active=String(active);
  sequenceButton.textContent=active?'退出顺序':'顺序演示';
  stepButton.textContent=active?(waiting?'下一场 →':finished?'重播 ↻':'下一场 →'):'下一步 →';
  stepButton.disabled=active?!waiting&&!finished:state.index+1>=scenes[state.id].steps.length;
  playButton.hidden=waiting||finished;
  playButton.textContent=state.playing?'Ⅱ 暂停':!active&&state.position>=lengthM?'▷ 重新播放':'▷ 播放';
  playButton.setAttribute('aria-pressed',String(state.playing));
}
function currentFrame(){
  return snapshot(stream?.displayState()??state);
}
function update(){
  ui.render(currentFrame(),theme);
  renderPlayback();
  world?.invalidate();
}
function reflectPitch(){
  el('pitch').value=String(pitch);
  el('pitchValue').textContent=pitch+'°';
  for(const button of document.querySelectorAll('[data-pitch]'))button.setAttribute('aria-pressed',String(Number(button.dataset.pitch)===pitch));
  world?.pitch(pitch);
}
function selectPitch(value){
  pitch=Number(value);
  save('rw-g18-twin-pitch',String(pitch));
  reflectPitch();
}
function showCamera(show){
  el('cameraPanel').hidden=!show;
  el('cameraToggle').setAttribute('aria-expanded',String(show));
}
el('cameraToggle').onclick=()=>showCamera(el('cameraPanel').hidden);
el('pitch').oninput=()=>selectPitch(el('pitch').value);
for(const button of document.querySelectorAll('[data-pitch]'))button.onclick=()=>selectPitch(button.dataset.pitch);
for(const control of document.querySelectorAll('[data-display]')){
  const key=control.dataset.display;
  control.checked=display[key];
  control.onchange=()=>{display[key]=control.checked;save('rw-g18-twin-display',JSON.stringify(display));update();};
}
reflectPitch();
function reflectTheme(value){
  theme=value;el('cockpit').dataset.theme=theme;
  reflectEnvironment();
  update();
}
function setTheme(value){
  world?.cycle(false);cycling=false;clockUI.setRunning(false);
  clockMinute=solarPreset(value,currentSeason);
  clockUI.read(clockMinute);world?.time(clockMinute);
  reflectTheme(value);
}
function options(){
  el('scene').value=state.id;
  el('step').replaceChildren(...scenes[state.id].steps.map((item,index)=>new Option(item.label,String(index))));
  el('step').value=String(state.index);el('quality').value=state.quality;
}
function select(id,index,playing=false){
  const {quality,id:previous}=state;
  state=selectScene(id,index);state.quality=quality;state.playing=playing;
  if(previous!==id&&id==='rain'){
    weatherBeforeRain=currentWeather;
    selectWeather('rain');
  }else if(previous==='rain'&&id!=='rain')selectWeather(weatherBeforeRain);
  world?.sceneChanged();options();update();
}
function next(){
  if(embed||live)return;
  if(sequence.view.mode!=='idle'){sequence.next();return;}
  if(state.index+1<scenes[state.id].steps.length){
    if(state.playing){continueScene(state,state.index+1);options();update();}
    else select(state.id,state.index+1);
  }
}
function stepFrame(dt,elapsed){
  if(live){stream.step(performance.now());return;}
  const run=sequence.view;
  if(run.mode!=='playing'){
    tick(state,dt);
    return;
  }
  const target=run.clip.nextPosition,remaining=Math.max(0,target-state.position);
  const clock=Math.max(.7,run.clip.duration-run.elapsed);
  const pace=Math.min(state.speed,remaining/clock*3.6);
  tick(state,dt,{speed:pace,stopAt:target});
  const stopped=state.motion?.find(actor=>actor.id==='@ego')?.actualSpeed<2;
  const ready=remaining<1.5||state.speed===0||!Number.isFinite(target)
    ||(run.elapsed>=run.clip.duration+2.5&&stopped)||run.elapsed>=run.clip.duration+11;
  if(sequence.advance(elapsed,ready)&&sequence.view.mode!=='playing'){
    state.playing=false;
    update();
  }
}
for(const [name,ids] of groups){
  const group=document.createElement('optgroup');group.label=name;
  ids.forEach(id=>group.append(new Option(scenes[id].name,id)));
  el('scene').append(group);
}
el('scene').onchange=()=>{sequence.stop();select(el('scene').value,0);};
el('step').onchange=()=>{sequence.stop();select(state.id,Number(el('step').value));};
el('quality').onchange=()=>{state.quality=el('quality').value;update();};
el('settings').onclick=()=>{showCamera(false);el('driveLink').href=drivePage+'?view=aerial&direction='+direction+'&metres='+Math.round(state.position)+'&weather='+currentWeather+'&season='+currentSeason+'&time='+encodeURIComponent(formatClock(clockMinute??720));sequence.pause();state.playing=false;update();options();dialog.showModal();};
el('done').onclick=()=>dialog.close();
sequenceButton.onclick=()=>{
  if(embed||!world)return;
  if(sequence.view.mode==='idle')sequence.start();
  else{sequence.stop();state.playing=false;update();}
};
playButton.onclick=()=>{
  if(sequence.view.mode==='paused'){sequence.resume();state.playing=true;}
  else if(sequence.view.mode==='playing'){sequence.pause();state.playing=false;}
  else if(sequence.view.mode==='idle'){
    if(state.position>=lengthM)select(state.id,state.index);
    state.playing=!state.playing;
  }
  update();
};
stepButton.onclick=()=>{if(sequence.view.mode==='finished')sequence.start();else next();};
el('world').onclick=event=>{if(event.button!==0)return;if(!el('cameraPanel').hidden)showCamera(false);else next();};
el('world').onkeydown=event=>{
  if(event.code==='Space'||event.code==='Enter'){event.preventDefault();if(!event.repeat)next();}
};
if(!live && embed && window.parent!==window){
  const receive=frameReceiver();
  window.addEventListener('message',event=>{
    if(event.source!==window.parent || event.origin!==location.origin)return;
    const accepted=receive(event.data,state);
    if(!accepted)return;
    state=accepted;
    if(Object.hasOwn(seasons,event.data.season))selectSeason(event.data.season);
    if(weatherTypes.has(event.data.weather))selectWeather(event.data.weather);
    if(themes.has(event.data.theme))setTheme(event.data.theme);
    update();
  });
  window.parent.postMessage({type:'rw-drive-ready',environment:'demo',version:1},location.origin);
}
if(initial==='rain'&&!params.has('weather'))selectWeather('rain');
options();reflectTheme(theme);
clockMinute??=solarPreset(theme,currentSeason);clockUI.read(clockMinute);
function failed(){
  const notice=el('load');notice.hidden=false;notice.textContent='三维场景未能载入。';
  const retry=document.createElement('button');retry.textContent='重新加载';retry.onclick=()=>location.reload();notice.append(retry);
  clockUI.enable(false);el('renderQuality').disabled=true;el('renderFpsLimit').disabled=true;environment.enable(false);playButton.disabled=true;sequenceButton.disabled=true;sequence.pause();state.playing=false;update();
}
el('world').addEventListener('webglcontextlost',failed);
async function start(){
try{
  world=await createHighway(el('world'),{
    moving:()=>live?stream.moving():state.playing||sequence.view.mode==='playing',
    showRoadSigns:()=>display.pavementSigns,
    frame:(dt,elapsed)=>{
      stepFrame(dt,elapsed);
      const frame=currentFrame();
      const now=performance.now();
      if(now-lastPaint>100 || state.position>=lengthM){ui.render(frame,theme);renderPlayback();lastPaint=now;}
      return frame;
    }
  },null,(m,solar)=>{
    clockMinute=m;clockUI.read(m);
    const desired=solar.night>.55?'night':solar.elevation<9?'dusk':'day';
    if(desired!==theme)reflectTheme(desired);
  });
  bindRenderQuality(world);
  world.pitch(pitch);
  world.season(currentSeason);
  world.weather(currentWeather);environment.enable(true);
  sequenceButton.disabled=embed;
  el('load').hidden=true;clockUI.enable(true);world.time(clockMinute);world.cycle(cycling);update();
}catch(error){console.error(error);failed();}

}
start();



