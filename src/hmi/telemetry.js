
const samples={
  cruise:[[28,false]],flow:[[21,false],[7,true],[15,false],[22,false],[31,false]],
  work:[[19,false],[6,true],[0,true],[18,false],[30,false]],merge:[[27,false],[8,true],[43,false],[30,false]],
  blind:[[26,false],[0,true],[32,false]],aeb:[[18,false],[0,true],[0,true],[25,false]],
  maint:[[23,false],[0,true],[12,false],[32,false]],accident:[[16,false],[4,true],[0,true],[10,false],[12,false],[35,false]],
  rain:[[19,false],[0,true],[4,true],[0,true],[30,false]]
};
export function demoTelemetry(id,index) {
  const [throttlePct,brakeOn]=samples[id]?.[index]??[null,null];
  return {throttlePct,brakeOn,gear:'D'};
}

const gearValues=new Set(['P','R','N','D','B','S','M']);
const isPercentage=value=>Number.isFinite(value)&&value>=0&&value<=100;
const validFields={throttlePct:isPercentage,brakeOn:value=>typeof value==='boolean',gear:value=>gearValues.has(value)};
export function readTelemetry(incoming,previous={}) {
  if (incoming===null) return {};
  if (typeof incoming!=='object'||Array.isArray(incoming)) return null;
  const value={...previous};
  for (const [key,valid] of Object.entries(validFields)) {
    if (!Object.hasOwn(incoming,key)) continue;
    const field=incoming[key];
    if (field!==null&&!valid(field))return null;
    value[key]=field;
  }
  if(!Object.hasOwn(incoming,'brakeOn')&&Object.hasOwn(incoming,'brakePct')){
    const previousFormat=incoming.brakePct;
    if(previousFormat!==null&&!isPercentage(previousFormat))return null;
    value.brakeOn=previousFormat===null?null:previousFormat>0;
  }
  return value;
}

