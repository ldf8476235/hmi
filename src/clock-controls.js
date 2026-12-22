import {formatClock,minuteValue} from './solar.js';

export function clockControls(root,{seek,cycle,stop}){
  const slider=root.querySelector('[data-clock-range]');
  const output=root.querySelector('[data-clock-output]');
  const button=root.querySelector('[data-clock-play]');
  let running=false;
  const read=m=>{
    const min=minuteValue(m),text=formatClock(min);
    slider.value=String(min);
    output.textContent=text;
    slider.setAttribute('aria-valuetext',text+' 北京时间');
  };
  const setRunning=v=>{
    running=v;
    button.setAttribute('aria-pressed',String(v));
    button.textContent=v?'暂停日夜':'播放全天';
  };
  slider.oninput=()=>{
    if(running){setRunning(false);cycle(false);}
    seek(Number(slider.value));
  };
  button.onclick=()=>{
    setRunning(!running);cycle(running);
    if(!running)stop?.();
  };
  return {read,setRunning,enable(v){button.disabled=slider.disabled=!v;}};
}

export function saveClock(minutes){
  const url=new URL(location.href);
  url.searchParams.set('time',formatClock(minutes));
  history.replaceState(history.state,'',url);
}
