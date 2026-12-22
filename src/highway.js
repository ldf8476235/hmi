import {createAtmosphere} from './atmosphere.js';
import {tyreSpray} from './tyre-spray.js';
import {assetUrl} from "./assets.js";
import {seasons,seasonMode} from './seasons.js';
import {createWeather} from './weather.js';
import {loadSkybox,skyMaterial} from './sky-dome.js';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import { loadRoadsideTree } from './roadside-trees.js';
import {sitePoint} from './service-plan.js';
import {imagePoint as villageImagePoint} from './village-9600-plan.js';
import {settlementFocus} from './settlement-plan.js';
import { loadGroundTextures } from './farmland.js';
import { buildRoad, center, elevation, heading } from './roadway.js';
import { vehicleLayer } from './hmi/objects.js';
import {liveCameraProfile} from './hmi/live-camera.js';
import {pavementSigns} from './hmi/road-signs.js';
import { forward, lengthM, northAngle, visualLaneOffset, installSurveyProfile } from './section.js';
import {loadRenderedRoad} from './rendered-road.js';
import {refreshMainlineEdges} from './mainline-envelope.js';
import {refreshRampOpenings} from './junctions.js';
import { rampOffset, laneOffset } from './hmi/samples.js';
import { createTraffic } from './traffic.js';
import { loadVehicleFleet } from './vehicle-fleet.js';
import {solarPreset,minuteValue} from './solar.js';
import {initialRenderQuality, initialFpsLimit, createFrameGate, createFrameMeter, qualityLevel, renderScale} from './render-quality.js';

const drivingFar = 3400;
const aerialFar = 5100;

