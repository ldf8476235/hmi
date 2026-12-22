import {assetUrl} from "./assets.js";
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import { addMaintenanceEquipment } from './vehicle-equipment.js';
import { egoPlate } from './vehicle-plate.js';

import {vehicleSpecs as models} from './vehicle-specs.js';

const wheelName = /^wheel_(fl|fr|rl|rr)$/i;

// These names identify actual lamp, glass and paint surfaces in the source GLBs.
function lampChannel(name) {
  if (/^(headlight|light_front(_body)?|projector|lamp)$/i.test(name)) return 'front';
  if (/^(taillight|light_rear(_body)?|red)$/i.test(name)) return 'rear';
  if (/^(brake_center|stoplamp|brakelight)$/i.test(name)) return 'stop';
  if (name === 'beacon') return 'amber';
  return null;
}

const silverBody = name => /^EH7 V6 [|] Cool silver-gray/.test(name);
function finishHero(template) {
  const seen = new Set();
  template.traverse(node => {
    if (!node.isMesh) return;
    for (const mat of [node.material].flat()) {
      if (seen.has(mat)) continue;
      seen.add(mat);
      if (silverBody(mat.name)) {
        mat.roughness = .245;
        mat.metalness = .49;
        if (mat.isMeshPhysicalMaterial) {
          mat.clearcoat = .78;
          mat.clearcoatRoughness = .14;
        }
      } else if (/^Glass [|] (heated|panoramic|side|solar)/.test(mat.name)) {
        mat.roughness = .105;
        if (mat.transparent) mat.opacity = Math.min(.62, mat.opacity * 1.15);
      } else if (/^EH7 [|] (charcoal tread|molded satin)/.test(mat.name)) {
        mat.roughness = mat.name.includes('tread') ? .91 : .73;
      }
    }
  });
}

function instanceMaterial(original, tint, rig) {
  // Keep immutable interior, rubber, chrome, textures and geometry shared across the traffic pool.
  if (rig.materials.has(original)) return rig.materials.get(original);
  const name = original.name;
  const channel = lampChannel(name);
  const paint = /^paint(_body)?$/i.test(name);
  const glass = /^(glass|lens|lens_red)$/i.test(name);
  if (!channel && !paint && !glass && !silverBody(name)) return original;

  const material = original.clone();
  if (silverBody(name)) rig.silver = material;
  if (channel) {
    rig.lamps[channel].push(material);
    if (channel === 'front') material.emissive.setHex(0xffedda);
    if (channel === 'rear' || channel === 'stop') material.emissive.setHex(0xf52b22);
  }
  if (paint && tint != null) {
    // The sedan's baked base map contains blue paint, including on the silver/red variants.
    material.map = null;
    material.color.setHex(tint);
  }
  if (glass && material.transmission > 0) {
    // Thin tinted windows keep the fitted interior visible without an extra refraction pass.
    material.transmission = 0;
    material.transparent = true;
    material.opacity = name === 'glass' ? .45 : .23;
    material.depthWrite = false;
    material.roughness = .085;
  }
  rig.materials.set(original, material);
  return material;
}

function instantiate(template, spec, tint, rig) {
  const body = template.clone(true);
  body.rotation.y = spec.forward === 1 ? Math.PI : 0;
  body.updateMatrixWorld(true);
  const bindRotation = new THREE.Quaternion();
  const localAxis = new THREE.Vector3();
  body.traverse(node => {
    if (wheelName.test(node.name)) {
      // A mirrored wheel can have a half-turn in its bind pose. Rolling forward always turns about world -X.
      node.getWorldQuaternion(bindRotation);
      localAxis.set(1, 0, 0).applyQuaternion(bindRotation);
      rig.wheels.push({node, rest:node.quaternion.clone(), sign:localAxis.x > 0 ? -1 : 1});
    }
    if (!node.isMesh) return;
    node.material = Array.isArray(node.material)
      ? node.material.map(material => instanceMaterial(material, tint, rig))
      : instanceMaterial(node.material, tint, rig);
  });
  return body;
}

function batchPiece({mesh,matrix}){
  const geometry=mesh.geometry.clone();
  const position=geometry.getAttribute('position');
  // Quantized GLB positions only cover the mesh's local range. Baking the
  // parent transform into that integer buffer wraps coordinates beyond ±1.
  if(position.normalized){
    const decoded=new THREE.BufferAttribute(new Float32Array(position.count*3),3);
    for(let i=0;i<position.count;i++){
      decoded.setXYZ(i,position.getX(i),position.getY(i),position.getZ(i));
    }
    geometry.setAttribute('position',decoded);
  }
  return geometry.applyMatrix4(matrix);
}

