export const bankFractions=[0,.14,.66,1];
const fall=[0,.085,.735,1];

// Retain the surveyed shoulder edge and the original toe, smoothing the
// change from the shoulder bench to the slope and from the slope to the field.
export function bankHeight(fraction, roadY) {
  const t=Math.min(1,Math.max(0,fraction));
  const i=t<=bankFractions[1]?0:t<=bankFractions[2]?1:2;
  const w=(t-bankFractions[i])/(bankFractions[i+1]-bankFractions[i]);
  const depth=fall[i]+(fall[i+1]-fall[i])*w;
  const top=roadY-.045;
  return top+(-2.04-top)*depth;
}

export function vergePoint(section,side,roadY,fraction){
  return [section.axis+side*(section.outside+(section.apron??0)+.30+(2.5+roadY)*fraction),bankHeight(fraction,roadY)];
}
export function ditchLine(section,side,roadY,offset){
  return section.axis+side*(section.outside+(section.apron??0)+3.50+roadY+offset);
}
export function terminalKind(before,after){
  return before===after?0:before?-1:1;
}

export function joinedBridgeRanges(ranges){
  const sorted=ranges.map(r=>r.slice()).sort((a,b)=>a[0]-b[0]),result=[];
  for(const [start,end] of sorted){
    const prev=result.at(-1);
    if(prev&&start<=prev[1]+1)prev[1]=Math.max(end,prev[1]);
    else if(end-start>2)result.push([start,end]);
  }
  return result;
}

