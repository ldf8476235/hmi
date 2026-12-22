import {lengthM,forward,roadSection} from './section.js';

export const mainlineOuter=10.6;
export const mainlineStart=-96;
export const mainlineEnd=Math.ceil((lengthM+320)/12)*12;
let edgeRows=[];
export function refreshMainlineEdges(){
  edgeRows=[];
  for(let d=mainlineStart;d<=mainlineEnd;d+=4){
    const a=roadSection(d,-1),b=roadSection(d,1);
    edgeRows.push([-forward(d),a.axis-a.outside-(a.apron??0),b.axis+b.outside+(b.apron??0)]);
  }
}
refreshMainlineEdges();
export function motorwayEdges(z){
  let lo=0,hi=edgeRows.length-1;
  while(hi-lo>1){const mid=(lo+hi)>>1;if(edgeRows[mid][0]>z)lo=mid;else hi=mid;}
  const a=edgeRows[lo],b=edgeRows[hi],t=(z-a[0])/(b[0]-a[0]);
  return [a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
}
export function followsMainline(points){
  const a=points[0],b=points.at(-1);
  if(!a||!b||Math.abs(b[1]-a[1])<8)return false;
  const c=m=>{const [l,r]=motorwayEdges(m[1]);return (l+r)*.5;};
  const along=b[1]-a[1],drift=b[0]-a[0]-(c(b)-c(a));
  return Math.abs(drift)<Math.abs(along)*.43;
}
const lerpPoint=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t);
// Clip a short ramp surface/paint quad against the outer edges of both mainline
// shoulders. Process the two outsides independently so the median also stays clean.
export function keepOutsideMainline(quad,margin=.055){
  if(quad.every(p=>p[2]>edgeRows[0][0]||p[2]<edgeRows.at(-1)[0]))return [quad];
  const extras=quad.map(p=>motorwayEdges(p[2]));
  const result=[];
  for(const side of [-1,1]){
    const distance=(point,edges)=>side<0?edges[0]-point[0]-margin:point[0]-edges[1]-margin;
    const signed=quad.map((p,i)=>distance(p,extras[i]));
    if(signed.every(x=>x>=0)){result.push(quad);return result;}
    if(signed.every(x=>x<0))continue;
    const out=[];
    for(let i=0;i<quad.length;i++){
      const j=(i+1)%quad.length,a=quad[i],b=quad[j],x=signed[i],y=signed[j];
      if(x>=0)out.push(a);
      if((x<0)!==(y<0)){
        // Find the actual intersection with the cross-section envelope, including
        // where a strip edge crosses one of the 4 m mainline interpolation knots.
        let lo=0,hi=1;
        for(let k=0;k<17;k++){
          const t=(lo+hi)*.5,p=lerpPoint(a,b,t);
          if((distance(p,motorwayEdges(p[2]))>=0)===(x>=0))lo=t;else hi=t;
        }
        out.push(lerpPoint(a,b,x>=0?lo:hi));
      }
    }
    if(out.length>=3)result.push(out);
  }
  return result;
}
