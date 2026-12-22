import * as T from 'three';

export const plantings = [
  { species: 'corn', height: 1.95, spacing: .70, color: 0xa3bd73 },
  { species: 'bean', height: .78, spacing: .52, color: 0x8ca960 },
  { species: 'corn', height: 1.72, spacing: .67, color: 0xb2c576 },
  { species: 'bean', height: .91, spacing: .55, color: 0x9ab565 }
];

function randomSource(seed) {
  return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}

// Four silhouettes per species. Midribs, leaf tips and seed heads retain their
// shape against the sky when viewed across the rows from road level.
function foliageAtlas(species) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const random = randomSource(species === 'corn' ? 4117 : 2399);
  function stroke(points, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    if (points.length === 6) ctx.quadraticCurveTo(...points.slice(2));
    else ctx.lineTo(...points.slice(2));
    ctx.stroke();
  }
  for (let variant=0; variant<4; variant++) {
    ctx.save();
    ctx.translate(variant*256,0);
    ctx.beginPath();
    ctx.rect(1,1,254,510);
    ctx.clip();
    if (species === 'corn') {
      const tip = 112 + random()*31;
      stroke([127,514,132,240,tip,60], '#69843f', 7);
      for (let i=0; i<10; i++) {
        const sign = (i+variant)%2 ? -1 : 1;
        const y=456-i*39, x=tip+(127-tip)*y/512;
        const reach= (64+Math.sin((i+1)/12*Math.PI)*44+random()*12)*sign;
        const crest=y-60-random()*47, endY=crest+16+random()*66;
        const grad=ctx.createLinearGradient(x,y,x+reach,endY);
        grad.addColorStop(0,'#365f30');
        grad.addColorStop(.48,i%3===0?'#739b48':'#5b863b');
        grad.addColorStop(1,'#9daf60');
        ctx.fillStyle=grad;
        ctx.beginPath();ctx.moveTo(x,y);
        ctx.bezierCurveTo(x+reach*.28,crest+12,x+reach*.72,crest-20,x+reach,endY);
        ctx.bezierCurveTo(x+reach*.61,crest-5,x+reach*.31,crest+51,x,y+8);
        ctx.fill();
        stroke([x,y+2,x+reach*.56,crest-32,x+reach,endY],'#9ba85e',1.6);
      }
      for(let t=0;t<8;t++){
        const delta=(t-3.5)*6;
        stroke([tip,94,tip+delta*.50,64,tip+delta,20+Math.abs(delta)+random()*12],'#b8a568',2.1);
      }
    } else {
      for(let branch=0;branch<8;branch++) {
        const endX=37+random()*180,endY=56+random()*190;
        stroke([128,514,128+(endX-128)*.7,321,endX,endY],'#58723a',4);
        for(let k=1;k<=5;k++){
          const t=k/5, x=128+(endX-128)*t, y=510+(endY-510)*t;
          const sign=(k+branch)%2 ? 1:-1;
          const length=25+random()*24, width=11+random()*10;
          ctx.save();ctx.translate(x,y);ctx.rotate(sign*(.50+random()*.70));
          const gradient=ctx.createLinearGradient(-width,0,width,-length);
          gradient.addColorStop(0,'#385f36');gradient.addColorStop(.53,'#578447');gradient.addColorStop(1,'#90a95d');
          ctx.fillStyle=gradient;ctx.beginPath();ctx.moveTo(0,0);
          ctx.bezierCurveTo(-width*1.2,-length*.25,-width,-length*.75,0,-length);
          ctx.bezierCurveTo(width,-length*.72,width*1.15,-length*.3,0,0);ctx.fill();
          stroke([0,-2,0,-length*.91],'#879e5c',1.4);ctx.restore();
        }
      }
    }
    ctx.restore();
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// A short row segment per instance keeps the draw count independent of plant count.
function rowSegment(species) {
  const vertices=[],uv=[],indices=[];
  const corn=species==='corn', count=corn?6:7, stride=corn?.32:.25;
  for(let i=0;i<count;i++) {
    const z=(i-(count-1)/2)*stride;
    const x=.05*Math.sin(i*5.2), h=.91+.08*Math.cos(i*1.8);
    const halfWidth=corn?.37:.29;
    const column=i%4;
    for (const angle of [i*.8+.25,i*.8+1.82]) {
      const dx=Math.cos(angle)*halfWidth,dz=Math.sin(angle)*halfWidth;
      const n=vertices.length/3;
      vertices.push(x-dx,0,z-dz,x+dx,0,z+dz,x+dx,h,z+dz,x-dx,h,z-dz);
      uv.push((column+.005)/4,0,(column+.995)/4,0,(column+.995)/4,1,(column+.005)/4,1);
      indices.push(n,n+1,n+2,n,n+2,n+3);
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  // Treat the crossed foliage cards as one light-catching canopy, avoiding visible lighting seams.
  const normals=new Float32Array(vertices.length);
  for(let i=1;i<normals.length;i+=3) normals[i]=1;
  geometry.setAttribute('normal',new T.BufferAttribute(normals,3));
  return {geometry,span:count*stride};
}

export function makeCropRows(scene, level) {
  const palette={};
  for(const species of ['corn','bean']) {
    const material=new T.MeshLambertMaterial({
      map:foliageAtlas(species),side:T.DoubleSide,alphaTest:.31
    });
    // Thin leaves transmit sun to the reverse side as well.
    material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\nnormal *= faceDirection;');
    };
    palette[species]={...rowSegment(species),material};
  }
  const dummy=new T.Object3D();
  return (from,to,side,inner,outer,across,planting)=>{
    const {geometry,span,material}=palette[planting.species];
    const dx=across?span:planting.spacing, dd=across?planting.spacing:span;
    // Build only the strip where individual plants resolve from the road.
    for(let start=from;start<to;start+=32) {
      const stop=Math.min(start+32,to);
      const mid=(start+stop)/2, anchor=inner(mid)+side*14;
      const instances=[];
      for(let d=Math.ceil((start+.01)/dd)*dd;d<stop;d+=dd) {
        if(d<from+dd*.5 || d>to-dd*.5)continue;
        const edge=inner(d),end=edge+side*Math.min(30,Math.abs(outer-edge));
        const low=Math.min(edge,end)+dx*.52,high=Math.max(edge,end)-dx*.52;
        for(let x=Math.ceil(low/dx)*dx;x<=high;x+=dx) {
          const drift=Math.sin(x*.38+d*.078)*.053;
          const vigor=1+.06*Math.sin(x*.87+d*.41)+.04*Math.cos(x*.35-d*.24);
          instances.push([x-anchor+drift,mid-d,vigor]);
        }
      }
      if(!instances.length)continue;
      const mesh=new T.InstancedMesh(geometry,material,instances.length);
      instances.forEach(([x,z,vigor],i)=>{
        dummy.position.set(x,0,z);
        dummy.scale.set(1,planting.height*vigor,1);
        dummy.rotation.y=across?Math.PI*.5:0;
        dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
      });
      const patch=new T.LOD();
      patch.position.set(anchor,level,-mid);
      patch.addLevel(mesh,0);patch.addLevel(new T.Group(),115,.1);
      scene.add(patch);
    }
  };
}
