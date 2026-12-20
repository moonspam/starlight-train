// glb 로더 (Draco).
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
// three r187 DRACOLoader는 기본 디코더 경로를 new URL(..., import.meta.url)로 잡아 Vite가 dev·배포 모두에서 처리한다
// (공개 API만 사용. setDecoderPath는 해시 붙은 배포 파일명과 맞지 않아 쓰지 않는다).
let draco = new DRACOLoader();
export const gltfLoader = new GLTFLoader().setDRACOLoader(draco);
// Draco 디코더 워커는 객실·역이 함께 쓴다. 마지막 사용자가 dispose하면 워커를 끝내고 새 로더로 바꿔 둔다
// (dispose한 DRACOLoader는 워커 소스 URL이 해제돼 다시 쓸 수 없다).
let dracoUsers = 0;
export function useDraco() { dracoUsers++; }
export function releaseDraco() {
  if (--dracoUsers > 0) return;
  dracoUsers = 0;
  draco.dispose();
  draco = new DRACOLoader();
  gltfLoader.setDRACOLoader(draco);
}

/** 트리 안의 지오메트리·재질을 한 번씩만 해제한다 (공유 재질 중복 dispose 방지). 텍스처는 소유자가 따로 해제. */
export function disposeTree(root: THREE.Object3D) {
  const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) geos.add(m.geometry);
    const mm = m.material;
    if (mm) for (const x of Array.isArray(mm) ? mm : [mm]) mats.add(x);
  });
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
}

export async function loadTexture(url: string, color = true, owned?: Set<THREE.Texture>) {
  const t = await new THREE.TextureLoader().loadAsync(url);
  owned?.add(t);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** src/scene/tex/*.webp (blender/convert_textures.py 결과). 아직 없는 파일은 undefined. */
const TEX = import.meta.glob('./tex/*.webp', { eager: true, import: 'default', query: '?url' }) as Record<string, string>;
let compactTextures = false;
export function setCompactTextures(compact: boolean) {
  compactTextures = compact;
}

export function texUrl(name: string): string | undefined {
  const compact = compactTextures ? TEX[`./tex/${name}-compact.webp`] : undefined;
  return compact ?? TEX[`./tex/${name}.webp`];
}

/** glb 노드 중 이름이 prefix로 시작하는 빈 오브젝트 → 램프 목록 */
export function lampsOf(root: THREE.Object3D, prefix = 'L_') {
  const out: { pos: THREE.Vector3; range: number; power: number }[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (o.name.startsWith(prefix)) out.push({ pos: o.getWorldPosition(new THREE.Vector3()), ...(o.userData as { range: number; power: number }) });
  });
  return out;
}

// AO and roughness are sampled exclusively through .r. On compact devices
// unpack in strips to avoid a second full RGBA canvas during station loading.
export async function loadScalarMap(url: string, owned: Set<THREE.Texture>, flipY: boolean): Promise<THREE.Texture> {
  const source = await loadTexture(url,false,owned);
  source.flipY = flipY;
  if (!compactTextures || typeof document === 'undefined') return source;
  const image = source.image as HTMLImageElement;
  const { width, height } = image;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.min(128,height);
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  if (!ctx) return source;
  const pixels = new Uint8Array(width*height);
  for (let y=0;y<height;y+=canvas.height) {
    const rows = Math.min(canvas.height,height-y);
    ctx.drawImage(image,0,y,width,rows,0,0,width,rows);
    const {data} = ctx.getImageData(0,0,width,rows);
    for (let row=0;row<rows;row++) {
      const dest = (flipY ? height-1-y-row : y+row)*width;
      for (let x=0;x<width;x++) pixels[dest+x] = data[(row*width+x)*4];
    }
  }
  canvas.width = canvas.height = 0;
  const map = new THREE.DataTexture(pixels,width,height,THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = source.anisotropy;
  map.needsUpdate = true;
  owned.delete(source);
  source.dispose();
  owned.add(map);
  return map;
}
