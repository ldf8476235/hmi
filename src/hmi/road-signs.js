
import * as T from 'three';
import {center,elevation,heading} from '../roadway.js';
import {forward,lengthM,visualLaneOffset} from '../section.js';
import {route} from './samples.js';

export function pavementSigns(scene) {
  const board=new T.Group();
  const materials=new Map();
  const geometry=new T.PlaneGeometry(2.45,3.05);
  const signs=route.lanes.map(()=>{
    const mesh=new T.Mesh(geometry);
    mesh.rotation.x=-Math.PI/2;
    board.add(mesh);
    return mesh;
  });
  scene.add(board);
  function signMaterial(shape){
    if(materials.has(shape))return materials.get(shape);
    const canvas=document.createElement('canvas');canvas.width=canvas.height=192;
    const g=canvas.getContext('2d');
    g.beginPath();g.arc(96,96,74,0,Math.PI*2);
    g.fillStyle=shape==='closed'?'#d64250':'#18745a';g.fill();
    g.strokeStyle='#eef7fa';g.lineWidth=8;g.stroke();
    g.fillStyle='white';g.font='800 71px Arial';g.textAlign='center';g.textBaseline='middle';
    g.fillText(shape==='closed'?'−':'↑',96,shape==='closed'?101:98);
    const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
    const material=new T.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,opacity:.9,polygonOffset:true,polygonOffsetFactor:-2});
    materials.set(shape,material);
    return material;
  }
  return(frame,enabled)=>{
    const event=frame.event;
    const visible=enabled&&event?.fine&&frame.mapReady&&event.type!=='merge';
    for(const [i,sign] of signs.entries()){
      sign.visible=false;
      if(!visible) continue;
      const lane=frame.lanes[i];
      const shape=lane.closed?'closed':lane.status==='已开放'?'open':null;
      if(!shape)continue;
      const first=event.from+5;
      const next=Math.max(0,Math.ceil((frame.position+12-first)/45));
      const station=first+next*45;
      if(station>lengthM||station>Math.max(first,event.to+2))continue;
      sign.position.set(center(station)+visualLaneOffset(station,route.offsets[i]),elevation(station)+.108,-forward(station));
      sign.rotation.order='YXZ';
      sign.rotation.y=heading(station);
      sign.material=signMaterial(shape);
      sign.visible=true;
    }
  };
}


