
import {lengthM} from '../section.js';

const samples=[
  {id:'route-work',at:.18,width:155,type:'work',short:'道路施工',tone:'warning'},
  {id:'route-maint',at:.41,width:180,type:'maint',short:'养护作业',tone:'warning'},
  {id:'route-water',at:.63,width:110,type:'water',short:'路面积水',tone:'water'},
  {id:'route-accident',at:.84,width:60,type:'accident',short:'交通事故',tone:'danger'}
].map(({at,width,...event})=>{
  const from=Math.round(lengthM*at/10)*10;
  return {...event,from,to:Math.min(lengthM,from+width)};
});

export function horizonEvents(state,available){
  const upstream=state.feed?available.filter(event=>event.segment===state.segment&&event.direction===state.direction):state.external?[]:samples;
  return upstream.filter(event=>event.located!==false&&event.to>=state.position&&event.from<=lengthM)
    .map(event=>({...event,tone:event.tone??(event.type==='water'?'water':
      ['debris','accident','slope'].includes(event.type)?'danger':'warning'),wasPreview:!state.external}));
}

