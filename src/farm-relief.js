// Start and end of a raised bank, in the sampled parcel coordinate frame.
export function safeBankSection(samples,alignments,canPlant){
  return samples.every(({x,d,worldX,worldZ,left,right})=>{
    const axes=alignments.map(alignment=>alignment(d));
    // Stay clear of the main road, approaches, service areas and real lanes.
    if(x>Math.min(...axes)-46&&x<Math.max(...axes)+46)return false;
    if(worldX>=left-11&&worldX<=right+11)return false;
    return canPlant(worldX,worldZ);
  });
}

export const farmFoilGLSL=`
  // The sampled UV frame rotates per parcel. Keep rows in that frame, with
  // slightly different spacing, headlands and planting intensity per field.
  void farmFoil(vec2 p, vec4 bounds, float seed, float growth,
      out float height, out float crop, out float mud, out float ridge){
    vec2 pos=bounds.xy;
    vec2 margin=min(pos,bounds.zw-pos);
    float endMix=smoothstep(1.3,4.4,margin.y);
    float sideMix=smoothstep(.56,2.1,margin.x);
    float fieldSeed=fract(seed*127.71);
    float angle=fract(seed*46.23)>.5?1.:0.;
    float headland=mix(endMix*sideMix,
      smoothstep(1.3,4.4,margin.x)*smoothstep(.56,2.1,margin.y),angle);
    float wave=fieldNoise(p*.061+seed*19.);
    float spread=mix(6.0,4.45,fieldSeed);
    float phase=p.x*spread+.24*sin(p.y*.47+seed*17.)+.28*fieldNoise(p*.29);
    float resolved=1.-smoothstep(.24,.80,fwidth(phase));
    float rowShape=1.-smoothstep(.14,.46,abs(fract(phase)-.5));
    float run=fieldNoise(p*vec2(2.25,.63)+vec2(seed*83.,19.2));
    float vigour=smoothstep(.17,.81,run*.53+wave*.47);
    float planted=headland*smoothstep(.085,.50,growth);
    float soilVariation=fieldNoise(p*vec2(.22,.43)+seed*8.);
    crop=planted*(.41+.59*vigour)*mix(.74,rowShape,resolved*.83);
    // Soil ridges remain visible after harvest. Near rows have relief, distant
    // rows blend smoothly into the underlying parcel rather than shimmering.
    ridge=headland*resolved*rowShape;
    mud=(.40+.60*fieldNoise(p*.57))*mix(1.,.47,crop)*(.8+.38*soilVariation);
    height=resolved*headland*rowShape*(.035+.134*planted*vigour);
    height+=(1.-smoothstep(.12,1.15,min(margin.x,margin.y)))*.055*soilVariation;
  }
`;
