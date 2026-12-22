import * as THREE from 'three';

// Fictional plates for the demo ego vehicle. Poses follow the EH7 rear recess and front plate base.
export function egoPlate() {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 140;
  const ctx = canvas.getContext('2d');
  const film = ctx.createLinearGradient(0, 0, 0, 140);
  film.addColorStop(0, '#e9f2db');
  film.addColorStop(1, '#72ba71');
  ctx.fillStyle = film;
  ctx.fillRect(0, 0, 480, 140);
  ctx.strokeStyle = '#446e4f';
  ctx.lineWidth = 3;
  ctx.strokeRect(5, 5, 470, 130);
  ctx.fillStyle = '#182c20';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 76px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillText('冀F·DG0018', 240, 75, 441);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const geometry = new THREE.PlaneGeometry(.48,.14);
  const material = new THREE.MeshStandardMaterial({map:texture, roughness:.52, metalness:.12});
  const rear = new THREE.Mesh(geometry, material);
  rear.position.set(0, .474, 2.45488);
  rear.rotation.x = .31741;
  // The front plate faces -Z on the piano-black base in the lower grille.
  const front = new THREE.Mesh(geometry, material);
  front.position.set(0, .493, -2.48638);
  front.rotation.set(-.02177, Math.PI, 0);
  const plates = new THREE.Group();
  plates.add(rear, front);
  return plates;
}