function batchVehicle(template){
  template.updateMatrixWorld(true);
  const scopes=new Map();
  template.traverse(mesh=>{
    if(!mesh.isMesh||mesh.children.length||Array.isArray(mesh.material)||mesh.material.transparent||mesh.isSkinnedMesh)return;
    let parent=mesh.parent;
    while(parent!==template&&!wheelName.test(parent.name))parent=parent.parent;
    if(!scopes.has(parent))scopes.set(parent,new Map());
    const groups=scopes.get(parent);
    const matrix=new THREE.Matrix4().copy(parent.matrixWorld).invert().multiply(mesh.matrixWorld);
    if(matrix.determinant()<0)return;
    const key=[mesh.material.uuid,!!mesh.geometry.index,Object.keys(mesh.geometry.attributes).sort().join(',')].join(':');
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push({mesh,matrix});
  });
  for(const [parent,groups] of scopes)for(const list of groups.values()){
    if(list.length<2)continue;
    const pieces=list.map(batchPiece);
    const merged=mergeGeometries(pieces);
    for(const geo of pieces)geo.dispose();
    if(!merged)continue;
    const batch=new THREE.Mesh(merged,list[0].mesh.material);
    for(const {mesh} of list)mesh.removeFromParent();
    parent.add(batch);
  }
}

function heroBatchMaterial(original) {
  const material = original.clone();
  material.color.setHex(0xffffff);
  material.vertexColors = true;
  material.customProgramCacheKey = () => 'eh7-opaque-surface';
  material.onBeforeCompile = shader => {
    const varyings = 'varying vec2 vEgoSurface;\nvarying vec3 vEgoEmissive;\n';
    shader.vertexShader = 'attribute vec2 egoSurface;\nattribute vec3 egoEmissive;\n' + varyings +
      shader.vertexShader.replace('#include <color_vertex>',
        '#include <color_vertex>\nvEgoSurface = egoSurface;\nvEgoEmissive = egoEmissive;');
    shader.fragmentShader = varyings + shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vEgoSurface.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vEgoSurface.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vEgoEmissive;');
  };
  return material;
}

function heroSurfaceGeometry(mesh, matrix) {
  const source = mesh.geometry;
  const positions = source.getAttribute('position');
  const count = positions.count;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions.clone());
  geometry.setAttribute('normal', source.getAttribute('normal').clone());
  geometry.setIndex(source.index?.clone() ?? Array.from({length:count}, (_, i) => i));
  const colors = new Float32Array(count * 3);
  const surface = new Float32Array(count * 2);
  const emissive = new Float32Array(count * 3);
  const material = mesh.material;
  const light = material.emissive.clone().multiplyScalar(material.emissiveIntensity);
  for (let i = 0; i < count; i++) {
    material.color.toArray(colors, i * 3);
    surface[i * 2] = material.roughness;
    surface[i * 2 + 1] = material.metalness;
    light.toArray(emissive, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('egoSurface', new THREE.BufferAttribute(surface, 2));
  geometry.setAttribute('egoEmissive', new THREE.BufferAttribute(emissive, 3));
  return geometry.applyMatrix4(matrix);
}

function batchHeroSurfaces(template) {
  template.updateMatrixWorld(true);
  const scopes = new Map();
  template.traverse(mesh => {
    const material = mesh.material;
    if (!mesh.isMesh || mesh.children.length || mesh.isSkinnedMesh || mesh.isInstancedMesh ||
        !material?.isMeshStandardMaterial || material.transparent || material.alphaTest ||
        material.vertexColors || silverBody(material.name) || lampChannel(material.name) || /^paint(_body)?$/i.test(material.name) ||
        !mesh.geometry.getAttribute('normal') || mesh.geometry.groups.length ||
        Object.keys(mesh.geometry.morphAttributes).length || Object.values(material).some(value => value?.isTexture)) return;
    // The untextured EH7 surfaces differ in base color, metalness, roughness,
    // emissive color and clearcoat. Leave other physical features on their materials.
    if (material.isMeshPhysicalMaterial && (material.anisotropy || material.iridescence ||
        material.sheen || material.transmission || material.dispersion ||
        material.ior !== 1.5 || material.specularIntensity !== 1 ||
        !material.specularColor.equals(new THREE.Color(1, 1, 1)))) return;
    let parent = mesh.parent;
    while (parent !== template && !wheelName.test(parent.name)) parent = parent.parent;
    const matrix = new THREE.Matrix4().copy(parent.matrixWorld).invert().multiply(mesh.matrixWorld);
    if (matrix.determinant() <= 0) return;
    if (!scopes.has(parent)) scopes.set(parent, new Map());
    const groups = scopes.get(parent);
    const coat = material.clearcoat ?? 0;
    const key = [material.type, material.side, material.flatShading, material.fog,
      coat, coat > 0 ? material.clearcoatRoughness : 0].join(':');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({mesh, matrix});
  });

  for (const [parent, groups] of scopes) {
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const pieces = list.map(({mesh, matrix}) => heroSurfaceGeometry(mesh, matrix));
      const merged = mergeGeometries(pieces);
      pieces.forEach(piece => piece.dispose());
      if (!merged) continue;
      const batch = new THREE.Mesh(merged, heroBatchMaterial(list[0].mesh.material));
      list.forEach(({mesh}) => mesh.removeFromParent());
      parent.add(batch);
    }
  }
}

