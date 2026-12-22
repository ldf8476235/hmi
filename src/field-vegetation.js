import * as T from 'three';

export function groundShade() {
  const w=64,pixels=new Uint8Array(w*w*4);
  for(let i=0;i<pixels.length;i+=4){
    const k=i/4, x=(k%w+.5)/w-.5, y=(Math.floor(k/w)+.5)/w-.5;
    const radius=Math.hypot(x*.99,y);
    const a=Math.max(0,1-2*radius);
    pixels[i]=19;pixels[i+1]=26;pixels[i+2]=13;
    pixels[i+3]=Math.round(255*a*a*(.79+.21*Math.sin(x*38)*Math.cos(y*35)));
  }
  const map=new T.DataTexture(pixels,w,w);
  map.colorSpace=T.SRGBColorSpace;map.needsUpdate=true;
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearFilter;
  return {geometry:new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),material:new T.MeshBasicMaterial({
    map,transparent:true,opacity:.54,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1
  })};
}
