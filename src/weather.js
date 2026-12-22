import {precipitation} from './precipitation.js';
import * as T from 'three';

export const weatherTypes = new Set(['sunny','cloudy','rain','mist','snow']);
export function weatherMode(value) {
  return weatherTypes.has(value) ? value : 'sunny';
}

export function bindWeatherPicker(select, apply) {
  const query = new URLSearchParams(location.search);
  select.value = weatherMode(query.get('weather'));
  function selectMode(mode) {
    select.value = weatherMode(mode);
    apply(select.value);
  }
  select.addEventListener('change', () => {
    selectMode(select.value);
    const url=new URL(location.href);
    url.searchParams.set('weather',select.value);
    history.replaceState(history.state,'',url);
  });
  selectMode(select.value);
  return selectMode;
}
export function createWeather(scene,surface,sky){
  const rain=precipitation(false),snow=precipitation(true);
  scene.add(rain,snow);
  const previous=new T.Vector3(), velocity=new T.Vector3(), sample=new T.Vector3();
  let mode='sunny',clock=0,hasPrevious=false;
  return {
    get active(){return mode==='rain'||mode==='snow';},
    get raining(){return mode==='rain';},
    set(value){
      mode=weatherMode(value);
      const wet=mode==='rain', frozen=mode==='snow';
      rain.visible=wet;snow.visible=frozen;
      surface.rain.value=wet?1:0;surface.snow.value=frozen?1:0;
      sky.cloudCover.value=wet ? .94 : frozen ? .86 : mode==='cloudy' ? .49 : mode==='mist' ? .68 : 0;
      sky.mist=mode==='mist';
      sky.snowCloud.value=frozen?1:0;
      velocity.set(0,0,0);hasPrevious=false;
    },
    update(dt,night,evening,y,pixels,cam,origin,axis){
      if(!this.active)return;
      clock+=dt;surface.time.value=clock;
      if(hasPrevious && dt>0){
        sample.subVectors(cam,previous);
        if(sample.lengthSq()<64)velocity.lerp(sample.multiplyScalar(1/dt).clampLength(0,48),1-Math.exp(-dt*9));
        else velocity.set(0,0,0);
      }
      previous.copy(cam);hasPrevious=true;
      const u=(rain.visible?rain:snow).material.uniforms;
      u.clock.value=clock;u.night.value=night;u.sunset.value=evening;
      u.cameraVelocity.value.copy(velocity);u.floorY.value=y;u.viewportY.value=pixels;
      u.beamOrigin.value.copy(origin);u.beamAxis.value.copy(axis);
    }
  };
}