export async function loadVehicleFleet(kinds) {
  const loader = new GLTFLoader();
  const files = [...new Set(kinds.flatMap(kind => [models[kind].near, models[kind].far]).filter(Boolean))];
  const templates = new Map(await Promise.all(files.map(async file => {
    const gltf = await loader.loadAsync(assetUrl('vehicles/' + file + '.glb'));
    batchVehicle(gltf.scene);
    if (file === models.hero.near) {
      finishHero(gltf.scene);
      batchHeroSurfaces(gltf.scene);
    }
    return [file, gltf.scene];
  })));
  const rigs = new WeakMap();
  const plate = kinds.includes('hero') ? egoPlate() : null;
  const heroPaint=new Set();
  const lodTracks=new Map();
  let wet=false,ultra=false;
  function setUltra(enabled){
    ultra=enabled;
    for(const {lod,range,ultraRange} of lodTracks.values())lod.levels[1].distance=ultra?ultraRange:range;
  }
  function finishPaint(mat){
    mat.roughness=wet?.192:.245;
    if(mat.isMeshPhysicalMaterial){
      mat.clearcoat=wet?.95:.78;
      mat.clearcoatRoughness=wet?.092:.14;
    }
  }
  function setWeather(mode){
    wet=mode==='rain';
    heroPaint.forEach(finishPaint);
  }
  const axle = new THREE.Vector3(1, 0, 0);
  const spin = new THREE.Quaternion();

  function create(kind, tint, {equipment=true,detailDistance=68,ultraDetailDistance=detailDistance*3}={}) {
    const spec = models[kind];
    const root = new THREE.Group();
    const rig = {wheels:[], materials:new Map(), lamps:{front:[], rear:[], stop:[], amber:[]}, radius:spec.radius};
    const near = instantiate(templates.get(spec.near), spec, tint, rig);
    if (spec.far) {
      const detail = new THREE.LOD();
      detail.addLevel(near, 0);
      detail.addLevel(instantiate(templates.get(spec.far), spec, tint, rig), ultra?ultraDetailDistance:detailDistance, .12);
      lodTracks.set(root,{lod:detail,range:detailDistance,ultraRange:ultraDetailDistance});
      root.add(detail);
    } else root.add(near);
    if (kind === 'hero') {
      root.add(plate.clone());
      for(const material of rig.materials.values()){
        if(!silverBody(material.name))continue;
        heroPaint.add(material);
        finishPaint(material);
      }
    }
    if (kind === 'van' && equipment) rig.lamps.amber.push(addMaintenanceEquipment(root));
    root.name = 'vehicle-' + kind;
    rigs.set(root, rig);
    return root;
  }

  function update(root, metres, night, braking=false) {
    const rig = rigs.get(root);
    if (!rig) return;
    if (Number.isFinite(metres) && metres !== rig.distance) {
      rig.distance = metres;
      const turn = (metres / rig.radius) % (Math.PI * 2);
      for (const { node, rest, sign } of rig.wheels) {
        node.quaternion.copy(rest).multiply(spin.setFromAxisAngle(axle, sign * turn));
      }
    }
    if (rig.night === night && rig.braking === braking) return;
    rig.night = night;
    // Approximate cool sky fill as the daytime environment fades.
    if (rig.silver) rig.silver.emissive.copy(rig.silver.color).multiplyScalar(.048 * night);
    rig.braking = braking;
    for (const lamp of rig.lamps.front) lamp.emissiveIntensity = .12 + night * 3.1;
    for (const lamp of rig.lamps.rear) lamp.emissiveIntensity = braking ? 3.6 : .09 + night * 1.12;
    for (const lamp of rig.lamps.stop) lamp.emissiveIntensity = braking ? 4.4 : 0;
    for (const lamp of rig.lamps.amber) lamp.emissiveIntensity = .75 + night * 1.6;
  }

  function release(root) {
    const rig = rigs.get(root);
    if (!rig) return;
    lodTracks.delete(root);
    root.removeFromParent();
    for (const material of rig.materials.values()) {
      heroPaint.delete(material);
      material.dispose();
    }
    // The extra roof light belongs to this van. Other fittings share static materials.
    root.getObjectByName('maintenance-beacon')?.material.dispose();
    rigs.delete(root);
  }
  return {create, update, release, setWeather,setUltra};
}

