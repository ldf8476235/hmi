
import {groups,scenes} from './samples.js';

const playlist=groups.filter(([,ids])=>ids.some(id=>scenes[id].event)).map(([title,ids])=>({
  title, clips:ids.flatMap(id=>scenes[id].steps.map((step,index)=>({
    id,index,title:step.label,duration:step.assist==='AEB'?4.5:step.clear?3.4:4.1,
    nextPosition:scenes[id].steps[index+1]?.position??Infinity
  })))
}));

export function createSequence(openClip){
  let mode='idle',group=0,index=0,elapsed=0;

  function playClip(){
    elapsed=0;
    mode='playing';
    openClip(playlist[group].clips[index]);
  }

  function start(){
    group=0;index=0;playClip();
  }

  return {
    start,
    stop(){mode='idle';elapsed=0;},
    pause(){if(mode==='playing')mode='paused';},
    resume(){if(mode==='paused')mode='playing';},
    next(){
      if(mode!=='waiting')return false;
      group++;index=0;playClip();return true;
    },
    advance(seconds,ready=true){
      if(mode!=='playing')return false;
      elapsed+=seconds;
      if(elapsed+1e-6<playlist[group].clips[index].duration||!ready)return false;
      if(index+1<playlist[group].clips.length){
        index++;playClip();
      }else{
        mode=group+1<playlist.length?'waiting':'finished';
      }
      return true;
    },
    get view(){
      const item=playlist[group],clip=item.clips[index];
      return {mode,group,total:playlist.length,title:item.title,clip,index,clips:item.clips.length,
        elapsed,ratio:(index+Math.min(1,elapsed/clip.duration))/item.clips.length};
    }
  };
}

