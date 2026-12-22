import {worldPoint} from './section.js';
import routes from './data/g18-section.json';

// 1606 × 1326 overhead reference. The right shoulder at the village lane
// and the envelope of the mapped roofs anchor the local survey approximation.
// Put the alignment in the east route frame once, including for the west view.
const [ox,oz]=worldPoint(routes.east.lineWGS84[0]);
const [ex,ez]=worldPoint(routes.east.lineWGS84.at(-1));
const chord=Math.hypot(ex-ox,ez-oz),dx=(ex-ox)/chord,dz=(ez-oz)/chord;
const baseX=ox-833.18*dz+9283.75*dx,baseZ=oz+833.18*dx+9283.75*dz;
const ix=-.45153*dz+.19033*dx,iz=.45153*dx+.19033*dz;
export const scale=Math.hypot(ix,iz);
export const imagePoint=(u,v)=>[baseX+ix*u-iz*v,baseZ+iz*u+ix*v];

// Streets and plots below use a grid rotated 31 degrees clockwise from the
// image axes. A roof ridge runs across its street, not along the motorway.
const turn=31*Math.PI/180;
const a=ix*Math.cos(turn)-iz*Math.sin(turn),b=ix*Math.sin(turn)+iz*Math.cos(turn);
export const rotation=-Math.atan2(b,a);
export const villagePoint=(s,t)=>[baseX+a*s-b*t,baseZ+b*s+a*t];
export const ground=-1.854;

export const boundary=[
  [363,-88],[420,-88],[449,-76],[588,-76],[623,-129],[681,-129],
  [704,-84],[725,-87],[734,-146],[807,-127],[838,-171],[951,-170],
  [960,-288],[1085,-311],[1314,-320],[1326,-183],[1639,-182],
  [1660,44],[1735,50],[1721,188],[1806,221],[1796,392],[1632,394],
  [1629,480],[1407,477],[1278,455],[1152,459],[1023,473],[865,446],
  [704,432],[508,417],[345,376],[371,209],[395,81],[419,2],[366,-11]
];
export const orchards=[
  [[419,594],[541,575],[746,566],[766,813],[667,853],[506,829]],
  [[1314,-309],[1495,-378],[1626,-310],[1597,-201],[1333,-192]],
  [[272,119],[292,-154],[357,-151],[352,-40],[365,54],[339,126]]
];

export function insidePlot(x,y,outline){
  let inside=false;
  for(let i=0,j=outline.length-1;i<outline.length;j=i++){
    const [u,v]=outline[i],[r,s]=outline[j];
    if((v>y)!==(s>y)&&x<(r-u)*(y-v)/(s-v)+u)inside=!inside;
  }
  return inside;
}

// The old scattered houses have large yards. Remove their full envelope,
// but reserve only the actual garden and road footprints for new planting.
export function withinVillage(x,z,house=false){
  const px=x-baseX,pz=z-baseZ;
  const s=(px*a+pz*b)/(scale*scale);
  if(s<185||s>1900)return false;
  const t=(pz*a-px*b)/(scale*scale);
  if(t< -410||t>870)return false;
  if(insidePlot(s,t,boundary)||orchards.some(poly=>insidePlot(s,t,poly)))return true;
  if(s>338&&s<447&&t> -217&&t< -84)return true;
  if(s<425&&s>216&&Math.abs(t-270)<15)return true;
  const pad=house?62:9;
  for(let i=0,j=boundary.length-1;i<boundary.length;j=i++){
    const [u,v]=boundary[i],[r,q]=boundary[j];
    const ex=r-u,ey=q-v;
    const k=Math.max(0,Math.min(1,((s-u)*ex+(t-v)*ey)/(ex*ex+ey*ey)));
    if((s-u-k*ex)**2+(t-v-k*ey)**2<pad*pad)return true;
  }
  return false;
}

