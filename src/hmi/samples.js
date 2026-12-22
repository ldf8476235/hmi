import {mergeStation,ingressOffset} from '../corridor-network.js';
import {direction,visualLaneOffset} from '../section.js';
// Along-route positions are local metres. Business kilometre posts are display labels only.
export const route = { id:'demo-main', direction, vehicle:'ego-01', mapVersion:'plain-v1',
  baseM:835050, lanes:['l1','l2','l3','l4','shoulder'], limits:[120,100,100,100], offsets:[3.55,7.28,11.05,14.8,18.15] };
export function rampOffset(station){
  // Keep the mapped ramp away from the merge, then join the fitted outer lane.
  const outer=route.offsets[3];
  const blend=1-Math.min(1,Math.max(0,(mergeStation-station)/55));
  return ingressOffset(station)+blend*(visualLaneOffset(station,outer)-outer);
}
export function laneOffset(lane,station){
  if(lane==='ramp')return rampOffset(station);
  return visualLaneOffset(station,route.offsets[route.lanes.indexOf(lane)]??route.offsets[1]);
}
const step = (label,position,speed,options={}) => ({label,position,speed,...options});
const cleared = (position,label='管控解除') => step(label,position,90,{clear:true});
const event = (type,title,short,lane,from,to,priority=2) => ({
  type,title,short,lane,from,to,priority,segment:route.id,direction:route.direction,range:320
});
export const scenes = {
 cruise:{name:'常态巡航',steps:[step('正常行驶',0,90)]},
 flow:{name:'拥堵与动态限速',event:event('flow','前方道路拥堵','拥堵区',1,150,360,3),steps:[
  step('拥堵识别',0,90),step('分车道限速待生效',35,86,{pending:[100,80,60,60]}),
  step('分车道限速生效',125,76,{limits:[100,80,60,60]}),
  step('硬路肩授权开放',175,60,{limits:[100,80,60,60],shoulder:60,authorized:'ego-01',title:'硬路肩已开放',hint:'本车获准借道，限速 60 km/h'}),
  cleared(368,'驶出授权区间')]},
 work:{name:'道路施工',event:event('work','前方施工','施工区',3,150,335),steps:[
  step('施工进场',0,85),step('围栏生效',53,78,{closed:3,title:'外侧车道封闭'}),
  step('锥桶移位',100,65,{closed:3,shift:1,title:'前方锥桶移位'}),
  step('锥桶复位',139,65,{closed:3}),cleared(200,'撤场并解除封闭')]},
 merge:{name:'匝道合流',ramp:true,event:event('merge','前方匝道合流','合流区',3,128,178),steps:[
  step('匝道接近',25,65,{lane:'ramp'}),step('主线车辆留隙',82,60,{lane:'ramp',title:'注意主线来车'}),
  step('汇入主线',154,68,{lane:'ramp',title:'择机汇入主线'}),step('恢复巡航',185,80,{lane:'l4',clear:true})]},
 blind:{name:'遮挡慢车补盲',event:event('blind','前方慢车','路侧慢车',1,120,120),steps:[
  step('路侧发现慢车',0,85,{hint:'慢车 50 km/h'}),step('减速跟随',46,55,{hint:'慢车 50 km/h'}),
  step('解除遮挡',120,65,{clear:true})]},
 aeb:{name:'遗撒物与紧急制动',event:event('debris','前方路面遗撒','遗撒物',1,150,150,0),steps:[
  step('遗撒物预警',0,76),step('接近障碍物',140,26,{title:'注意避让遗撒物'}),
  step('车端回报停稳',145,0,{assist:'AEB',title:'紧急制动已停稳',hint:'障碍物仍在前方'}),
  step('障碍清除并恢复',158,40,{clear:true,assist:'人工'})]},
 maint:{name:'养护车辆作业',event:event('maint','前方养护作业','养护车',3,128,220),steps:[
  step('低速作业',0,85,{hint:'作业车 20 km/h'}),step('辅助避让',75,65,{lane:'l2',assist:'LCC',hint:'保持内侧通行'}),
  step('人工接管',116,60,{assist:'人工'}),cleared(255,'通过作业区')]},
 accident:{name:'事故与救援',event:event('accident','前方疑似事故','事故点',3,112,216,1),steps:[
  step('疑似事故',0,85),step('事故确认',25,75,{title:'前方交通事故'}),
  step('外侧车道封闭',62,60,{closed:3,limits:[80,60,60,60],title:'外侧车道封闭'}),
  step('救援车辆到场',85,55,{closed:3,limits:[80,60,60,60],rescue:true,title:'前方事故救援'}),
  step('清障完成，封闭持续',109,55,{closed:3,limits:[80,60,60,60],clean:true,title:'外侧车道仍封闭'}),
  cleared(150)]},
 rain:{name:'降雨、积水与边坡',event:event('water','前方降雨积水','积水段',3,135,238,1),steps:[
  step('降雨预警',0,83),step('积水限速生效',55,59,{limits:[80,60,60,60]}),
  step('边坡风险',92,55,{type:'slope',wetApproach:true,title:'路侧边坡风险',short:'边坡风险'}),
  step('外侧封闭',122,48,{type:'slope',wetApproach:true,short:'边坡风险',closed:3,title:'外侧车道封闭'}),
  cleared(195)]}
};
// Retain the replay phases while placing their approach on the mapped entrance.
const mergeShift=mergeStation-170;
for(const frame of scenes.merge.steps)frame.position+=mergeShift;
scenes.merge.event.from+=mergeShift;
scenes.merge.event.to+=mergeShift;
export const groups=[
 ['常态巡航',['cruise']],['动态限速与拥堵治理',['flow']],['道路施工',['work']],
 ['匝道合流与协同避撞',['merge','blind','aeb']],['养护车辆作业',['maint']],
 ['交通事故应急',['accident']],['降雨、积水与边坡',['rain']]
];
