import {assetUrl} from './assets.js';
import * as T from 'three';

export async function loadSkybox(){
  const size=matchMedia('(min-width: 800px) and (pointer: fine)').matches?1536:1024;
  const directory='highway/skybox-clear-'+size+'/';
  const files=[6,3,2,1,5,4].map(face=>assetUrl(directory+face+'.webp'));
  const texture=await new T.CubeTextureLoader().loadAsync(files);
  texture.colorSpace=T.SRGBColorSpace;
  return texture;
}

export function skyMaterial(skybox){
  const uniforms={
    skybox:{value:skybox},sunDirection:{value:new T.Vector3(0,1,0)},
    skyColor:{value:new T.Color()},horizonColor:{value:new T.Color()},
    cloudRotation:{value:new T.Vector2(1,0)},cloudContrast:{value:1},
    cloudCover:{value:0},snowCloud:{value:0},twilight:{value:0},
    darkness:{value:0},sunVisibility:{value:0},warmth:{value:0}
  };
  const material=new T.ShaderMaterial({
    uniforms,side:T.BackSide,depthWrite:false,fog:false,
    vertexShader:`
      varying vec3 skyRay;
      void main(){
        skyRay=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 skyRay;
      uniform samplerCube skybox;
      uniform vec3 sunDirection,skyColor,horizonColor;
      uniform vec2 cloudRotation;
      uniform float cloudContrast,cloudCover,snowCloud,twilight,darkness,sunVisibility,warmth;

      float starLight(vec3 ray){
        // Unit-vector cells keep the star field fixed when crossing the azimuth seam.
        vec3 grid=ray*167.;
        vec3 cell=floor(grid);
        vec3 h=fract(cell*vec3(.1031,.1030,.0973));
        h+=dot(h,h.yxz+33.33);
        vec3 rnd=fract((h.xxy+h.yxx)*h.zyx);
        float radius=length(fract(grid)-(.17+.66*rnd));
        return (1.-smoothstep(.035,.14,radius))*smoothstep(.86,.99,rnd.y);
      }

      void main(){
        vec3 d=normalize(skyRay);
        if(d.y<-.016){
          gl_FragColor=linearToOutputTexel(vec4(horizonColor,1.));
          return;
        }
        float h=max(0.,d.y);
        float rim=exp(-h*8.4);
        vec2 xz=mat2(cloudRotation.x,cloudRotation.y,-cloudRotation.y,cloudRotation.x)*d.xz;
        vec3 ray=vec3(xz.x,d.y*1.15,-xz.y);
        vec3 photo=textureCube(skybox,ray).rgb;
        float lum=dot(photo,vec3(.2126,.7152,.0722));
        // Isolate the photographed cloud detail from the blue of the original sky.
        float blue=(photo.b-photo.r)/(.06+photo.b);
        float cloud=(1.-smoothstep(.08,.50,blue))*smoothstep(.14,.56,lum);
        cloud*=cloudContrast*smoothstep(.009,.125,h);
        float aim=clamp(dot(d,sunDirection),-1.,1.);
        float nearSun=max(aim,0.);
        float forwardLobe=nearSun*nearSun;
        forwardLobe*=forwardLobe;
        float angle2=max(0.,2.-2.*aim);
        float clear=1.-smoothstep(.20,.90,cloudCover);
        float sunStrength=clear*sunVisibility*(1.-.86*cloud);
        vec3 solar=mix(vec3(1.,.95,.82),vec3(1.,.39,.085),warmth);
        vec3 air=mix(skyColor,vec3(.43,.58,.76),exp(-h*5.4));
        vec3 sky=mix(air,photo*(.88+.17*lum),.49+.38*cloud);
        sky+=cloud*vec3(.12,.125,.13)*smoothstep(.39,.93,lum);
        // A second, oblique sample gives rain and snow a low, continuous cloud deck.
        if(cloudCover>.01){
          vec3 scud=textureCube(skybox,vec3(-ray.z,.11+ray.y*1.72,ray.x)).rgb;
          float mass=clamp(.51*lum+.49*dot(scud,vec3(.24,.63,.13)),0.,1.);
          vec3 storm=mix(vec3(.105,.148,.20),vec3(.42,.50,.57),smoothstep(.16,.85,mass));
          storm+=vec3(.105,.106,.105)*rim;
          storm=mix(storm,vec3(.46,.54,.64)*(.63+.55*mass),snowCloud);
          sky=mix(sky,storm,smoothstep(0.,.93,cloudCover));
        }

        // Colour the underside of the cloud bank on the solar side only.
        float sunset=forwardLobe*(.45+.55*rim);
        vec3 dusk=mix(vec3(.052,.106,.214),vec3(.202,.185,.234),rim);
        dusk*=.72+.68*lum;
        dusk+=mix(vec3(.16,.064,.042),vec3(1.20,.36,.085),sunset)
              *(.35+.65*rim+cloud*.59)*(1.-.76*cloudCover);
        sky=mix(sky,dusk,twilight);
        if(darkness>.001){
          vec3 night=mix(vec3(.003,.007,.019),vec3(.024,.036,.057),rim);
          night+=vec3(.008,.010,.016)*cloud*(1.-.6*cloudCover);
          if(clear>.02)night+=starLight(d)*vec3(.29,.34,.42)*smoothstep(.055,.31,h)*(1.-cloud)*clear;
          sky=mix(sky,night,darkness);
        }
        float angle=sqrt(angle2);
        float disk=1.-smoothstep(.0038,.0056,angle);
        vec3 glare=solar*sunStrength*(.076*exp(-angle2*10.)+.38*exp(-angle*31.)+disk*8.);
        sky+=sunStrength*solar*(.048+.28*warmth)*forwardLobe*rim;

        gl_FragColor=vec4(sky+glare,1.);
        #include <tonemapping_fragment>
        // Fog is specified in display colours. Match it after tone mapping
        // and before output conversion, keeping the rising solar disk intact.
        float join=(1.-smoothstep(-.006,.075,d.y))*(1.-sunStrength*max(disk,.75*exp(-angle*12.)));
        gl_FragColor.rgb=mix(gl_FragColor.rgb,horizonColor,join);
        #include <colorspace_fragment>
      }`
  });
  return {material,uniforms};
}
