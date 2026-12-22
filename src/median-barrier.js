import * as T from 'three';
import {roadSection,forward} from './section.js';

const concreteHeight=1.29;
const fenceHeight=.86;
const fenceTop=concreteHeight+fenceHeight;
const panelLength=3;
const concreteVariants=4;
const picketPitch=.175;
const chunkLength=384;
export function medianSpan(distance){
  const left=roadSection(distance,-1), right=roadSection(distance,1);
  const leftEdge=left.axis-left.inside, rightEdge=right.axis+right.inside;
  // The concrete base replaces the former grass all the way to the paved inner edges.
  return {leftEdge,rightEdge,x:(leftEdge+rightEdge)/2,width:rightEdge-leftEdge};
}

function texture(width,height,paint){
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const c=canvas.getContext('2d');paint(c,width,height);
  const image=new T.CanvasTexture(canvas);
  image.wrapS=T.RepeatWrapping;
  image.colorSpace=T.SRGBColorSpace;
  image.anisotropy=4;
  return image;
}

function concreteTexture(){
  const panelWidth=256;
  return texture(panelWidth*concreteVariants,128,(c,w,h)=>{
    const baseTones=['#c7c4bd','#c0beb7','#cac6bf','#c4c2ba'];
    for(let block=0;block<concreteVariants;block++){
      c.save();c.translate(block*panelWidth,0);
      c.beginPath();c.rect(0,0,panelWidth,h);c.clip();
      c.fillStyle=baseTones[block];c.fillRect(0,0,panelWidth,h);
      let state=7357+block*19291;
      const rand=()=>{
        state=(Math.imul(state,1664525)+1013904223)>>>0;
        return state/4294967296;
      };
      // Low-contrast curing marks break up large uniform faces.
      for(let n=0;n<36;n++){
        const x=rand()*panelWidth,y=rand()*h,r=10+rand()*34;
        const tint=rand()<.56?'94,91,83':'248,246,240';
        const patch=c.createRadialGradient(x,y,0,x,y,r);
        patch.addColorStop(0,`rgba(${tint},${.035+rand()*.095})`);
        patch.addColorStop(1,`rgba(${tint},0)`);
        c.fillStyle=patch;c.fillRect(x-r,y-r,2*r,2*r);
      }
      // Slight roadside grime towards the toe; keep it diffuse and patchy.
      for(let n=0;n<12;n++){
        const x=rand()*panelWidth,y=h-4-rand()*15,r=7+rand()*17;
        const dirt=c.createRadialGradient(x,y,0,x,y,r);
        dirt.addColorStop(0,`rgba(96,89,76,${.065+rand()*.13})`);
        dirt.addColorStop(1,'rgba(96,89,76,0)');
        c.fillStyle=dirt;c.fillRect(x-r,y-r,2*r,2*r);
      }
      // Fine air pores and occasional light aggregate, visible only up close.
      for(let n=0;n<1900;n++){
        const x=rand()*panelWidth,y=rand()*h;
        const grain=rand();
        c.fillStyle=grain<.09?'#6a655849':grain<.52?'#807b6b25':'#fffaf023';
        c.fillRect(x,y,grain<.09?1:1+rand()*1.6,grain<.09?1.3:1);
      }
      // Exposure on the cap, run-off below the joint and road spray near ground.
      const depth=c.createLinearGradient(0,0,0,h);
      depth.addColorStop(0,'#fff6e946');depth.addColorStop(.11,'#e7e8e300');
      depth.addColorStop(.58,'#635f5200');depth.addColorStop(.91,'#413a2f37');
      depth.addColorStop(1,'#39383277');
      c.fillStyle=depth;c.fillRect(0,0,panelWidth,h);
      for(let i=0;i<13;i++){
        const x=i<4?rand()*12:rand()*panelWidth;
        const run=c.createLinearGradient(x,11,x,30+rand()*82);
        run.addColorStop(0,'#504f4619');run.addColorStop(1,'#69635300');
        c.fillStyle=run;c.fillRect(x,10,1+rand()*4,h-10);
      }
      // The reference has a seam and a small dark triangular detail per cast panel.
      c.fillStyle='#686865';c.fillRect(0,0,2,h);
      c.fillStyle='#d8d6cf';c.fillRect(2,0,2,h);
      const opening=()=>{
        c.beginPath();c.moveTo(127,53);c.quadraticCurveTo(130,49,133,55);
        c.lineTo(140,77);c.lineTo(134,79);c.lineTo(130,72);c.lineTo(127,72);
        c.lineTo(124,79);c.lineTo(119,77);c.closePath();
      };
      opening();c.fillStyle='#555652';c.fill();
      c.save();c.clip();
      c.fillStyle='#282b2c';c.fillRect(128,50,13,30);
      c.restore();
      c.strokeStyle='#d8d6d099';c.lineWidth=1.3;opening();c.stroke();
      c.restore();
    }
  });
}

function fenceTexture(){
  // Repeating cutout pickets, rather than tens of thousands of individually submitted meshes.
  return texture(128,8,(c,w,h)=>{
    c.clearRect(0,0,w,h);
    const grad=c.createLinearGradient(53,0,75,0);
    grad.addColorStop(0,'#69737a');grad.addColorStop(.3,'#c8ced0');grad.addColorStop(.66,'#a5afb4');grad.addColorStop(1,'#687178');
    c.fillStyle=grad;c.fillRect(53,0,22,h);
  });
}

