import * as T from 'three';
import {yards,spines,gardens,walkways,sitePoint} from './service-plan.js';

const left=278,top=350,width=1104,height=1096;
// The satellite is used for coordinates only. Rasterise permanent pavement
// transitions into a shared material to avoid coplanar meshes at altitude.
function sitePaving(trees,lite){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=lite?1024:2048;
  const g=canvas.getContext('2d');
  g.scale(canvas.width/width,canvas.height/height);
  g.translate(-left,-top);
  g.lineJoin=g.lineCap='round';
  const lawn='#758449', verge='#677645', asphalt='#535d62',concrete='#b8b8aa',curb='#bdbba9';
  function trace(points){
    g.beginPath();
    points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));
  }
  function line(points,color,size,dash=[]){
    trace(points);
    g.setLineDash(dash);
    g.strokeStyle=color;
    g.lineWidth=size;
    g.stroke();
    g.setLineDash([]);
  }
  function patch(points,color,border=0){
    trace(points);g.closePath();
    g.fillStyle=color;g.fill();
    if(border){g.lineWidth=border;g.strokeStyle=curb;g.stroke();}
  }
  g.fillStyle=verge;
  g.fillRect(left,top,width,height);
  // The paved court is inset from the tree-lined property edge on both sides.
  patch([[335,468],[570,468],[667,476],[725,467],[767,415],[752,856],[755,992],
    [772,1126],[785,1262],[674,1196],[619,1150],[585,1088],[541,1040],[383,1024],
    [311,1009],[316,785],[325,603]],asphalt);
  patch([[920,474],[977,532],[1088,624],[1155,676],[1193,647],[1268,949],
    [1348,1260],[1165,1316],[1051,1335],[962,1394],[955,1214],[943,959],[944,807],
    [927,685]],asphalt);

  // Concrete outer loops, the two forecourts and their access roads.
  patch([[350,470],[590,478],[594,517],[469,520],[452,575],[438,955],[501,996],
    [603,1007],[717,1011],[682,1048],[636,1072],[597,1105],[546,1034],[451,1022],
    [314,1013],[327,658]],concrete);
  patch([[955,603],[992,566],[1084,630],[1134,661],[1197,647],[1230,791],
    [1323,1170],[1342,1267],[1254,1299],[1140,1313],[1078,1314],[1058,1280],
    [1218,1226],[1249,1193],[1151,803],[1118,713],[1053,685],[1009,722],
    [953,677]],concrete);
  patch([[607,1090],[704,1035],[742,1118],[644,1166]],'#a7a69b');
  patch([[939,653],[1000,563],[1076,624],[1008,709]],'#b0afa0');
  patch([[599,1033],[690,1041],[618,1077]],'#9b8169',1.7);
  patch([[1059,641],[1127,683],[1112,704],[1040,661]],'#a1846c',1.8);
  // Service courts and fan-shaped paths outside the two entrances.
  patch([[467,649],[560,668],[608,679],[595,837],[499,818],[456,791]],'#979b93');
  patch([[1021,904],[1113,881],[1173,1037],[1062,1071]],'#919a94');
  for(let k=0;k<8;k++){
    const y=671+k*16.2;
    line([[520,y],[598-(y-671)*.05,y+4]],'#6b7775',8.5);
    line([[1051+k*4.2,936+k*14],[1115+k*4.2,920+k*14]],'#677675',7.5);
  }
  // Preserve the joins to both mapped spines. The right-side bypass curves
  // around the tapered car park before returning to the mapped exit.
  const paths=[spines[0],[...spines[1].slice(0,4),[945,819],[946,927],[952,1095],[957,1245],...spines[1].slice(5)]];
  for(const path of paths){
    line(path,'#a5a496',20);
    line(path,'#4a5353',18);
    line(path,'#cec8ab',.48,[5.2,10.4]);
  }
  for(const path of [
    [[754,446],[721,483],[674,492],[587,491]],
    [[749,535],[731,571],[719,584],[609,573],[597,493]],
    [[588,572],[577,831],[573,1003]],
    [[438,593],[430,765],[424,973],[451,998]],
    [[709,1005],[742,1018],[752,1040]],
    [[929,535],[973,566],[1027,605]],
    [[1171,681],[1182,724],[1210,800]],
    [[1043,693],[1006,734],[990,813],[1017,888],[1051,1022],[1105,1228]],
    [[967,1339],[1026,1308],[1076,1292]]
  ])line(path,'#83877f',11);
  for(const garden of gardens)patch(garden,lawn,1.7);
  for(const path of walkways){
    line(path,'#727c58',5.3);
    line(path,'#c2bda5',3.5);
  }
  // The perimeter service bays are longer and wider than car stalls.
  function bays(x,y,angle,n,w,l){
    g.save();g.translate(x,y);g.rotate(angle);
    for(let i=0;i<n;i++){
      g.fillStyle=i%2?'#a7aca0':'#9a9e94';
      g.fillRect(i*w,0,w-1.2,l);
      line([[i*w,0],[i*w,l]],'#e3e0cc',.55);
    }
    line([[0,l],[n*w,l]],'#e1dfce',.72);
    g.restore();
  }
  bays(352,548,.044,6,12.6,58);
  bays(1154,729,-.25,4,12,58);
  bays(338,959,.047,6,12,32);
  bays(1265,1197,-.235,4,12.1,45);
  for(const [x,y,angle] of [[595,735,.045],[591,835,.045],[1041,971,-.25],[1081,1121,-.25]]){
    g.save();g.translate(x,y);g.rotate(angle);
    for(let i=-3;i<=3;i++)line([[i*1.9,-5],[i*1.9,5]],'#deded1',.83);
    g.restore();
  }
  // Soft, baked contact at the base of each planted island or perimeter tree.
  for(const [x,y,h] of trees){
    const r=h*1.09;
    const shade=g.createRadialGradient(x,y,0,x,y,r);
    shade.addColorStop(0,'#151e13a8');
    shade.addColorStop(.5,'#22311857');
    shade.addColorStop(1,'#19261800');
    g.fillStyle=shade;g.fillRect(x-r,y-r,r*2,r*2);
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=4;
  return map;
}