export async function createHighway(canvas, hmi=null, onProgress=null, onClock=null){
  installSurveyProfile(loadRenderedRoad());
  refreshRampOpenings(elevation);
  refreshMainlineEdges();
  canvas.dataset.roadGeometry='refined';
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
  const gl=renderer.getContext();
  const rendererInfo=gl.getExtension('WEBGL_debug_renderer_info');
  const gpuName=rendererInfo?String(gl.getParameter(rendererInfo.UNMASKED_RENDERER_WEBGL)):'';
  const software=/(SwiftShader|llvmpipe|software rasterizer|Microsoft Basic)/i.test(gpuName);
  const integrated=/Intel.*(?:Iris|UHD|HD Graphics)/i.test(gpuName);
  const resolutionLevels=[1,.86,.73,.61,.51];
  const autoStart=software?3:hmi&&integrated?2:0;
  let quality=initialRenderQuality(),qualityEpoch=0;
  if(quality==='ultra')quality='high'; // The quality picker requests 3D assets after start.
  let level=qualityLevel(quality,autoStart);
  let slowTime=0,fastTime=0,nextAdapt=0;
  let fpsLimit=initialFpsLimit();
  const frameGate=createFrameGate(fpsLimit);
  canvas.dataset.fpsLimit=String(fpsLimit);
  const fpsEl=document.querySelector('#renderFps');
  const meter=createFrameMeter(text=>{
    if(fpsEl&&fpsEl.textContent!==text)fpsEl.textContent=text;
  });
  canvas.dataset.renderQuality=quality;
  const roadsideRange=[1390,1170,930,720,560];
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.16;
  renderer.shadowMap.enabled=false;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(55,1,.2,drivingFar);
  const loader=new T.TextureLoader();
  const [sky,asphalt,treeAsset,maps,fleet]=await Promise.all([
    loadSkybox(),
    loader.loadAsync(assetUrl('highway/asphalt.jpg')),
    loadRoadsideTree(loader),
    loadGroundTextures(loader),
    loadVehicleFleet(hmi ? ['hero','sedan','suv','van','tow'] : ['sedan','suv'])
  ]);
  scene.environment=sky;
  const staticWorld=new T.Group(),dynamicWorld=new T.Group();
  scene.add(staticWorld,dynamicWorld);
  maps.light={value:new T.Vector4()};
  maps.climate={value:new T.Vector4(0,0,1,0)};
  const roadMaterials=buildRoad(staticWorld,asphalt,treeAsset,maps,software);
  const scenery=staticWorld.children.filter(object=>object.userData.roadsideDetail);
  const staticLods=[],textureFilters=new Map();
  // Record the original values. Leaving ultra restores them exactly.
  staticWorld.traverse(object=>{
    if(object.isLOD)for(const level of object.levels)if(level.distance>0)staticLods.push([level,level.distance]);
    if(!object.material)return;
    for(const mat of Array.isArray(object.material)?object.material:[object.material]){
      for(const texture of [mat.map,mat.normalMap,mat.roughnessMap])
        if(texture?.isTexture&&texture.anisotropy>1)textureFilters.set(texture,texture.anisotropy);
      for(const uniform of Object.values(mat.uniforms??{})){
        const texture=uniform.value;
        if(texture?.isTexture&&texture.anisotropy>1)textureFilters.set(texture,texture.anisotropy);
      }
    }
  });
  const vergeDetail=staticWorld.children.filter(object=>object.userData.vergeDetail);
  staticWorld.updateMatrixWorld(true);
  staticWorld.traverse(object=>{
    object.matrixAutoUpdate=false;
    object.matrixWorldAutoUpdate=false;
  });
  // The scene stays at the origin. Only the dynamic branch needs a matrix
  // update before rendering; static objects still take part in culling and LOD.
  scene.matrixWorldAutoUpdate=false;
  let sceneryPosition=NaN,sceneryLevel=-1,ultraActive=false;
  const placeTraffic=hmi ? null : createTraffic(dynamicWorld,fleet);
  const drawFrame=hmi ? vehicleLayer(dynamicWorld,fleet) : null;
  const drawSigns=hmi ? pavementSigns(dynamicWorld) : null;
  const {uniforms,material} = skyMaterial(sky);
  const weather=createWeather(scene,roadMaterials,uniforms);
  const spray=tyreSpray(dynamicWorld,maps.climate);
  const dome = new T.Mesh(new T.SphereGeometry(1,48,32),material);
  dome.scale.setScalar(drivingFar*.95);dome.renderOrder=-10;dynamicWorld.add(dome);
  const lightScene=createAtmosphere(scene,dynamicWorld,uniforms,roadMaterials,maps.light,northAngle);
  canvas.dataset.shadows='off';
  const beams=[-.68,.68].map(offset=>{
    const light=new T.SpotLight(0xfff0d9,0,112,.37,.83,1.54);
    dynamicWorld.add(light,light.target);return {light,offset};
  });
  let seasonName='summer',previousSeason='summer',seasonProgress=1;
  function paintSeason(blend){
    treeAsset.setSeason(seasonName,previousSeason,blend);
    maps.climate.value.z=T.MathUtils.lerp(seasons[previousSeason].growth,seasons[seasonName].growth,blend);
    roadMaterials.setSeason(seasons[seasonName],seasons[previousSeason],blend);
  }
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lookAngle=0,lookTarget=0,aerial=false,seeSun=false;
  let pitch=12,targetPitch=12;
  let minutes=720,cycle=false,reported=-1,elapsed=0,playing=false,last=performance.now(),dirty=true;
  let orbit=null,orbitActive=false;
  const orbitAnchor=new T.Vector3(),orbitDelta=new T.Vector3(),focusOffset=new T.Vector3();
  function anchorAt(distance){
    return orbitAnchor.set(center(distance)+9.17,elevation(distance)+1,-forward(distance)).add(focusOffset);
  }
  function setOrbit(active,focus=null){
    if(active&&!orbitActive){
      const d=Math.min(lengthM,elapsed*25);
      if(!orbit){
        orbit=new OrbitControls(camera,canvas);
        orbit.enablePan=false;orbit.enableDamping=false;
        orbit.minDistance=22;orbit.maxDistance=435;
        orbit.minPolarAngle=.085;orbit.maxPolarAngle=1.17;
        orbit.rotateSpeed=.77;orbit.zoomSpeed=.84;
        orbit.addEventListener('change',()=>{if(orbitActive)dirty=true;});
      }
      orbit.enabled=true;
      lookAngle=lookTarget=0;
      canvas.style.touchAction='none';
      focusOffset.set(0,0,0);
      const district=settlementFocus(focus);
      if(focus==='village'||district){
        const [x,z]=district?[district.x,district.z]:villageImagePoint(809,666);
        const roadAnchor=anchorAt(d);
        focusOffset.set(x,-1.85,z).sub(roadAnchor);
      }
      orbit.target.copy(anchorAt(d));
      if(focus){
        // Align screen down with the supplied image and fit its footprint.
        const village=focus==='village';
        const [cx,cz]=village?villageImagePoint(809,666):sitePoint(835,895);
        const [sx,sz]=village?villageImagePoint(809,766):sitePoint(835,995);
        const diameter=district?Math.max(district.depth,district.width/camera.aspect):
          village?Math.max(602,745/camera.aspect):Math.max(510,545/camera.aspect);
        const range=(district ? .60 : .63)*diameter/Math.tan(T.MathUtils.degToRad(camera.fov/2));
        const down=district?new T.Vector3(Math.sin(northAngle),0,Math.cos(northAngle)):
          new T.Vector3(sx-cx,0,sz-cz).normalize();
        orbit.maxDistance=Math.max(800,range*1.35);
        camera.position.copy(orbit.target).addScaledVector(down,range*(district ? .36 : .15));
        camera.position.y+=range;
      }else{
        orbit.maxDistance=435;
        camera.position.set(center(d-88)-42,elevation(d)+105,-forward(d-88));
      }
      orbit.update();
    }else if(!active&&orbitActive){
      orbit.enabled=false;
      canvas.style.touchAction='auto';
    }
    orbitActive=active;
  }
  const lastTreeView=new T.Vector3(Infinity,Infinity,Infinity);
  function updateClipRange(){
    camera.far = ultraActive ? (aerial||orbitActive ? 9500 : 7100) : (aerial||orbitActive ? aerialFar : drivingFar);
    camera.near = orbitActive ? 2 : .2;
    dome.scale.setScalar(camera.far*.95);
    camera.updateProjectionMatrix();
  }
  function applyUltra(enabled){
    if(enabled===ultraActive)return;
    ultraActive=enabled;
    treeAsset.setUltra(enabled);fleet.setUltra(enabled);roadMaterials.fieldUltra(enabled,renderer.capabilities.maxTextureSize);
    lastTreeView.set(Infinity,Infinity,Infinity);
    for(const [level,base] of staticLods)level.distance=enabled?base*2.2:base;
    const best=Math.min(16,renderer.capabilities.getMaxAnisotropy());
    for(const [texture,base] of textureFilters){
      const next=enabled?Math.max(base,best):base;
      if(next!==texture.anisotropy){texture.anisotropy=next;texture.needsUpdate=true;}
    }
    // Roaming on hardware bypasses the coarse gate, so clear any ultra gate.
    if(!enabled&&!hmi&&!software)for(const object of [...scenery,...vergeDetail])object.visible=true;
    canvas.dataset.trees=enabled?'geometry':'cards';
    sceneryPosition=NaN;
    updateClipRange();
  }
  canvas.dataset.trees='cards';
  let requestedQuality=quality;
  function settleQuality(value){
    quality=value;level=qualityLevel(value,autoStart);sceneryPosition=NaN;
    canvas.dataset.renderQuality=value;
    applyUltra(value==='ultra');
    slowTime=fastTime=0;nextAdapt=performance.now()+1400;
    meter.reset();resize();
  }
  async function pickQuality(value){
    const turn=++qualityEpoch;
    requestedQuality=value;
    if(value==='ultra'){
      canvas.dataset.trees='loading';
      try{await treeAsset.prepareUltra();}
      catch(error){
        if(turn!==qualityEpoch)return quality;
        console.warn('3D tree asset unavailable:',error);
        requestedQuality='high';settleQuality('high');canvas.dataset.trees='cards';
        return quality;
      }
      if(turn!==qualityEpoch)return requestedQuality;
    }
    settleQuality(value);
    canvas.dataset.trees=value==='ultra'?'geometry':'cards';
    return quality;
  }
  function resize(){
    const width=canvas.clientWidth,height=canvas.clientHeight;
    if(!width||!height)return;
    const pixelRatio=renderScale(quality,devicePixelRatio,width*height,!!hmi)*resolutionLevels[level];
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width,height,false);camera.aspect=width/height;
    camera.fov=camera.aspect<1?64:50;
    camera.updateProjectionMatrix();dirty=true;
  }
  new ResizeObserver(resize).observe(canvas);resize();
  document.addEventListener('visibilitychange',()=>{last=performance.now();slowTime=0;fastTime=0;frameGate.reset();meter.reset();});
  canvas.addEventListener('webglcontextlost',()=>meter.reset());
  const liveProfile=liveCameraProfile();
  let lastRender=0, liveCameraYaw=null, cameraMoving=false,wasCrossing=false;
  const beamOrigin=new T.Vector3(),beamAxis=new T.Vector2();
  renderer.setAnimationLoop(now=>{
    if(document.hidden)return;
    if(!dirty && !cameraMoving && seasonProgress===1 && !playing && !cycle && !hmi?.moving() && lookAngle===lookTarget && pitch===targetPitch &&
       (!weather.active || reduce || now-lastRender<32)){
      // Static scenes still sleep. Don't accumulate simulation time while idle.
      if(!weather.active||reduce){last=now;frameGate.reset();}
      meter.skip(now);
      return;
    }
    if(!frameGate.allow(now))return;
    const wallDt=Math.max(0,(now-last)/1000);last=now;
    const dt=Math.min(.12,wallDt);
    const moving=playing||hmi?.moving();
    const qualityBudget=60/Math.min(60,fpsLimit);
    if(quality==='auto'&&moving&&wallDt>0&&now>=nextAdapt){
      if(wallDt>.030*qualityBudget){slowTime+=Math.min(.26,wallDt);fastTime=0;}
      else if(wallDt<.020*qualityBudget){fastTime+=wallDt;slowTime=Math.max(0,slowTime-wallDt);}
      else{slowTime=Math.max(0,slowTime-wallDt);fastTime=0;}
      const adaptive=slowTime>.52&&level<resolutionLevels.length-1?level+1:fastTime>4.0&&level>(software?3:0)?level-1:level;
      if(adaptive!==level){level=adaptive;slowTime=0;fastTime=0;nextAdapt=now+1400;resize();}
    }
    const weatherDt=reduce?0:Math.min(.1,(now-lastRender)/1000);
    maps.climate.value.w+=weatherDt;
    lastRender=now;
    dirty=false;
    if(playing)elapsed=Math.min(lengthM/25,elapsed+dt);
    const frame=hmi?.frame(dt,wallDt);
    const distance=frame?.position ?? Math.min(lengthM,elapsed*25);
    if(!hmi){
      if(distance>=lengthM)playing=false;
      onProgress?.(distance, distance>=lengthM);
    }
    if(cycle)minutes=(minutes+Math.min(.3,wallDt)*15)%1440;
    const changingSeason=seasonProgress<1;
    if(changingSeason)seasonProgress=Math.min(1,seasonProgress+dt/.82);
    const blend=T.MathUtils.smoothstep(seasonProgress,0,1);
    if(changingSeason)paintSeason(blend);
    const sunDir=uniforms.sunDirection.value;
    const state=lightScene(minutes,seasonName,previousSeason,blend,weatherDt);
    const evening=state.twilight,night=state.night;
    if(minuteValue(minutes)!==reported||(changingSeason&&seasonProgress===1)){
      reported=minuteValue(minutes);onClock?.(reported,state);
    }
    const offsetAt=d=>Number.isFinite(frame?.lateral)?frame.offset:frame?laneOffset(frame.lane,d):visualLaneOffset(d,7.28);
    const x=frame?.reportedPoint?.x??(center(distance)+offsetAt(distance));
    const y=frame?.reportedPoint?.y??elevation(distance),z=frame?.reportedPoint?.z??-forward(distance);
    if(orbitActive){
      const target=anchorAt(distance);
      orbitDelta.subVectors(target,orbit.target);
      if(orbitDelta.lengthSq()>1e-10){
        camera.position.add(orbitDelta);
        orbit.target.copy(target);
        orbit.update();
      }
    }else{
      camera.position.set(x,y+1.76,z);
      lookAngle = reduce || Math.abs(lookTarget-lookAngle)<.0006
        ? lookTarget : T.MathUtils.damp(lookAngle,lookTarget,5.4,dt);
      const bearing=Math.atan2(center(distance+35)-center(distance),forward(distance+35)-forward(distance))+lookAngle;
      const viewHeight=y+2.05-.75*Math.abs(Math.sin(lookAngle));
      camera.lookAt(x+35*Math.sin(bearing),viewHeight,z-35*Math.cos(bearing));
      if(frame){
        pitch=reduce||Math.abs(targetPitch-pitch)<.025?targetPitch:T.MathUtils.damp(pitch,targetPitch,8,dt);
        const back=frame.position-14.4-(pitch-12)*.20, ahead=frame.position+12;
        const rise=(ahead-back)*Math.tan(T.MathUtils.degToRad(pitch));
        const tracking=frame.offRoad||frame.liveEgo&&frame.reportedPoint;
        if(!tracking){
          liveCameraYaw=null;
          cameraMoving=false;
          liveProfile.reset();
        }
        if(tracking){
          const targetYaw=frame.egoYaw;
          if(wasCrossing&&!frame.egoCrossing){
            // A crossing may end on the opposite carriageway. Start the new
            // shot on that road instead of swinging across the median.
            liveCameraYaw=null;
            liveProfile.reset();
          }
          wasCrossing=!!frame.egoCrossing;
          if(liveCameraYaw===null||reduce)liveCameraYaw=targetYaw;
          const turn=Math.atan2(Math.sin(targetYaw-liveCameraYaw),Math.cos(targetYaw-liveCameraYaw));
          const cameraTurning=Math.abs(turn)>.001;
          liveCameraYaw=cameraTurning?liveCameraYaw+turn*(1-Math.exp(-12*dt)):targetYaw;
          const dx=Math.sin(liveCameraYaw),dz=Math.cos(liveCameraYaw);
          const behind=distance-back,lead=ahead-distance, side=frame.side??1;
          const pitchAtFix=frame.reportedPoint?.pitch;
          const slope=Number.isFinite(pitchAtFix)?Math.tan(pitchAtFix):
            (elevation(distance+side*lead)-elevation(distance-side*behind))/(lead+behind);
          const view=liveProfile.update(x,y,z,slope,now);
          cameraMoving=cameraTurning||view.pending;
          camera.position.set(x+behind*dx,view.height-behind*view.grade+.98+rise,z+behind*dz);
          camera.lookAt(x-lead*dx,view.height+lead*view.grade+.98,z-lead*dz);
        }else if(Number.isFinite(frame.yawDelta)&&Number.isFinite(frame.egoYaw)){
          // Rotate both ends of the view around the current ego pose.
          const dx=Math.sin(frame.egoYaw),dz=Math.cos(frame.egoYaw);
          const behind=distance-back,lead=ahead-distance;
          camera.position.set(x+behind*dx,elevation(back)+.98+rise,z+behind*dz);
          camera.lookAt(x-lead*dx,elevation(ahead)+.98,z-lead*dz);
        }else{
          camera.position.set(center(back)+offsetAt(back),elevation(back)+.98+rise,-forward(back));
          camera.lookAt(center(ahead)+offsetAt(ahead),elevation(ahead)+.98,-forward(ahead));
        }
        camera.updateMatrixWorld();

      }
      if(aerial && !hmi){
        const back=distance-140, ahead=distance+235;
        camera.position.set(center(back)-48,elevation(back)+124,-forward(back));
        camera.lookAt(center(ahead),elevation(ahead),-forward(ahead));
      }
      if(seeSun&&!hmi){
        const horizontal=Math.hypot(sunDir.x,sunDir.z);
        camera.lookAt(
          camera.position.x+300*sunDir.x,camera.position.y+300*Math.max(sunDir.y,horizontal*.038),
          camera.position.z+300*sunDir.z);
      }
    }
    dome.position.copy(camera.position);

    // Aim the front lamps from the bumper on this lane; on the ramp both origin and target follow its tangent.
    const laneBearing=frame?.offRoad||frame?.liveEgo&&frame.reportedPoint?-frame.egoYaw:frame?.lane==='ramp' ? Math.atan2(center(distance+3)+rampOffset(distance+3)-x,3) : -heading(distance);
    const aheadX=Math.sin(laneBearing),aheadZ=-Math.cos(laneBearing);
    const lampNose=frame ? 2.27 : .8;
    for(const {light,offset} of beams){
      light.visible=!frame?.egoCrossing;
      light.intensity=evening*74+night*760+uniforms.cloudCover.value*(1.-night)*97;
      light.position.set(x+aheadX*lampNose-aheadZ*offset,y+.69,z+aheadZ*lampNose+aheadX*offset);
      const targetY=Number.isFinite(frame?.reportedPoint?.pitch)?y+45*Math.tan(frame.reportedPoint.pitch):elevation(distance+(frame?.side??1)*45);
      light.target.position.set(x+aheadX*45-aheadZ*offset*2,targetY-.48,z+aheadZ*45+aheadX*offset*2);
    }

    const followHighTrees=!!frame&&quality==='high';
    if(followHighTrees){
      // Keep the same world after a U-turn; reverse the window with the active carriageway.
      const side=frame.side===-1?-1:1, along=forward(distance);
      const ahead=z+along-forward(distance+side*2000);
      const behind=z+along-forward(distance-side*20);
      treeAsset.followWindow(Math.min(ahead,behind),Math.max(ahead,behind));
    }else treeAsset.followWindow();
    if(frame||software){
      if(!Number.isFinite(sceneryPosition)||Math.abs(distance-sceneryPosition)>19||level!==sceneryLevel){
        const range=ultraActive?3500:roadsideRange[level],range2=range*range;
        for(const object of scenery){
          const dx=object.position.x-x,dz=object.position.z-z;
          object.visible=(followHighTrees&&object.userData.roadsideTreeBatch) ||
            (dx*dx+dz*dz<range2&&(ultraActive||dz<160));
        }
        const vergeRange=ultraActive?310:level>1?70:135;
        for(const object of vergeDetail)object.visible=Math.abs(object.position.z-z)<vergeRange;
        sceneryPosition=distance;sceneryLevel=level;
      }
    }
    if(ultraActive)treeAsset.daylight(state.day);
    if(ultraActive&&lastTreeView.distanceToSquared(camera.position)>16){
      treeAsset.refresh(camera.position);lastTreeView.copy(camera.position);
    }
    const wake=weather.raining&&!reduce&&(moving||frame?.external)?spray:null;
    spray.begin(night);
    if(frame){
      drawFrame(frame,night,wake,camera);
      drawSigns(frame,hmi.showRoadSigns?.()!==false);
    }else placeTraffic(elapsed,distance,night,wake);
    spray.end();
    beamOrigin.set(x+aheadX*lampNose,y+.69,z+aheadZ*lampNose);
    if(frame?.egoCrossing)beamAxis.set(0,0);
    else beamAxis.set(aheadX,aheadZ);
    weather.update(weatherDt,night,evening,y,canvas.clientHeight*renderer.getPixelRatio(),camera.position,beamOrigin,beamAxis);
    dynamicWorld.updateMatrixWorld();
    renderer.render(scene,camera);
    meter.render(now);
  });
  return {
    setFpsLimit(value){
      if(value===fpsLimit||![30,60,120].includes(value))return;
      fpsLimit=value;canvas.dataset.fpsLimit=String(value);frameGate.setLimit(value);
      slowTime=fastTime=0;nextAdapt=performance.now()+500;meter.reset();dirty=true;
    },
    setQuality:pickQuality,
    invalidate(){dirty=true;},
    sceneChanged(){dirty=true;},
    pitch(value){targetPitch=T.MathUtils.clamp(value,7,29);dirty=true;},
    season(value){
      const next=seasonMode(value);
      if(next===seasonName&&lastRender)return;
      if(seasonProgress>=.5)previousSeason=seasonName;
      seasonName=next;
      seasonProgress=reduce||!lastRender||previousSeason===next?1:0;
      paintSeason(seasonProgress);
      reported=-1;
      dirty=true;
    },
    weather(value){
      weather.set(value);
      treeAsset.setWeather(value);
      fleet.setWeather(value);
      maps.climate.value.x=roadMaterials.rain.value;
      maps.climate.value.y=roadMaterials.snow.value;
      dirty=true;
    },
    mode(name){minutes=solarPreset(name,seasonName);dirty=true;},
    time(value){minutes=minuteValue(value);dirty=true;},
    cycle(value){cycle=!!value;dirty=true;},
    seek(metres){elapsed=T.MathUtils.clamp(metres,0,lengthM)/25;dirty=true;},
    look(direction,focus=null){
      setOrbit(!hmi&&direction==='orbit',focus);
      canvas.dataset.view=direction;
      aerial=direction==='aerial';seeSun=direction==='sun';
      lookTarget={left:-1.10,front:0,right:1.10,aerial:0}[direction]??0;
      updateClipRange();dirty=true;
    },
    orbitZoom(factor){
      if(!orbitActive)return;
      orbitDelta.subVectors(camera.position,orbit.target)
        .setLength(T.MathUtils.clamp(orbit.getDistance()*factor,orbit.minDistance,orbit.maxDistance));
      camera.position.copy(orbit.target).add(orbitDelta);
      orbit.update();dirty=true;
    },
    play(value){if(value && elapsed*25>=lengthM-.001)elapsed=0;playing=value;},
    reset(){elapsed=0;playing=false;dirty=true;}
  };
}



