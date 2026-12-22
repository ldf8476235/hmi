import * as T from 'three';
import {junctions,unpack,insideMerge,rampStripeVisible,rampPaintPoint,pavementFrame} from './junctions.js';
import {motorwayEdges} from './mainline-envelope.js';
import {nearestRoadHeight,roadHeight} from './corridor-network.js';

// Batches are local to each interchange so distant ramps can be culled together.
export function buildJunctions(scene,batches,paving,paint){
  const concrete=new T.MeshLambertMaterial({color:0x919698,side:T.DoubleSide});
  const metal=new T.MeshLambertMaterial({color:0xb7c1c5,side:T.DoubleSide});
  const groups=new Map(),posts=[],piers=[];
  function quad(out,a,b,c,d){out.push(...a,...b,...c,...c,...b,...d);}
  function ribbon(out,a,b,w,dy){
    const dx=b[0]-a[0],dz=b[2]-a[2],len=Math.hypot(dx,dz);
    if(len<.01)return;
    const edge=([x,y,z],s)=>[x-s*dz*w/(2*len),y+dy,z+s*dx*w/(2*len)];
    quad(out,edge(a,1),edge(a,-1),edge(b,1),edge(b,-1));
  }
  for(const {link,vertices,surface,points} of junctions){
    const key=Math.floor(points[0][1]/640);
    if(!groups.has(key))groups.set(key,{road:[],lines:[],deck:[],rail:[]});
    const {road,lines,deck,rail}=groups.get(key);
    for(const index of link.faces){
      const [x,y,z]=vertices[index];
      road.push(x,y,z);
      deck.push(x,y-.50,z);
    }
    for(const [type,width,path] of link.lines){
      let s=0,a=surface(unpack(path[0]));
      for(let i=1;i<path.length;i++){
        const b=surface(unpack(path[i])),len=Math.hypot(b[0]-a[0],b[2]-a[2]);
        const at=t=>a.map((v,j)=>v+(b[j]-v)*t/len);
        for(let u=0;u<len;){
          const phase=(s+u)%12;
          const v=Math.min(len,u+(type===1?(phase<6?6:12)-phase:len));
          if(v<=u)break;
          if((type!==1||phase<6)&&rampStripeVisible(at((u+v)/2),roadHeight)){
            ribbon(lines,rampPaintPoint(at(u),roadHeight),rampPaintPoint(at(v),roadHeight),width/100,.048);
          }
          u=v;
        }
        a=b;s+=len;
      }
    }
    for(const [start,end] of link.rails){
      const a=surface(unpack(start)),b=surface(unpack(end));
      const raised=([x,y,z],h)=>[x,y+h,z];
      quad(deck,a,b,raised(a,-.5),raised(b,-.5));
      if(insideMerge(a,roadHeight)||insideMerge(b,roadHeight))continue;
      quad(rail,raised(a,.42),raised(b,.42),raised(a,.79),raised(b,.79));
      ribbon(rail,a,b,.13,.79);
      ribbon(rail,a,b,.11,.60);
      posts.push([a[0],a[1]+.38,a[2],.13,.80,.13]);
    }
    let since=0;
    for(let i=1;i<points.length;i++){
      const [x,z]=points[i];
      since+=Math.hypot(x-points[i-1][0],z-points[i-1][1]);
      if(since<24)continue;
      const [,y]=surface(points[i]);
      if(y<-.4)continue;
      const [l,r]=motorwayEdges(z);
      if(x>=l-3&&x<=r+3)continue;
      if(junctions.some(other=>other.link!==link&&other.closest(x,z).distance<9))continue;
      if(nearestRoadHeight([x,z]).gap<17)continue;
      piers.push([x,(y-2.55)/2,z,1.25,y+1.55,1.25]);
      since=0;
    }
  }
  for(const group of groups.values()){
    for(const [key,material] of [['road',paving],['lines',paint],['deck',concrete],['rail',metal]]){
      const pos=group[key];
      if(!pos.length)continue;
      // Survey polygons and painted paths have independent winding. Use
      // upward faces so they can share the mainline's single-sided materials.
      if(key==='road'||key==='lines'){
        for(let i=0;i<pos.length;i+=9){
          const up=(pos[i+5]-pos[i+2])*(pos[i+6]-pos[i])-(pos[i+3]-pos[i])*(pos[i+8]-pos[i+2]);
          if(up<0)for(let j=i+3;j<i+6;j++)[pos[j],pos[j+3]]=[pos[j+3],pos[j]];
        }
      }
      const geometry=new T.BufferGeometry();
      geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
      if(key==='road'){
        const uv=[],lane=[],frame=[];
        for(let i=0;i<pos.length;i+=3){
          const [u,v,offset]=pavementFrame(pos[i],pos[i+2]);
          uv.push(u,v);lane.push(offset);frame.push(0,0,10);
        }
        geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
        geometry.setAttribute('laneOffset',new T.Float32BufferAttribute(lane,1));
        geometry.setAttribute('edgeFrame',new T.Float32BufferAttribute(frame,3));
      }
      geometry.computeVertexNormals();
      const mesh=new T.Mesh(geometry,material);
      mesh.receiveShadow=true;
      scene.add(mesh);
    }
  }
  if(posts.length)batches(scene,new T.BoxGeometry(),metal,posts);
  if(piers.length)batches(scene,new T.BoxGeometry(),concrete,piers,true);
}
