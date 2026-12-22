import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

function reflectiveFilm() {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ead94b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#202b29';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 132px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('公路', 190, 96);
  ctx.fillText('养护', 578, 96);
  ctx.fillRect(0, 178, canvas.width, 5);

  // Mirror the two pieces of retroreflective film across the rear door seam.
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(384, 184);
    ctx.scale(side, 1);
    ctx.beginPath();
    ctx.rect(0, 0, 384, 116);
    ctx.clip();
    ctx.fillStyle = '#c83b29';
    for (let x = -120; x < 500; x += 105) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 53, 0);
      ctx.lineTo(x + 169, 116);
      ctx.lineTo(x + 116, 116);
      ctx.fill();
    }
    ctx.restore();
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function rearDecalGeometry() {
  const positions = [], uvs = [], indices = [];
  // Sampled on the rear exterior of the high-roof van, with the vehicle facing -Z.
  const rows = [
    { y: 1.45, center: 2.9311, mid: 2.9257, outer: 2.9241 },
    { y: 1.65, center: 2.9290, mid: 2.9235, outer: 2.9222 },
    { y: 1.83, center: 2.9264, mid: 2.9209, outer: 2.9200 },
    { y: 2.02, center: 2.9217, mid: 2.9161, outer: 2.9160 }
  ];
  for (const side of [-1, 1]) {
    const start = positions.length / 3;
    const columns = side < 0 ? [-.74, -.46, -.025] : [.025, .46, .74];
    rows.forEach((row, i) => {
      columns.forEach((x, j) => {
        const z = Math.abs(x) < .1 ? row.center : Math.abs(x) > .5 ? row.outer : row.mid;
        positions.push(x, row.y, z + .004);
        uvs.push((x + .74) / 1.48, (row.y - 1.45) / .57);
        if (i && j) {
          const k = start + i * columns.length + j;
          indices.push(k - 4, k - 3, k, k - 4, k, k - 1);
        }
      });
    });
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

let assets;
function equipmentAssets() {
  if (!assets) assets = {
    foot: new T.BoxGeometry(.13, .076, .22),
    base: new RoundedBoxGeometry(1.19, .049, .255, 2, .02),
    lens: new RoundedBoxGeometry(.54, .096, .225, 3, .038),
    center: new RoundedBoxGeometry(.115, .099, .225, 2, .018),
    hardware: new T.MeshStandardMaterial({ color: 0x253139, roughness: .54, metalness: .48 }),
    decal: rearDecalGeometry(),
    film: new T.MeshStandardMaterial({ map: reflectiveFilm(), roughness: .48, metalness: .08 })
  };
  return assets;
}

/** Adds fittings in vehicle space. The returned material controls both amber lenses. */
export function addMaintenanceEquipment(root) {
  const existing = root.getObjectByName('maintenance-beacon');
  if (existing) return existing.material;
  const parts = equipmentAssets();
  const amber = new T.MeshStandardMaterial({
    color: 0xffa11d, emissive: 0xff8b0b, emissiveIntensity: .48, roughness: .22, metalness: .15
  });
  function mount(geometry, material, x, y, z) {
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  }
  for (const side of [-1, 1]) {
    mount(parts.foot, parts.hardware, side * .425, 2.533, -.40);
    const lens = mount(parts.lens, amber, side * .315, 2.632, -.40);
    if (side < 0) lens.name = 'maintenance-beacon';
  }
  mount(parts.base, parts.hardware, 0, 2.575, -.40);
  mount(parts.center, parts.hardware, 0, 2.63, -.40);
  mount(parts.decal, parts.film, 0, 0, 0);
  return amber;
}
