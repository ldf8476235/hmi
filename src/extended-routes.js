import original from './data/g18-section.json';
import wings from './data/g18-extensions.json';

export const extensionM=3000;
export const coreLength=original.east.lengthM;
function extend(name){
  const core=original[name], {before,after}=wings[name];
  return {lengthM:core.lengthM+2*extensionM,firstCore:before.length,
    lastCore:before.length+core.lineWGS84.length-1,
    lineWGS84:[...before,...core.lineWGS84,...after]};
}
export default {east:extend('east'),west:extend('west')};