export function serviceSurface({scope,ground,textures,quality},trees){
  const mat=new T.MeshStandardMaterial({map:sitePaving(trees,quality.lite),roughness:.92});
  mat.customProgramCacheKey=()=>'service-landscape-1';
  mat.onBeforeCompile=shader=>{
    shader.uniforms.stationClimate=textures.climate;
    shader.uniforms.stationGravel={value:textures.gravel};
    shader.uniforms.stationGrass={value:textures.grass};
    shader.fragmentShader='uniform vec4 stationClimate; uniform sampler2D stationGravel,stationGrass;\n'+
      shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        vec3 base=diffuseColor.rgb;
        float grass=smoothstep(.012,.047,base.g-base.r)*smoothstep(.018,.065,base.g-base.b);
        vec2 st=vMapUv*vec2(145.,141.);
        float grit=texture2D(stationGravel,st).r;
        float blade=texture2D(stationGrass,st*.48).g;
        vec3 verge=mix(vec3(.212,.158,.078),base,stationClimate.z*.77+.23);
        vec3 paving=base*clamp(.78+grit*1.15,.73,1.28);
        diffuseColor.rgb=mix(paving,verge*(.73+blade*1.9),grass);
        diffuseColor.rgb*=1.-stationClimate.x*(.23-.10*grass);
        float cover=.30+.38*grass+.21*clamp(blade*2.,0.,1.);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.61,.66,.73),stationClimate.y*cover);
      `).replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor=mix(.92,.43+.35*grass,stationClimate.x);
      `);
  };
  for(const polygon of yards){
    const shape=new T.Shape(polygon.map(([u,v])=>new T.Vector2(u,-v)));
    const geo=new T.ShapeGeometry(shape);
    const {position,uv}=geo.attributes;
    for(let i=0;i<position.count;i++){
      const u=position.getX(i),v=-position.getY(i);
      const [x,z]=sitePoint(u,v);
      position.setXYZ(i,x,ground,z);
      uv.setXY(i,(u-left)/width,1-(v-top)/height);
    }
    geo.computeVertexNormals();
    const mesh=new T.Mesh(geo,mat);
    mesh.name='service-yard';
    scope.add(mesh);
  }
}
