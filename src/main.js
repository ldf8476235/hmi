import {bindSeasonPicker} from './seasons.js';
import {bindWeatherPicker} from './weather.js';
import {directionSelector,lengthM,endName} from './section.js';
import {extensionM} from './extended-routes.js';
import {createHighway} from './highway.js';
import {settlementFocus} from './settlement-plan.js';
import {bindRenderQuality} from './render-quality.js';
import {parseClock,solarPreset} from './solar.js';
import {clockControls,saveClock} from './clock-controls.js';

const canvas = document.querySelector('#road');
const notice = document.querySelector('#notice');
const play = document.querySelector('#play');
const reset = document.querySelector('#reset');
const modes = [...document.querySelectorAll('[data-mode]')];
const looks = [...document.querySelectorAll('[data-look]')];
const orbitTools=document.querySelector('#orbit-tools');
const zoomButtons=[...orbitTools.querySelectorAll('[data-zoom]')];
const seek=document.querySelector('#seek');
const weatherPicker=document.querySelector('#weather');
const seasonPicker=document.querySelector('#season');
const clockRoot=document.querySelector('#sunClock');
const controls = [...clockRoot.querySelectorAll('input,button'),seasonPicker, weatherPicker, play, reset, seek, ...modes, ...looks, ...zoomButtons, document.querySelector('#renderQuality'),document.querySelector('#renderFpsLimit')];

function unavailable(message) {
  controls.forEach(button => button.disabled = true);
  notice.hidden = false;
  notice.textContent = message;
  const retry = document.createElement('button');
  retry.textContent = '重新加载';
  retry.onclick = () => location.reload();
  notice.append(retry);
}

directionSelector(document.querySelector('#direction'));
async function start() {
  canvas.addEventListener('webglcontextlost', () => unavailable('图形渲染已中断。'));
  try {
    let driving=false;
    const progress=document.querySelector('#progress');
    let world;
    const clock=clockControls(clockRoot,{
      seek(m){world.time(m);},
      cycle(v){world.cycle(v);},
      stop(){saveClock(Number(clockRoot.querySelector('input').value));}
    });
    clockRoot.querySelector('input').onchange=e=>saveClock(Number(e.currentTarget.value));
    world = await createHighway(canvas,null,(metres,arrived)=>{
      seek.value=metres;
      progress.textContent=arrived?'已到达'+endName:(metres/1000).toFixed(2)+' / '+(lengthM/1000).toFixed(2)+' km';
      if(arrived){
        driving=false;
        play.textContent='▷　重新漫游';
        play.setAttribute('aria-pressed','false');
      }
    },(minutes,solar)=>{
      clock.read(minutes);
      modes.forEach(b=>b.setAttribute('aria-pressed',String(solarPreset(b.dataset.mode,seasonPicker.value)===minutes)));
    });
    bindRenderQuality(world);
    bindSeasonPicker(seasonPicker, value=>world.season(value));
    bindWeatherPicker(weatherPicker, mode=>world.weather(mode));
    notice.hidden = true;
    controls.forEach(button => button.disabled = false);

    function setDriving(value) {
      driving = value;
      world.play(value);
      play.setAttribute('aria-pressed', String(value));
      play.textContent = value ? 'Ⅱ　暂停漫游' : '▷　开始漫游';
    }
    function setLook(direction,focus=null) {
      world.look(direction,focus);
      document.querySelector('#viewName').textContent={aerial:'斜俯视',sun:'太阳方向',orbit:'3D 自由视角'}[direction]??'驾驶视角';
      orbitTools.hidden=direction!=='orbit';
      looks.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.look === direction)));
    }
    looks.forEach(button => button.onclick = () => setLook(button.dataset.look));
    zoomButtons.forEach(button=>button.onclick=()=>world.orbitZoom(Number(button.dataset.zoom)));
    seek.max=lengthM;
    seek.oninput=()=>{setDriving(false);world.seek(Number(seek.value));};
    const params=new URLSearchParams(location.search);
    const initialMinute=parseClock(params.get('time'));
    if(initialMinute!==null)world.time(initialMinute);
    const comparison=location.pathname.endsWith('/drive-landscape.html');
    const requestedFocus=params.get('focus');
    const district=settlementFocus(requestedFocus);
    const focus=(district||['service','village'].includes(requestedFocus))?requestedFocus:null;
    const west=params.get('direction')==='west';
    const serviceStation=west?2676:10250;
    const focusStation=district?.station??(extensionM+(focus==='village'?(west?3320:9600):serviceStation));
    const initial=Number(params.get('metres') ?? (focus?focusStation:comparison?(west?11100:1350):0));
    if(Number.isFinite(initial))world.seek(initial);
    const view=params.get('view')??(focus?'orbit':null);
    if(looks.some(button=>button.dataset.look===view))setLook(view,focus);
    play.onclick = () => setDriving(!driving);
    reset.onclick = () => {
      world.reset();
      setLook('front');
      setDriving(false);
    };
    for (const button of modes) button.onclick = () => {
      world.cycle(false);clock.setRunning(false);
      const minute=solarPreset(button.dataset.mode,seasonPicker.value);
      world.time(minute);saveClock(minute);
    };
  } catch {
    unavailable('场景未能载入，请检查浏览器图形加速后重试。');
  }
}
start();
