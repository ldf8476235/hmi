import * as T from 'three';
import {exteriorFinish} from './surface-climate.js';

// Four hipped faces. Duplicate the vertices at the hips so each plane
// catches sunlight independently and the tile courses run down the pitch.
function hipRoof(){
  const a=[-.5,0,-.5],b=[.5,0,-.5],c=[.5,0,.5],d=[-.5,0,.5];
  const e=[0,1,-.36],f=[0,1,.36];
  const positions=[],uv=[];
  for(const [axis,points] of [[0,[a,e,b,c,f,d]],[2,[b,e,f,b,f,c,d,f,e,d,e,a]]]){
    for(const point of points){
      positions.push(...point);
      uv.push(point[axis]+.5,point[1]);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.computeVertexNormals();
  return geo;
}

function tileMaterial(climate){
  const tile=new T.MeshStandardMaterial({roughness:.82});
  tile.customProgramCacheKey=()=>'gu-an-hip-tile';
  tile.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 courses;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
        #include <begin_vertex>
        vec2 roofSize=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[2].xyz));
        bool endFace=abs(normal.z)>abs(normal.x);
        float ridgeLength=endFace?roofSize.x:roofSize.y;
        float run=endFace?.14*roofSize.y:.5*roofSize.x;
        courses=uv*vec2(ridgeLength/.265,length(vec2(run,length(instanceMatrix[1].xyz)))/.32);
      `);
    shader.fragmentShader='varying vec2 courses;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`
        #include <color_fragment>
        vec2 visibility=1.-smoothstep(vec2(.15),vec2(.56),fwidth(courses));
        vec2 phase=cos(6.2831853*courses);
        diffuseColor.rgb*=(1.+.093*phase.x*visibility.x+.043*phase.y*visibility.y);
      `);
  };
  exteriorFinish(tile,climate,'roof');
  return tile;
}

function hallSign(){
  const canvas=document.createElement('canvas');
  canvas.width=768;canvas.height=96;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#642f22';ctx.fillRect(0,0,768,96);
  ctx.strokeStyle='#d9b47c';ctx.lineWidth=3;
  ctx.strokeRect(6,6,756,84);
  ctx.fillStyle='#fff1c9';ctx.font='bold 64px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign='center';ctx.textBaseline='middle';
  [...'固安南服务区'].forEach((char,i)=>ctx.fillText(char,124+104*i,51));
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return new T.Mesh(new T.PlaneGeometry(9.6,1.2),new T.MeshBasicMaterial({map}));
}

function illuminatedGlass(light){
  const material=new T.MeshStandardMaterial({roughness:.28,metalness:.16});
  material.customProgramCacheKey=()=>'gu-an-window-light';
  material.onBeforeCompile=shader=>{
    shader.uniforms.solarCast=light;
    shader.fragmentShader='uniform vec4 solarCast;\n'+shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        // Darker painted panes get less interior light than the canopy strips.
        float occupied=smoothstep(.022,.145,diffuseColor.g);
        totalEmissiveRadiance+=solarCast.w*mix(vec3(.083,.045,.023),vec3(.98,.64,.34),occupied);
      `);
  };
  return material;
}