const north=[[422,-68],[559,-68],[742,-66],[880,-62],[970,-56]];
const west1=[[423,3],[543,9],[696,20],[847,29],[971,36]];
const west2=[[409,62],[565,70],[765,88],[885,96],[967,100]];
const centre=[[397,161],[571,174],[808,195],[991,205],[1183,223],[1260,235],[1415,268],[1575,280],[1731,276]];
const south=[[216,270],[382,271],[522,282],[807,309],[961,322],[1132,346],[1379,366],[1630,371],[1783,369],[1953,369]];
const east1=[[898,-156],[990,-156],[1120,-160],[1334,-157],[1624,-167]];
const east2=[[969,39],[1090,32],[1247,33],[1420,38],[1559,40],[1645,35]];
const east3=[[1246,148],[1392,145],[1553,141],[1718,145]];
const northEdge=[[963,-275],[1084,-292],[1298,-303]];
const southEdge=[[352,361],[505,376],[686,401],[835,415],[983,440],[1107,434],[1252,446],[1446,455],[1618,467]];

export const streets=[
  [9,north],[11,west1],[10,west2],[13,centre],[14,south],
  [13,east1],[12,east2],[8,east3],
  [10,[[347,506],[372,348],[384,269],[398,165],[415,55],[425,2],[448,-74],[525,-315]]],
  [13,[[964,-289],[969,-152],[971,-15],[967,97],[964,146],[971,203]]],
  [7,[[502,166],[497,220],[489,280]]],
  [8,[[813,92],[809,193],[801,307],[789,413]]],
  [7,[[1083,32],[1080,131],[1078,220],[1073,339]]],
  [10,[[1236,34],[1244,145],[1250,231],[1242,352]]],
  [8,[[1504,38],[1506,143],[1518,276],[1510,368]]],
  [7,[[1385,263],[1389,310],[1381,366]]],
  [7,[[1629,-170],[1645,34],[1635,148],[1646,205]]],
  [6,[[882,417],[893,570],[881,651],[802,807],[738,945]]]
];

export function ordinate(line,s){
  for(let i=1;i<line.length;i++){
    if(s>line[i][0])continue;
    const [x,y]=line[i-1],[x1,y1]=line[i];
    return y+(y1-y)*Math.max(0,(s-x)/(x1-x));
  }
  return line.at(-1)[1];
}

// Plot boundaries follow the long tile ridges and the offsets of each block.
// Fat blocks have a second row of shorter courtyards; gaps retain tree pockets.
export const blocks=[
  [north,west1,[449,499,529,573,608,644,676,711,755,798,843,882,915,957]],
  [west1,west2,[430,459,494,531,571,606,640,674,705,745,781,824,866,918,958]],
  [west2,centre,[420,457,503,551,594,634,672,709,743,777,801],2],
  [west2,centre,[823,855,898,936],2],
  [centre,south,[403,438,483],2],
  [centre,south,[507,540,575,610,645,696,731,766,793],2],
  [centre,south,[818,865,902,949,990,1029,1065],2],
  [south,southEdge,[383,427,472,514,548,588,629,670,713,752,779],2],
  [south,southEdge,[812,842,880,922,960,1005,1050,1098,1145,1182,1221,1259,1298,1344,1382,1429,1472,1512,1560,1614],2],
  [northEdge,east1,[982,1032,1085,1140,1196,1254,1295],2],
  [east1,east2,[982,1032,1084,1136,1188,1242,1298,1350,1408,1464,1521,1575,1623],3],
  [east2,centre,[983,1028,1069],3],
  [east2,centre,[1093,1130,1172,1207,1229],3],
  [east2,east3,[1260,1306,1350,1399,1444,1494],2],
  [east2,east3,[1517,1563,1603,1627],2],
  [east2,east3,[1656,1692,1716],2],
  [east3,centre,[1402,1448,1497],2],
  [east3,centre,[1528,1577,1622,1662,1701],2],
  [centre,south,[1090,1135,1177,1209,1231],2],
  [centre,south,[1260,1294,1337,1376],2],
  [centre,south,[1398,1437,1476,1500],2],
  [centre,south,[1527,1570,1608,1654,1692,1733,1776],2]
];
