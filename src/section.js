import routes,{extensionM,coreLength} from './extended-routes.js';
import { roadCurve } from './road-curve.js';

const params = new URLSearchParams(globalThis.location?.search ?? '');
const requested = params.get('direction') ?? (params.get('embed') === '1' ? 'west' : 'east');
export const direction = requested === 'west' ? 'west' : 'east';
export const section = routes[direction];
export const startName = direction === 'east' ? '张六庄' : '马庄';
export const endName = direction === 'east' ? '马庄' : '张六庄';
export const sectionName = startName + ' → ' + endName;
export const lengthM = section.lengthM;
const line = section.lineWGS84;
const [lon0, lat0] = line[0];
// Preserve the original survey's section plane and chainage between the joins.
const eastScale = 111320 * Math.cos(line[section.firstCore][1] * Math.PI/180);
const coords = line.map(([lon,lat]) => [(lon-lon0)*eastScale,(lat-lat0)*111100]);
const [east,north] = coords[section.lastCore].map((v,i)=>v-coords[section.firstCore][i]);
const chord = Math.hypot(east,north);
let total = 0;
export const stations = coords.map(([x,y],i) => {
  if(i) total += Math.hypot(x-coords[i-1][0],y-coords[i-1][1]);
  return { metre:total, x:(x*north-y*east)/chord, along:(x*east+y*north)/chord, east:x, north:y };
});
const from=stations[section.firstCore].metre,to=stations[section.lastCore].metre;
for(const point of stations){
  const m=point.metre;
  point.metre=m<from?extensionM*m/from:m<=to?extensionM+coreLength*(m-from)/(to-from):
    extensionM+coreLength+extensionM*(m-to)/(total-to);
}

export const baseLateral = roadCurve(stations, p => p.metre, p => p.x);
export const forward = roadCurve(stations, p => p.metre, p => p.along);
export function mapPoint(distance) {
  const x = lateral(distance), along = forward(distance);
  return [(x*north + along*east)/chord, (along*north - x*east)/chord];
}

export function directionSelector(select) {
  select.value=direction;
  select.onchange=()=>{
    const url=new URL(location.href);
    url.searchParams.set('direction',select.value);
    location.assign(url.href);
  };
}

// Both road directions and the landscape use the same WGS84 ground coordinates.
export function worldPoint([longitude, latitude]) {
  const e = (longitude - lon0) * eastScale;
  const n = (latitude - lat0) * 111100;
  return [(e * north - n * east) / chord, -(e * east + n * north) / chord];
}
export const oppositeLine = routes[direction === 'east' ? 'west' : 'east'].lineWGS84.map(worldPoint).reverse();
export const northAngle = Math.atan2(east, north);
const oppositeCurve = roadCurve(oppositeLine, p => -p[1], p => p[0]);
export const baseOppositeX = distance => oppositeCurve(forward(distance));
let profile=null;
export function installSurveyProfile(value){profile=value;}
export const surveyedRoadActive=()=>profile!==null;
export function defaultRoadSection(d,side){
  return {axis:side>0?baseLateral(d):baseOppositeX(d),inside:-8.4,outside:10.6,
    innerLine:-7.555,outerLine:7.59,divisions:[-3.75,0,3.75],lanes:[-5.625,-1.875,1.875,5.625],shoulder:8.98,dashFlags:[1,1,1,0]};
}
export function roadSection(d,side){return profile?.at(d,side)??defaultRoadSection(d,side);}
export function railX(d,side,edge){
  if(profile?.railAt)return profile.railAt(d,side,edge).x;
  const s=roadSection(d,side),pad=edge==='inside'?.32:-.02;
  return s.axis+side*(s[edge]+pad);
}
export const lateral=d=>profile?profile.at(d,1).axis:baseLateral(d);
export const oppositeX=d=>profile?profile.at(d,-1).axis:baseOppositeX(d);
export function visualLaneOffset(d,offset,side=1){
  if(!profile)return offset;
  const fitted=roadSection(d,side);
  const from=[-8.4,-5.625,-1.875,1.875,5.625,8.98,10.6];
  const to=[fitted.inside,...fitted.lanes,fitted.shoulder,fitted.outside];
  const n=offset-9.17;
  if(n<from[0])return offset+to[0]-from[0];
  for(let i=1;i<from.length;i++)if(n<=from[i]){
    return 9.17+to[i-1]+(to[i]-to[i-1])*(n-from[i-1])/(from[i]-from[i-1]);
  }
  return offset+to.at(-1)-from.at(-1);
}
