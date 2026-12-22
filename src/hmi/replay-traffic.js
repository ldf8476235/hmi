
const track=(id,lane,position,speed,details={})=>({id,lane,position,speed,...details});
export function replayTraffic(state,step,event){
  const t=state.time;
  const moving=(id,lane,position,speed,details)=>track(id,lane,position+t*speed/3.6,speed,details);
  switch(state.id){
  case 'flow':{
    if(step.clear&&!state.continuous)return [moving('flow-cleared-inner','l1',step.position+120,91),
      moving('flow-cleared-outside','l4',step.position+70,75)];
    const first=event.from+17;
    const result=[moving('flow-lead','l2',step.position+42,47,{brake:state.index===1})];
    for(const [index,lane] of ['l1','l2','l3','l4'].entries()){
      const speed=step.clear?75+index*3:26+index*3;
      for(let i=0;i<4;i++){
        result.push(moving('queue-'+lane+'-'+i,lane,first+index*7+i*(11.6+index*1.4),speed,
          {brake:(i+index)%3!==1,kind:i===1&&lane==='l4'?'van':undefined}));
      }
    }
    return result;
  }
  case 'work':
    return [moving('work-lead','l3',step.position+41,65),moving('work-through','l2',step.position+82,73),
      moving('work-far','l1',step.position+145,85)];
  case 'merge':
    return [moving('merge-front','l4',event.from+20+state.index*12,74),
      moving('merge-yield','l4',event.from-57+state.index*19,50,{brake:state.index===1})];
  case 'blind':
    return [moving('bg-01','l2',step.position+27,52,{kind:'van'}),
      moving('bg-02','l2',120,50)];
  case 'aeb':
    return [moving('aeb-left','l1',step.position+44,76),moving('aeb-outside','l4',step.position+82,72)];
  case 'maint':
    return [moving('maint-pass','l3',step.position+35,56),moving('maint-through','l1',step.position+105,87)];
  case 'accident':
    return [moving('rescue-through','l2',step.position+28,52,{brake:state.index>=2&&state.index<=4}),
      moving('rescue-far','l1',step.position+91,62),moving('rescue-left','l3',step.position+147,57)];
  case 'rain':
    return [moving('wet-left','l1',step.position+51,58),
      moving('wet-ahead','l2',step.position+85,55,{brake:state.index===1}),
      moving('wet-far','l3',step.position+128,53)];
  default:
    return [moving('bg-01','l4',step.position+40,76),moving('bg-02','l1',step.position+92,90)];
  }
}