export function buildServiceBuildings({add,scope,sitePoint,scale,rot,ground,quality,textures,box,glow,pool,shelter}){
  const surfaces=new T.MeshStandardMaterial({roughness:.79});
  const glass=illuminatedGlass(textures.light);
  const clay=tileMaterial(textures.climate),hip=hipRoof();
  const metalRoof=new T.MeshStandardMaterial({roughness:.51,metalness:.16});
  exteriorFinish(metalRoof,textures.climate,'roof');
  const sign=hallSign();
  const trim=0xe6e1ce,stone=0xb0a899,red=0xc5332e;

  // Local x and z are in reference-image pixels. Local y is above the paving in metres.
  function at(u,v,angle){
    const c=Math.cos(angle),s=Math.sin(angle);
    const point=(x,z)=>[u+x*c-z*s,v+x*s+z*c];
    function piece(color,x,z,w,l,y,h,mat=surfaces,shape=box,turn=0){
      add(mat,...point(x,z),w,l,ground+y,h,angle+turn,color,shape);
    }
    function shadow(w,l,y,h){
      const [x,z]=sitePoint(u,v);
      shelter.push([x,ground+y,z,w*scale,h,l*scale,rot-angle]);
    }
    function spill(x,z,w,l){
      add(glow,...point(x,z),w,l,ground+.045,1,angle,undefined,pool);
    }
    return {point,piece,shadow,spill};
  }

  function hall(u,v,w,l,height,angle,front,main=false){
    const {point,piece,shadow,spill}=at(u,v,angle);
    const rise=main?3.45:2.05,edge=w/2;
    shadow(w,l,height/2,height);
    piece(0xdacdb3,0,0,w,l,height*.5-.04,height+.08);
    piece(0x91887a,0,0,w+.54,l+.54,.31,.62);
    piece(0x765541,0,0,w+1.6,l+1.6,height-.35,.29);
    piece(trim,0,0,w+4.2,l+4.2,height-.115,.23);
    piece(main?0xc07548:0xb26740,0,0,w+4.4,l+4.4,height,rise,clay,hip);
    piece(0x8f482d,0,0,.75,(l+4.4)*.72,height+rise,.19);
    // Recessed blue-grey glazing with narrow limestone piers and drip caps.
    const bays=main?14:6,step=(l-6)/bays;
    for(const side of [-1,1]){
      if(quality.lite&&side!==front)continue;
      for(let i=0;i<bays;i++){
        const z=(i-(bays-1)/2)*step;
        if(main&&side===front&&Math.abs(z)<16)continue;
        const pane=(i+side+3)%4===0?0x263f46:0x425b5f;
        piece(pane,side*(edge+.08),z,.25,step*.73,height*.52,height*.47,glass);
        if(!quality.lite){
          piece(0x8c877b,side*(edge+.25),z,.47,step*.79,height*.273,.14);
          piece(trim,side*(edge+.25),z,.25,.20,height*.52,height*.47);
        }
      }
    }
    if(!main)return;
    const facadeX=front*(edge+.2);
    piece(0x46666c,facadeX,0,.60,28,2.07,4.14,glass);
    for(const z of [-12,-6,0,6,12])piece(trim,facadeX+front*.42,z,.35,.31,2.05,4.1);
    // A central porch projects towards the mainline. Its cross-ridge runs out
    // from the main roof, above a colonnade and a dark red enamel fascia.
    const porch=front*(edge+4.3);
    piece(stone,porch,0,13,35,.085,.17);
    piece(0xd3c6a7,front*(edge+9),0,6,33,.035,.07);
    for(const z of [-14,-8,8,14]){
      piece(trim,front*(edge+8),z,1.42,1.42,2.21,4.42);
      piece(stone,front*(edge+8),z,1.82,1.82,.38,.76);
    }
    piece(0x77513b,porch,0,12,33,4.54,.42);
    piece(trim,porch,0,13,34,4.84,.18);
    piece(0xd0c0a1,front*(edge+3),0,14,24,5.57,1.57);
    piece(0xc6794c,front*(edge-1),0,26,26,6.36,2.48,clay,hip,Math.PI/2);
    piece(0xffefc8,porch,0,2,27,4.29,.1,glass);
    const [x,z]=sitePoint(...point(front*(edge+10.18),0));
    const label=sign.clone();
    label.position.set(x,ground+5.60,z);
    label.rotation.y=rot-angle+front*Math.PI/2;
    scope.add(label);
    spill(front*(edge+11),0,42,59);
  }

  // Roof outlines and axes taken independently from each side of the G18.
  hall(496,731,37,128,6.35,.055,1,true);
  hall(513,623,31,45,4.15,.53,1);
  hall(539,834,34,62,4.35,-1.50,1);
  hall(1138,977,38,131,6.35,-.25,-1,true);
  hall(1073,888,36,62,4.35,1.32,-1);
  hall(1154,1086,32,44,4.15,.32,-1);

  function fuelCanopy(u,v,w,l,angle){
    const {piece,shadow,spill}=at(u,v,angle);
    shadow(w,l,5.98,.88);
    piece(trim,0,0,w,l,5.95,.94);
    piece(red,0,0,w+.18,l+.18,5.98,.64);
    piece(0xd94339,0,0,w-3.3,l-3.3,6.47,.20,metalRoof);
    piece(0xece9df,0,0,w-3.8,l-3.8,5.40,.18);
    // Folded longitudinal seams on the red roof are visible from the aerial view.
    for(const x of [-.30,-.1,.1,.30])piece(0xb7362e,x*w,0,.34,l-4,6.59,.055,metalRoof);
    for(const row of [-1,0,1]){
      const x=w*row*.32;
      piece(stone,x,0,5.6,l*.77,.125,.25);
      piece(0xd8d2c7,x,0,5.15,l*.76,.26,.06);
      for(const side of [-1,1]){
        const z=side*l*.25;
        piece(trim,x,z,1.55,1.55,2.83,5.27);
        piece(0x8c9593,x,z,2.05,2.05,.75,1.04);
        piece(red,x,z,1.69,1.69,4.6,.52);
        const pumpZ=z-side*5.25;
        piece(0xd33830,x,pumpZ,2.1,2.8,.64,.74);
        piece(0xeeeae2,x,pumpZ,2.22,2.88,1.44,.95);
        piece(0x22323a,x,pumpZ,2.31,2.19,1.54,.36);
        piece(0xf6d698,x,pumpZ,2.49,3.18,1.98,.15,glass);
        if(!quality.lite){
          for(const flank of [-1,1]){
            piece(0x3c4243,x+flank*1.35,pumpZ,.27,.43,.97,1.02);
            piece(0xe9b044,x+flank*1.44,side*l*.357,.39,.39,.65,.79);
          }
        }
      }
    }
    for(const x of [-.41,-.16,.16,.41])piece(0xfff3d5,x*w,0,1.08,l*.82,5.27,.1,glass);
    spill(0,0,w*1.35,l*1.33);
  }
  fuelCanopy(675,1100,86,71,-.417);
  fuelCanopy(1001,635,73,86,.695);

  function shortShelter(u,v,w,l,angle){
    const {piece,shadow}=at(u,v,angle);
    shadow(w,l,3.72,.24);
    piece(0xe1e5df,0,0,w,l,3.72,.27,metalRoof);
    piece(0x66787c,0,0,w-.5,1.08,3.52,.26);
    for(const offset of [-.42,-.14,.14,.42])piece(0x818889,w*offset,0,.76,.76,1.77,3.54);
  }
  shortShelter(558,474,60,14,.043);
  shortShelter(1048,1218,65,15,-.233);

  // Small service and utility buildings sit behind the forecourts.
  for(const [u,v,w,l,angle] of [[379,490,30,28,.055],[573,1118,26,48,.055],
    [1139,627,49,31,-.24],[1298,1271,40,22,-.25]]){
    const {piece,shadow}=at(u,v,angle);
    shadow(w,l,1.82,3.64);
    piece(0xb9ad99,0,0,w,l,1.82,3.64);
    piece(0xb1aba1,0,0,w+1.6,l+1.6,3.76,.25,metalRoof);
    piece(0x5c625f,0,l*.5,5.4,.35,1.30,2.6);
    piece(0x89877f,w*.28,l*.25,4,4,4.19,.67);
  }
}