function geometryBuilder(){
  const pos=[],uv=[],index=[];
  function point(p,u,v){const i=pos.length/3;pos.push(...p);uv.push(u,v);return i;}
  function quad(a,b,c,d){
    index.push(a,b,c,b,d,c);
  }
  return {point,quad,triangle(a,b,c){index.push(a,b,c);},mesh(material){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setIndex(index);g.computeVertexNormals();
    const m=new T.Mesh(g,material);
    m.receiveShadow=true;
    m.userData.medianBarrier=true;
    return m;
  }};
}

const wallProfile=[
  [-.50,-.08],[-.50,.075],[-.42,.14],[-.34,concreteHeight-.11],[-.29,concreteHeight-.025],[-.24,concreteHeight],
  [.24,concreteHeight],[.29,concreteHeight-.025],[.34,concreteHeight-.11],[.42,.14],[.50,.075],[.50,-.08]
];
function profiles(builder,rows,profile,repeat,vAt,scaleX){
  // Keep shared vertices along the route, but use separate vertices at bevels for crisp edges.
  for(let face=0;face<profile.length-1;face++){
    const a=profile[face],b=profile[face+1];
    let prev=null;
    for(const row of rows){
      const {d,x,y,z,width}=row;
      const u=d/repeat,w=scaleX?width:1;
      const p=builder.point([x+a[0]*w,y+a[1],z],u,vAt(a));
      const q=builder.point([x+b[0]*w,y+b[1],z],u,vAt(b));
      if(prev)builder.quad(prev[0],prev[1],p,q);
      prev=[p,q];
    }
  }
}
function railProfile(width,bottom,top){
  const w=width/2;
  return [[-w,bottom],[-w,top],[w,top],[w,bottom],[-w,bottom]];
}

export function buildMedianBarrier(scene,start,end,elevation){
  const wall=new T.MeshStandardMaterial({color:0xb4b5b6,map:concreteTexture(),roughness:.93});
  const rail=new T.MeshStandardMaterial({color:0xaab1b5,roughness:.56,metalness:.27});
  const fence=new T.MeshStandardMaterial({
    map:fenceTexture(),side:T.DoubleSide,alphaTest:.29,alphaToCoverage:true,roughness:.60,metalness:.15
  });
  function row(d){return {d,...medianSpan(d),y:elevation(d),z:-forward(d)};}
  for(let begin=start;begin<end;begin+=chunkLength){
    const finish=Math.min(begin+chunkLength,end);
    const rows=[row(begin)];
    // Use the pavement's 4 m section knots so both meshes meet between samples too.
    for(let d=begin+4;d<finish;d+=4)rows.push(row(d));
    rows.push(row(finish));

    const concrete=geometryBuilder();
    profiles(concrete,rows,wallProfile,panelLength*concreteVariants,p=>Math.max(0,Math.min(1,(p[1]+.08)/(concreteHeight+.08))),true);
    // End caps only at the ends of the modeled road. The chunks join without gaps.
    for(const [at,flip] of [[begin,true],[finish,false]]){
      if(at!==start&&at!==end)continue;
      const r=row(at);
      const points=wallProfile.map(([x,y])=>concrete.point([r.x+x*r.width,r.y+y,r.z],.25/concreteVariants,.91));
      const mid=concrete.point([r.x,r.y+.29,r.z],.25/concreteVariants,.91);
      for(let i=0;i<points.length;i++){
        const a=points[i],b=points[(i+1)%points.length];
        concrete.triangle(mid,flip?b:a,flip?a:b);
      }
    }

    const steel=geometryBuilder();
    profiles(steel,rows,railProfile(.054,fenceTop-.042,fenceTop),panelLength,()=>0,false);
    profiles(steel,rows,railProfile(.036,concreteHeight+.065,concreteHeight+.102),panelLength,()=>0,false);
    for(let station=begin;station<finish;station+=panelLength){
      const r=row(station);
      const a={...r,z:r.z+.027},b={...r,z:r.z-.027};
      const post=railProfile(.052,concreteHeight,fenceTop-.018);
      profiles(steel,[a,b],post,panelLength,()=>0,false);
      for(const [face,reverse] of [[a,true],[b,false]]){
        const v=post.slice(0,4).map(([x,y])=>steel.point([face.x+x,face.y+y,face.z],0,0));
        if(reverse)steel.quad(v[1],v[0],v[2],v[3]);
        else steel.quad(v[0],v[1],v[3],v[2]);
      }
    }

    const screen=geometryBuilder();
    let prev=null;
    for(const {d,x,y,z} of rows){
      const u=d/picketPitch;
      const a=screen.point([x,y+concreteHeight+.075,z],u,0);
      const b=screen.point([x,y+fenceTop-.025,z],u,1);
      if(prev)screen.quad(prev[0],prev[1],a,b);
      prev=[a,b];
    }
    scene.add(concrete.mesh(wall),steel.mesh(rail),screen.mesh(fence));
  }
}
