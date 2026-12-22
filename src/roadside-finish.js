import * as T from 'three';
import {forward,railX,roadSection} from './section.js';
import {onBridge,atJunction,bridgeRanges} from './corridor-network.js';
import {outerRailSegment} from './outer-guardrail.js';
import {vergePoint,terminalKind,joinedBridgeRanges} from './embankment-profile.js';

const tint=new T.Color();
const shade=(d,side)=>.91+.11*Math.sin(d*.091+side)+.058*Math.cos(d*.19-side*.8);

export function buildRoadsideFinish(scene,start,end,elevation,isSurvey,textures){
  const root=new T.Group();
  root.name='ultra-roadside-finish';root.visible=false;scene.add(root);
  const matte=(color,map=null)=>new T.MeshStandardMaterial({color,map,vertexColors:true,roughness:.96,side:T.DoubleSide});
  const pebble=matte(0xb1a797,textures.gravel);
  const clay=matte(0xa7957b,textures.gravel);
  const steel=new T.MeshStandardMaterial({color:0x999e9b,metalness:.46,roughness:.52});
  const bolt=new T.MeshLambertMaterial({color:0x555653});
  const joint=new T.MeshLambertMaterial({color:0x383a38});
  const jointEdge=new T.MeshLambertMaterial({color:0x97968f});
  const face=new T.MeshLambertMaterial({color:0x9a948a});
  function bankPoint(d,side,t){
    const [x,y]=vergePoint(roadSection(d,side),side,elevation(d),t);
    return [x,y+.027,-forward(d)];
  }
  function pack(){
    const pos=[],uv=[],colors=[];
    function add(a,b,c,d,gain,inner=1,outer=1){
      for(const [p,s] of [[a,inner],[b,outer],[c,inner],[c,inner],[b,outer],[d,outer]]){
        pos.push(...p);uv.push(p[0]*.58,p[2]*.58);
        tint.setScalar(Math.max(.26,Math.min(1.2,gain*s)));
        colors.push(tint.r,tint.g,tint.b);
      }
    }
    function finish(parent,mat){
      if(!pos.length)return;
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
      g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
      g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
      g.computeVertexNormals();parent.add(new T.Mesh(g,mat));
    }
    return {add,finish};
  }
  function ribbon(store,d,b,side,t,u,g,inner,outer){
    store.add(bankPoint(d,side,t),bankPoint(d,side,u),bankPoint(b,side,t),bankPoint(b,side,u),g,inner,outer);
  }
  for(let begin=start;begin<end;begin+=192){
    const local=new T.Group(),g=pack(),soil=pack();
    for(let d=begin;d<Math.min(end,begin+192);d+=4){
      const b=d+4;
      if([d,(d+b)/2,b].some(t=>onBridge(t)||atJunction(t)))continue;
      for(const side of [-1,1]){
        const g0=shade(d,side);
        // Narrow gravel bench; broken bare-soil scars never reach the pavement.
        const shoulder=.145+.027*Math.sin(d*.044+side);
        ribbon(g,d,b,side,.006,shoulder,g0,1.12,.65);
        if(Math.sin(d*.034+side)+.6*Math.sin(d*.093)>-.58){
          const inner=.71+.053*Math.sin(d*.053),outer=.93+.042*Math.sin(d*.017+side);
          ribbon(soil,d,b,side,inner,outer,g0,.76,1.07);
        }
      }
    }
    for(const [storage,m] of [[g,pebble],[soil,clay]])storage.finish(local,m);
    if(local.children.length)root.add(local);
  }
  function box(x,y,z,w,h,length,angle,material,parent=root){
    const o=new T.Mesh(new T.BoxGeometry(w,h,length),material);
    o.position.set(x,y,z);o.rotation.y=angle;parent.add(o);
    return o;
  }
  const rootCap=new T.Group();root.add(rootCap);
  for(const side of [-1,1]){
    for(let d=start+4;d<end-4;d+=4){
      if(!(atJunction(d-4)||atJunction(d)||atJunction(d+4)))continue;
      const direction=terminalKind(!!outerRailSegment(d-4,side,elevation,isSurvey),!!outerRailSegment(d,side,elevation,isSurvey));
      if(!direction)continue;
      const x=railX(d,side,'outside'),z=-forward(d);
      const a=-Math.atan2(railX(d+2,side,'outside')-railX(d-2,side,'outside'),forward(d+2)-forward(d-2));
      // Ends stay on the outside face and overlap the existing rail rather
      // than projecting across the opening or into the travel lane.
      const y=elevation(d),shift=.28*direction;
      const cap=box(x+side*.095-Math.sin(a)*shift,y+.572,z-Math.cos(a)*shift,.23,.49,.60,a,steel,rootCap);
      cap.rotation.y+=direction*side*.12;
      box(x+side*.117,y+.356,z,.15,.71,.19,a,steel,rootCap);
      box(x-side*.033,y+.60,z,.038,.12,.18,a,bolt,rootCap);
    }
  }
  for(const ends of joinedBridgeRanges(bridgeRanges)){
    for(const [which,d] of ends.entries()){
      if(d<start||d>end)continue;
      for(const side of [-1,1]){
        const s=roadSection(d,side);
        const mid=(s.outside+s.inside)/2,span=s.outside-s.inside;
        const x=s.axis+side*mid,y=elevation(d),z=-forward(d);
        const a=-Math.atan2(roadSection(d+1,side).axis-roadSection(d-1,side).axis,forward(d+1)-forward(d-1));
        box(x,y+.010,z,span-.07,.016,.17,a,joint);
        for(const off of [-.104,.104])box(x+Math.sin(a)*off,y+.014,z+Math.cos(a)*off,span-.08,.014,.042,a,jointEdge);
        const edgeX=s.axis+side*(s.outside+.11);
        const f=which===0?-.75:.75;
        box(edgeX+Math.sin(a)*f,y-.225,z+Math.cos(a)*f,.23,.39,1.6,a,face);
      }
    }
  }
  return root;
}
