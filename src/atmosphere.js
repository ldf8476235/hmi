import * as T from 'three';
import {solarAt} from './solar.js';
import {solarProjection} from './daylight.js';
import {seasons} from './seasons.js';

// One colour space and horizon for the cube, terrain, vehicle paint and haze.
// Only the cloud rotation needs updating on a drive with a fixed clock.
export function createAtmosphere(scene,world,sky,road,cast,northAngle){
  const sun=new T.DirectionalLight();
  const fill=new T.HemisphereLight();
  world.add(sun,fill);
  const fog=new T.FogExp2();
  scene.fog=fog;
  sky.horizonColor.value=fog.color;

  const sunset=new T.Color(0xffa15c);
  const duskFill=new T.Color(0xacb9d9),nightFill=new T.Color(0xadbfe7);
  const duskAir=new T.Color(0xb49b92),nightAir=new T.Color(0x273447);
  const cloudAir=new T.Color(0xa3b2be),snowAir=new T.Color(0xc8d2d8);
  const overcast=new T.Color(0xdfe7ed),snowBounce=new T.Color(0xd5dde5);
  const sunDir=sky.sunDirection.value;
  const palettes=new Map(Object.entries(seasons).map(([name,preset])=>[name,{
    ...preset,sun:new T.Color(preset.sun),fill:new T.Color(preset.fill),
    bounce:new T.Color(preset.bounce),horizon:new T.Color(preset.horizon),sky:new T.Color(preset.sky)
  }]));
  const lastSun=new T.Vector3();
  let yaw=northAngle-Math.PI/2,previousTime,previousSeason,previousCloud,previousBlend,solar;

  return (minutes,season,from,blend,dt)=>{
    const cover=sky.cloudCover.value;
    if(dt>0||!solar){
      yaw=(yaw+dt*(.00045+.00034*cover))%(Math.PI*2);
      sky.cloudRotation.value.set(Math.cos(yaw),Math.sin(yaw));
      scene.environmentRotation.y=Math.PI+yaw;
    }
    if(previousTime===minutes&&previousSeason===season&&previousCloud===cover&&previousBlend===blend)return solar;
    previousTime=minutes;
    previousSeason=season;
    previousCloud=cover;
    previousBlend=blend;
    const next=palettes.get(season),prev=palettes.get(from);
    solar=solarAt(minutes,season,northAngle,sunDir);
    if(blend<1){
      const start=solarAt(minutes,from,northAngle,lastSun);
      for(const key of ['elevation','day','night','twilight','direct','disk','warm']){
        solar[key]=T.MathUtils.lerp(start[key],solar[key],blend);
      }
      sunDir.lerp(lastSun,1-blend).normalize();
    }
    const {day,night,twilight,direct,warm,disk}=solar;
    const snow=sky.snowCloud.value;
    const lowSun=1-T.MathUtils.smoothstep(sunDir.y,.055,.55);
    const cloudAmount=cover>.01?1:0;
    const haze=T.MathUtils.lerp(prev.haze,next.haze,blend);
    const visibility=sky.mist ? .0036 : cloudAmount ? (snow ? .00124 : .00091) : haze;
    fog.density=visibility+.00018*lowSun+.000065*night;
    fog.color.lerpColors(prev.horizon,next.horizon,blend)
      .lerp(snow?snowAir:cloudAir,cloudAmount)
      .lerp(duskAir,twilight*(.88-.38*cover)).lerp(nightAir,night);
    sky.skyColor.value.lerpColors(prev.sky,next.sky,blend);
    sky.cloudContrast.value=T.MathUtils.lerp(prev.clouds,next.clouds,blend);
    sky.twilight.value=twilight;
    sky.darkness.value=night;
    sky.sunVisibility.value=disk;
    sky.warmth.value=warm;

    sun.position.copy(sunDir);
    sun.color.lerpColors(prev.sun,next.sun,blend).lerp(sunset,.8*warm);
    sun.intensity=2.55*direct*(1-.945*cover);
    fill.color.lerpColors(prev.fill,next.fill,blend).lerp(overcast,cover)
      .lerp(duskFill,twilight*.74).lerp(nightFill,night);
    fill.groundColor.lerpColors(prev.bounce,next.bounce,blend).lerp(snowBounce,.66*snow);
    fill.intensity=(.31+1.025*day+.22*twilight+.49*cover*day)
      *T.MathUtils.lerp(prev.ambient,next.ambient,blend);
    scene.environmentIntensity=(.18+.34*day)*(1-.80*night)*(1-.23*cover);
    solarProjection(cast.value,sunDir,direct,cover,night);
    road.windowLight.value=night+(.37*twilight+.075*cover)*(1-night);
    return solar;
  };
}
