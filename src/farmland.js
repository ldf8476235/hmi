import {groundContact} from './ground-contact.js';
import {assetUrl} from "./assets.js";
import * as T from 'three';
import { buildFieldGround } from './field-ground.js';
import { plantRoadsideTrees } from './roadside-trees.js';
import { vergeCover } from './verge-cover.js';
import {settlementPlan} from './settlement-plan.js';
import {buildSettlementBuildings} from './settlement-buildings.js';
import {buildSettlementGround} from './settlement-ground.js';
import {buildVillage9600} from './village-9600.js';
import {withinVillage} from './village-9600-plan.js';
import {withinServiceArea} from './service-area.js';
import {nearServiceRoad} from './junctions.js';
import {worldPoint} from './section.js';
import data from './data/g18-landscape.json';

export async function loadGroundTextures(loader) {
  const load = async (file, repeat=true) => {
    const tex = await loader.loadAsync(assetUrl('highway/'+file));
    tex.colorSpace=T.SRGBColorSpace;
    tex.anisotropy=8;
    if(repeat)tex.wrapS=tex.wrapT=T.RepeatWrapping;
    return tex;
  };
  const [furrows,tile,gravel,grass,green,facade] = await Promise.all([
    load('farm_furrows.jpg'),load('village/tiles.jpg'),load('village/gravel.jpg'),
    load('withered_grass.jpg'),load('leafy_grass.jpg'),load('village/facade-0.jpg',false)
  ]);
  return {furrows,tile,gravel,grass,green,facades:[facade]};
}

export function buildFarmland(scene,{maps,treeAsset,batches,software}){
  const contact=groundContact();
  const plan=settlementPlan();
  const {parcels,lanes,plantedSpace}=plan;
  const {materials:fieldMaterials,setUltra:detailField}=buildFieldGround(scene,maps,treeAsset,software,contact,plan);
  if(!software)vergeCover(scene,treeAsset,plantedSpace);
  const trees=data.trees.filter(row=>{
    const [x,z]=worldPoint(row);
    return !withinServiceArea(x,z)&&!withinVillage(x,z)&&plantedSpace(x,z,1.75)&&!nearServiceRoad(x,z,Math.max(1.25,row[2]*.46));
  });
  for(const {x,z,width,depth,angle} of parcels){
    const w=Math.abs(Math.cos(angle)),d=Math.abs(Math.sin(angle));
    contact.stamp(x,z,(w*width+d*depth)*.72+2,(w*depth+d*width)*.72+2,141,{rx:width*.49,rz:depth*.49,angle,box:true});
  }
  for(const row of trees){
    const r=1.64+row[2]*.23;
    contact.stamp(...worldPoint(row),3+row[2]*.5,3+row[2]*.5,125,{rx:r,rz:r});
  }
  const windowLight={value:0};
  buildSettlementBuildings({scene,parcels,maps,windowLight,software,batches});
  buildSettlementGround({scene,parcels,maps,software,lanes});
  buildVillage9600(scene,batches,maps,treeAsset,windowLight,contact,software);
  contact.apply(fieldMaterials);
  plantRoadsideTrees(scene,treeAsset,trees);
  return {fieldMaterials,windowLight,fieldUltra(value,maxTextureSize){detailField(value);contact.setUltra(value,maxTextureSize);}};
}
