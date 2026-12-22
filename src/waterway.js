import * as T from 'three';

// Follow the mapped polyline with a continuous miter. The water half-width is
// the existing corridor model's width. The bank finish is illustrative.
export function riverRibbon(points,width){
  const xyz=[],uv=[],index=[],half=width/2;
  const line=points.filter((p,i)=>!i||Math.hypot(p[0]-points[i-1][0],p[1]-points[i-1][1])>.01);
  const offsets=[-half-3,-half-.5,-half,half,half+.5,half+3];
  const tangent=(a,b)=>new T.Vector2(b[0]-a[0],b[1]-a[1]).normalize();
  let length=0;
  for(let i=0;i<line.length;i++){
    const p=line[i],a=line[i-1]||p,b=line[i+1]||p;
    const prev=tangent(a,p),next=tangent(p,b);
    const t=prev.clone().add(next).normalize();
    const scale=1/Math.max(.65,t.dot(i?prev:next));
    length+=Math.hypot(p[0]-a[0],p[1]-a[1]);
    offsets.forEach((u,j)=>{
      const y=Math.abs(u)<=half?-1.96:-1.923;
      const reach=u+(Math.abs(u)>half+1?.53*Math.sin(.093*length+u):0);
      xyz.push(p[0]-t.y*reach*scale,y,p[1]+t.x*reach*scale);
      uv.push(u,length);
      if(i&&j){
        const k=i*offsets.length+j,q=k-offsets.length;
        index.push(q-1,q,k-1,k-1,q,k);
      }
    });
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(index);g.computeVertexNormals();
  return g;
}

export function mappedRiver(points,width,grass,climate){
  const mat=new T.MeshStandardMaterial({map:grass,roughness:.94,side:T.DoubleSide});
  mat.customProgramCacheKey=()=>'mapped-river-v1';
  mat.onBeforeCompile=shader=>{
    shader.uniforms.span={value:width*.5};
    shader.uniforms.riverClimate=climate;
    shader.fragmentShader='uniform float span; uniform vec4 riverClimate;\n'+shader.fragmentShader
      .replace('#include <map_fragment>',`
        vec2 p=vMapUv;
        float grain=texture2D(map,p*vec2(.23,.13)).g;
        float broad=texture2D(map,p*vec2(.031,.019)).g;
        float margin=abs(p.x)-span+.62*(grain-.21)+.66*(broad-.21);
        float land=smoothstep(-.23,.22,margin);
        float waterline=1.-smoothstep(-1.7,.05,abs(margin)-1.7);
        vec3 bed=mix(vec3(.032,.074,.062),vec3(.063,.134,.124),clamp(broad*2.8,0.,1.));
        vec3 reed=mix(vec3(.185,.135,.071),vec3(.071,.119,.043),riverClimate.z);
        vec3 bank=mix(vec3(.143,.099,.051),reed,smoothstep(.28,1.9,margin+grain));
        bank=mix(bank,vec3(.64,.69,.73),riverClimate.y*smoothstep(.03,1.4,margin+grain));
        diffuseColor.rgb=mix(bed,bank*(.57+1.85*grain),land)*(1.-.36*waterline);
      `).replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor=mix(.265+.14*grain+.11*riverClimate.x,.97,land);
      `).replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        float breeze=riverClimate.w;
        vec2 ripples=texture2D(map,p*vec2(.24,.96)+breeze*vec2(.031,-.081)).rg;
        ripples-=texture2D(map,p.yx*vec2(.88,.17)+breeze*vec2(.077,-.022)).gr;
        float amplitude=(.21+.16*riverClimate.x)*(1.-smoothstep(65.,420.,length(vViewPosition)));
        normal=normalize(normal+mat3(viewMatrix)*vec3(ripples.x,0.,ripples.y)*amplitude*(1.-land));
      `).replace('#include <aomap_fragment>',`
        #include <aomap_fragment>
        reflectedLight.directSpecular*=.09;
        reflectedLight.indirectSpecular*=.74;
      `);
  };
  return new T.Mesh(riverRibbon(points,width),mat);
}
