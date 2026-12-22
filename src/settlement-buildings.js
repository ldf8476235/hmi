import * as T from 'three';

const baseY=-1.885;
const cellSize=240;

// Local X follows the ridge. Each shell includes walls, gables and roof in
// one indexed mesh. Surface codes distinguish brick, windows and roofing.
function shellGeometry(type){
  const xyz=[],uv=[],surface=[],indices=[];
  function face(kind,a,b,c,d){
    const index=xyz.length/3;
    xyz.push(...a,...b,...c);
    uv.push(0,0,1,0,d?0:.5,1);
    surface.push(kind,kind,kind);
    indices.push(index,index+1,index+2);
    if(d){
      xyz.push(...d);uv.push(1,1);surface.push(kind);
      indices.push(index+2,index+1,index+3);
    }
  }
  const a=[-.5,0,-.5],b=[.5,0,-.5],c=[.5,0,.5],d=[-.5,0,.5];
  const e=[-.5,1,-.5],f=[.5,1,-.5],g=[.5,1,.5],h=[-.5,1,.5];
  const front=type==='block'?3:type==='industrial'?2:1;
  face(front,d,c,h,g);
  face(front===3?3:0,b,a,f,e);
  face(0,c,b,g,f);face(0,a,d,e,h);
  if(type==='block'){
    face(4,h,g,e,f);
  }else{
    const ridge=type==='industrial'?1.155:1.39;
    const left=[-.5,ridge,0],right=[.5,ridge,0];
    face(0,g,f,right);face(0,e,h,left);
    face(4,h,g,left,right);face(4,f,e,right,left);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setAttribute('settlementFace',new T.Float32BufferAttribute(surface,1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function settlementMaterial(maps,windowLight){
  const material=new T.MeshLambertMaterial({map:maps.facades[0]});
  material.customProgramCacheKey=()=>'settlement-shell-1';
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{
      courtyardTile:{value:maps.tile},outdoorClimate:maps.climate,duskLight:windowLight
    });
    shader.vertexShader='attribute float settlementFace; varying vec4 houseInfo;\n'+
      shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec3 cellOrigin=instanceMatrix[3].xyz;
        float lotSeed=fract(dot(cellOrigin.xz,vec2(.317,.127)));
        houseInfo=vec4(settlementFace,length(instanceMatrix[0].xyz),
                       length(instanceMatrix[1].xyz),lotSeed);
      `);
    shader.fragmentShader=`
      varying vec4 houseInfo;
      uniform sampler2D courtyardTile;
      uniform vec4 outdoorClimate;
      uniform float duskLight;
    `+shader.fragmentShader.replace('#include <map_fragment>',`
        vec2 houseUV=vMapUv;
        float warmth=0.;
        float seed=houseInfo.w;
        float face=houseInfo.x;
        float detail=1.-smoothstep(230.,630.,vViewPosition.z);
        vec3 tint=mix(vec3(.95,.89,.81),vec3(.65,.61,.57),seed);
        vec3 finish=vec3(1.);
        if(face>3.5){
          // Each instance supplies its own roof color. Tile and folded steel
          // share the geometry, including the same coverage on rainy/snowy days.
          vec2 pitchUV=houseUV*vec2(houseInfo.y,.98*houseInfo.z);
          vec3 tile=texture2D(courtyardTile,pitchUV*vec2(.30,.38)).rgb;
          float rib=pitchUV.x*5.2;
          float rolled=step(vColor.r+.026,vColor.b);
          float banding=cos(6.28318*rib)*(1.-smoothstep(.12,.53,fwidth(rib)));
          vec3 clay=clamp(vec3(.60)+2.28*tile,.64,1.35);
          finish=vColor.rgb*mix(vec3(.95),mix(clay,vec3(.98+.14*banding),rolled),detail);
          finish*=1.-.27*outdoorClimate.x;
          finish=mix(finish,vec3(.74,.79,.84),(.73+.15*seed)*outdoorClimate.y);
        }else{
          vec2 brickUV=vec2(houseUV.x,.736+.247*abs(fract(houseUV.y*1.52)*2.-1.));
          vec3 wallSample=texture2D(map,face>.5&&face<1.5?houseUV:brickUV).rgb;
          finish=tint*mix(vec3(.42),wallSample*1.81,.45+.55*detail);
          if(face>.5&&face<1.5){
            // The four openings in the existing brick facade have blue glass.
            float pane=smoothstep(.012,.037,wallSample.b-wallSample.r);
            float bay=floor(houseUV.x*5.);
            warmth=pane*smoothstep(.58,.82,fract(seed*15.23+bay*.387));
          }else if(face>1.5){
            bool apartment=face>2.5;
            float floors=apartment?clamp(floor(houseInfo.z/3.15+.5),2.,4.):1.;
            vec2 grid=houseUV*vec2(max(2.,floor(houseInfo.y/(apartment?3.35:5.8))),floors);
            vec2 bay=fract(grid);
            vec2 border=min(bay,1.-bay);
            float occupied=fract(dot(floor(grid),vec2(.317,.421))+seed*6.1);
            float windows=step(.195,border.x)*step(.31,bay.y)*step(bay.y,.79);
            if(apartment){
              finish=mix(vec3(.51,.472,.414),vec3(.28,.246,.222),step(.90,bay.y));
              windows*=.50+.50*step(.035,abs(bay.x-.5));
            }else{
              finish=mix(vec3(.335,.33,.31),vec3(.54,.54,.51),step(.30,bay.y));
              float door=step(.135,border.x)*step(bay.y,.65)*step(.62,occupied);
              finish=mix(finish,vec3(.081,.12,.15),door);
              windows=step(.09,border.x)*step(.72,bay.y)*step(bay.y,.87);
            }
            finish=mix(finish,vec3(.067,.108,.134),windows);
            warmth=windows*smoothstep(.64,.89,occupied);
          }
          finish*=(.68+.32*smoothstep(.025,.27,houseUV.y))*(1.-.27*smoothstep(.83,1.,houseUV.y));
          finish*=1.-.13*outdoorClimate.x;
        }
        diffuseColor.rgb*=finish;
      `).replace('#include <color_fragment>','').replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        totalEmissiveRadiance+=vec3(.95,.49,.162)*warmth*duskLight;
      `);
  };
  return material;
}

// Keep each yard in its own coordinate system; only its centre and heading
// come from the district plan. All geometry extents remain inside the parcel.
function fillParcel(parcel,cell){
  const {x,z,angle,kind,tile,wing,style=0}=parcel;
  const width=parcel.width-.20,depth=parcel.depth-.20,h=parcel.height;
  if(width<=1||depth<=1||h<=0)return;
  const c=Math.cos(angle),s=Math.sin(angle);
  const halfW=width/2,halfD=depth/2;
  let rng=(Math.imul(parcel.seed|0,1469598103)+Math.floor(parcel.seed*10007))>>>0;
  const random=()=>((rng=(Math.imul(rng,1664525)+1013904223)>>>0)/4294967296);
  const pick=colors=>colors[Math.floor(random()*colors.length)];
  const aged=color=>new T.Color(color).multiplyScalar(.86+random()*.23);
  function part(list,dx,dz,w,d,bottom,height,color,turn=0){
    const across=Math.min(w,width-2*Math.abs(dx)),along=Math.min(d,depth-2*Math.abs(dz));
    if(across<.025||along<.025)return;
    list.push([x-cell.x+dx*c+dz*s,baseY+bottom,z-cell.z-dx*s+dz*c,
      turn?along:across,height,turn?across:along,angle+turn*Math.PI/2,color]);
  }
  const solid=(list,dx,dz,w,d,y,height,color)=>part(list,dx,dz,w,d,y-height/2,height,color);

  if(kind!=='yard'){
    const apartment=kind==='block';
    const front=halfD-.22;
    part(apartment?cell.blocks:cell.sheds,0,0,width-.37,depth-.46,0,h,aged(tile));
    solid(cell.trim,0,front,width-.25,.22,h-.18,.26,0xe0d8c6);
    if(apartment){
      const stairs=Math.max(1,Math.round(width/17));
      for(let i=0;i<stairs;i++){
        const dx=(i+.5)*width/stairs-halfW;
        solid(cell.trim,dx,front,1.83,.29,1.13,2.26,0x485861);
        solid(cell.trim,dx,front,2.65,.41,2.4,.17,0xcebeaa);
      }
      solid(cell.trim,0,-depth*.24,Math.min(5,width*.22),Math.min(3,depth*.28),h+.51,1.02,0xb8b0a0);
    }else if(kind==='workshop'){
      solid(cell.trim,0,-depth*.05,width*.61,.6,h*1.155,.25,0x82888a);
      for(const offset of [-.34,.34]){
        solid(cell.trim,width*offset,0,1.24,1.57,h*1.155+.22,.73,0xb4b3aa);
      }
    }
    return;
  }

  const gateSide=parcel.seed%3===0?-1:1;
  const mainW=width*(.855+.135*random());
  const mainD=Math.min(5.14+2.06*random(),depth*(.39+.11*random()));
  const mainX=(width-mainW)*(.46-.92*random());
  const mainZ=-halfD+mainD/2+.085;
  const yardStart=mainZ+mainD/2;
  const yardDepth=halfD-yardStart;
  const roofTint=aged(tile);
  part(cell.houses,mainX,mainZ,mainW,mainD,0,h,roofTint);
  const hasWing=width>6.5&&yardDepth>3.8;
  if(hasWing){
    const wingW=Math.min(3.95,width*(.228+.087*random()));
    const wingD=Math.min(10.2,yardDepth*(.50+.34*random()));
    const wingZ=yardStart+.19+wingD/2+(yardDepth-wingD-.55)*random()*.50;
    part(cell.wings,-gateSide*(halfW-wingW/2-.18),wingZ,wingW,wingD,0,2.41+.59*random(),aged(wing),gateSide);
    if(width>10&&yardDepth>6.1&&(style===3||random()<.37)){
      const span=Math.min(width*.23,3.75),run=Math.min(5.7,yardDepth*.47);
      part(cell.wings,gateSide*(halfW-span/2-.23),yardStart+.26+run/2,
        span,run,0,2.15+.37*random(),aged(wing),-gateSide);
    }
  }
  const wallH=1.56+.45*random(),gateW=Math.min(2.70+random()*.74,width*.37);
  const gateX=gateSide*(halfW-gateW/2-.51-random()*.103*width);
  const doorZ=halfD-.195;
  const brick=pick([0xa69a89,0xaa9b86,0x968e83,0xb9b19c,0x978b82]);
  for(const end of [-1,1]){
    solid(cell.walls,end*(halfW-.091),0,.182,depth,wallH*.5,wallH,brick);
  }
  for(const [a,b] of [[-halfW+.18,gateX-gateW/2],[gateX+gateW/2,halfW-.18]]){
    solid(cell.walls,(a+b)/2,doorZ,b-a,.24,wallH/2,wallH,brick);
  }
  const gateH=wallH+.33+random()*.27;
  solid(cell.walls,gateX,doorZ-.015,gateW,.19,gateH/2,gateH,pick([0x933e2d,0x69423c,0x42565d,0x354343]));
  solid(cell.trim,gateX,halfD-.47,gateW+.7,.94,gateH+.11,.22,roofTint);
  for(const dir of [-1,1]){
    solid(cell.trim,gateX+dir*gateW/2,halfD-.355,.31,.62,gateH/2,gateH+.04,0xbcb09b);
  }
  solid(cell.trim,mainX,yardStart+.003,mainW,.35,h-.065,.185,0x725849);
  solid(cell.trim,mainX,yardStart+.31,Math.min(mainW*.27,2.5),.67,.083,.166,0xb4ad9b);
  if(random()>.65){
    solid(cell.trim,mainX-mainW*.30,mainZ-mainD*.15,.43,.49,h*1.32,.96,0x967665);
  }
}

export function buildSettlementBuildings({scene,parcels,maps,windowLight,software,batches}){
  if(!parcels.length)return;
  const cells=new Map();
  for(const p of parcels){
    const ix=Math.floor(p.x/cellSize),iz=Math.floor(p.z/cellSize);
    const key=ix+','+iz;
    if(!cells.has(key))cells.set(key,{
      x:(ix+.5)*cellSize,z:(iz+.5)*cellSize,
      houses:[],sheds:[],blocks:[],wings:[],walls:[],trim:[]
    });
    fillParcel(p,cells.get(key));
  }
  const house=shellGeometry('house'),warehouse=shellGeometry('industrial'),block=shellGeometry('block');
  const shell=settlementMaterial(maps,windowLight);
  const box=new T.BoxGeometry(),brick=new T.MeshLambertMaterial();
  const draw=(group,geometry,material,items)=>{
    if(items.length)batches(group,geometry,material,items);
  };
  // Main silhouettes stay in a single persistent batch. The two LODs contain
  // disjoint parts: trim only at short range, outbuildings and walls at midrange.
  // No repeated main buildings or duplicate instance buffers at level changes.
  for(const cell of cells.values()){
    const root=new T.Group();
    root.position.set(cell.x,0,cell.z);
    root.name='settlement-block';
    draw(root,house,shell,cell.houses);
    draw(root,warehouse,shell,cell.sheds);
    draw(root,block,shell,cell.blocks);
    function until(range,add){
      const visible=new T.Group();
      add(visible);
      if(!visible.children.length)return;
      const level=new T.LOD();
      level.addLevel(visible,0);
      level.addLevel(new T.Group(),range,.08);
      root.add(level);
    }
    until(software?490:875,group=>{
      draw(group,warehouse,shell,cell.wings);
      draw(group,box,brick,cell.walls);
    });
    if(!software)until(423,group=>draw(group,box,brick,cell.trim));
    scene.add(root);
  }
}
