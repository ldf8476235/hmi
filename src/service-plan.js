import {worldPoint} from './section.js';
import routes from './data/g18-section.json';

// Digitised in the supplied 1564 x 1592 view, with image Y down the eastbound
// carriageway. Keep a common frame for both travel directions and all batches.
const [ox,oz]=worldPoint(routes.east.lineWGS84[0]);
const [ex,ez]=worldPoint(routes.east.lineWGS84.at(-1));
const chord=Math.hypot(ex-ox,ez-oz);
const ux=(ex-ox)/chord,uz=(ez-oz)/chord;
const A=.45413,B=.14616,pixelRatio=1.0102;
export const scale=Math.hypot(A,B)*pixelRatio;
const originX=983.37+A*268.4+B*384;
const originD=9742.75+B*268.4-A*384;
const colX=-pixelRatio*(ux*B-uz*A),colZ=-pixelRatio*(uz*B+ux*A);
const baseX=ox+ux*originD-uz*originX,baseZ=oz+uz*originD+ux*originX;
export const rot=-Math.atan2(colZ,colX);

export function sitePoint(u,v){
  return [baseX+colX*u-colZ*v,baseZ+colZ*u+colX*v];
}

export const yards=[
  [[314,450],[337,432],[529,447],[672,454],[707,444],[758,399],[781,366],
   [780,516],[772,805],[774,1005],[797,1234],[791,1307],[618,1212],
   [556,1182],[505,1119],[420,1086],[297,1049],[293,1004],[304,699]],
  [[907,431],[984,510],[1086,586],[1113,598],[1192,565],[1216,585],
   [1299,977],[1369,1279],[1283,1309],[1098,1347],[1019,1368],[948,1429],
   [937,1175],[932,927],[919,726],[904,513]]
];

export function inPoly(x,y,pts){
  let inside=false;
  for(let i=0,j=pts.length-1;i<pts.length;j=i++){
    const [ax,ay]=pts[i],[bx,by]=pts[j];
    if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
  }
  return inside;
}

export function withinServiceArea(wx,wz){
  const dx=wx-baseX,dz=wz-baseZ;
  const u=(dx*colX+dz*colZ)/(scale*scale);
  if(u<290||u>1370)return false;
  const v=(dz*colX-dx*colZ)/(scale*scale);
  return v>=365&&v<=1430&&yards.some(poly=>inPoly(u,v,poly));
}

// The approach roads are already in the map. Keep the original bridge ends
// and line up the paved shoulders with the two service spines at the boundary.
export const spines=[
  [[774,380],[774.36,415.76],[770.94,473.17],[741.85,869.13],[737.87,987.92],[756.29,1110.67],[777.47,1225.5],[790,1297]],
  [[915,435],[923.98,449.41],[932.88,531.57],[946.75,660.26],[961.6,871.1],[957.64,1326.47],[957.64,1353.2],[949,1416]]
];

export const gardens=[
  [[457,522],[484,505],[556,511],[607,527],[612,577],[588,644],[579,681],
   [537,681],[527,656],[473,650],[457,620]],
  [[623,525],[649,510],[706,501],[739,496],[730,551],[720,573],[657,573],[628,564],[621,552]],
  [[447,806],[479,797],[494,805],[484,914],[468,940],[439,946]],
  [[503,862],[572,850],[589,872],[582,1006],[483,993],[489,927]],
  [[961,707],[990,725],[983,767],[979,822],[990,858],[962,862],[952,832],[948,763]],
  [[1009,732],[1040,693],[1074,686],[1137,720],[1157,794],[1119,866],
   [1052,864],[1014,881],[997,833],[995,791]],
  [[1059,1054],[1120,1044],[1131,1065],[1121,1098],[1150,1125],[1195,1101],
   [1232,1202],[1208,1235],[1110,1254],[1095,1203]],
  [[963,1259],[1056,1239],[1091,1251],[1062,1285],[990,1321],[968,1314]],
  [[356,1043],[409,1022],[505,1026],[552,1054],[533,1099],[428,1069]],
  [[1105,591],[1187,568],[1191,630],[1152,652],[1110,642]]
];

export const walkways=[
  [[470,535],[525,553],[577,542],[605,560]],
  [[514,580],[564,598],[592,635],[569,674]],
  [[537,820],[556,873],[509,925],[469,933]],
  [[463,874],[489,843],[498,796]],
  [[1117,864],[1096,811],[1133,779],[1086,730],[1055,702]],
  [[1008,849],[1036,801],[1095,811]],
  [[1024,766],[1052,745],[1100,763]],
  [[1139,1107],[1132,1153],[1091,1191]],
  [[1132,1153],[1174,1139],[1202,1193],[1176,1229]],
  [[1112,1232],[1144,1190],[1201,1192]]
];
