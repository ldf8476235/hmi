import * as T from 'three';
import {motorwayEdges,mainlineStart,mainlineEnd} from './mainline-envelope.js';
import {forward} from './section.js';
import {roadHeight,nearestRoadHeight} from './corridor-network.js';

// Project only measured crossings onto the same four-metre grid as the asphalt.
// The per-vertex metric encodes distance across the deck and its height above the road.
export function crossingLight(scene,decks,light){
  const xyz=[],metric=[],index=[];
  function offset([x,z]){
    const [a,b]=motorwayEdges(z);
    return x-(a+b)*.5;
  }
  for(const {points,width,height} of decks){
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],u=offset(a),v=offset(b);
      if(u*v>0||u===v)continue;
      const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
      if(len<.1||Math.abs(u-v)<len*.25)continue;
      const t=u/(u-v),nx=-dz/len,nz=dx/len;
      const {station}=nearestRoadHeight([a[0]+dx*t,a[1]+dz*t]);
      const mid=Math.round(station/4)*4;
      const span=4*Math.ceil(13*len/Math.abs(u-v));
      const start=Math.max(mainlineStart,mid-span),end=Math.min(mainlineEnd,mid+span);
      for(let d=start;d<=end;d+=4){
        const z=-forward(d),y=roadHeight(d),k=xyz.length/3;
        for(const x of motorwayEdges(z)){
          xyz.push(x,y+.039,z);
          metric.push((x-a[0])*nx+(z-a[1])*nz,nx*(height-y),nz*(height-y),width*.5);
        }
        if(d>start)index.push(k-2,k-1,k,k,k-1,k+1);
      }
      break;
    }
  }
  if(!index.length)return;
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geo.setAttribute('metric',new T.Float32BufferAttribute(metric,4));
  geo.setIndex(index);
  const mat=new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{solarCast:light},
    vertexShader:`
      uniform vec4 solarCast;
      attribute vec4 metric;
      varying vec2 shade;
      void main(){
        shade=vec2(metric.x-dot(solarCast.xy,metric.yz),metric.w);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform vec4 solarCast;
      varying vec2 shade;
      void main(){
        float penumbra=max(.26,fwidth(shade.x));
        float a=1.-smoothstep(-penumbra,penumbra,abs(shade.x)-shade.y);
        gl_FragColor=vec4(.052,.076,.101,a*(.06+.49*solarCast.z)*(1.-solarCast.w));
      }`
  });
  const mesh=new T.Mesh(geo,mat);
  mesh.name='mapped-crossing-shade';
  scene.add(mesh);
}
