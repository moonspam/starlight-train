import * as THREE from 'three/webgpu';

type Doorway = { half: number; y: readonly [number, number]; z: readonly [number, number] };

/**
 * 벽 전체 폭으로 한 덩어리인 띠(허리 몰딩, 걸레받이, 바깥 금색 띠)는 문이 열려도 문간을 가로지른다.
 * 양쪽 문설주(x = ±half)를 모두 넘는 삼각형만 문설주 자리에서 잘라, 가운데 토막을 새 메시로 돌려준다 (없으면 null).
 * 받은 쪽이 토막을 문짝에 붙이면, 닫혔을 때는 전과 똑같고 열리면 문과 함께 비킨다. 좌표는 모두 월드 기준이다.
 */
export function splitAcrossDoor(mesh: THREE.Mesh, door: Doorway): THREE.Mesh | null {
  const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
  const names = Object.keys(source.attributes);
  const sizes = names.map(name => source.attributes[name].itemSize);
  const width = sizes.reduce((sum, size) => sum + size, 0);
  const world = new THREE.Vector3();
  // 꼭짓점 하나 = 모든 속성을 이어 붙인 것 + 월드 좌표 (자를 자리를 재는 데 쓴다. 속성과 함께 선형으로 섞인다)
  const vertex = (i: number) => {
    const v: number[] = [];
    names.forEach((name, n) => { for (let c = 0; c < sizes[n]; c++) v.push(source.attributes[name].getComponent(i, c)); });
    world.fromBufferAttribute(source.attributes.position, i).applyMatrix4(mesh.matrixWorld);
    v.push(world.x, world.y, world.z);
    return v;
  };
  /** 다각형에서 side * (x - at) >= 0 인 쪽만 남긴다 */
  const clip = (polygon: number[][], at: number, side: number) => {
    const out: number[][] = [];
    polygon.forEach((a, i) => {
      const b = polygon[(i + 1) % polygon.length];
      const da = side * (a[width] - at), db = side * (b[width] - at);
      if (da >= 0) out.push(a);
      if (da * db < 0) out.push(a.map((value, k) => value + (b[k] - value) * da / (da - db)));
    });
    return out;
  };
  const keep: number[] = [], cut: number[] = [];
  const emit = (into: number[], polygon: number[][]) => {
    for (let i = 1; i + 1 < polygon.length; i++) for (const v of [polygon[0], polygon[i], polygon[i + 1]]) for (let k = 0; k < width; k++) into.push(v[k]);
  };
  const count = source.attributes.position.count;
  for (let i = 0; i < count; i += 3) {
    const triangle = [vertex(i), vertex(i + 1), vertex(i + 2)];
    const xs = triangle.map(v => v[width]);
    const spans = Math.min(...xs) < -door.half - 1e-3 && Math.max(...xs) > door.half + 1e-3
      && triangle.every(v => v[width + 1] >= door.y[0] && v[width + 1] <= door.y[1] && v[width + 2] >= door.z[0] && v[width + 2] <= door.z[1]);
    if (!spans) { emit(keep, triangle); continue; }
    emit(keep, clip(triangle, -door.half, -1));
    emit(keep, clip(triangle, door.half, 1));
    emit(cut, clip(clip(triangle, -door.half, 1), door.half, -1));
  }
  if (source !== mesh.geometry) source.dispose();
  if (!cut.length) return null;
  const build = (data: number[]) => {
    const geometry = new THREE.BufferGeometry();
    let offset = 0;
    names.forEach((name, n) => {
      const array = new Float32Array(data.length / width * sizes[n]);
      for (let i = 0, j = 0; i < data.length; i += width) for (let c = 0; c < sizes[n]; c++) array[j++] = data[i + offset + c];
      geometry.setAttribute(name, new THREE.BufferAttribute(array, sizes[n]));
      offset += sizes[n];
    });
    return geometry;
  };
  mesh.geometry.dispose();
  mesh.geometry = build(keep);
  const piece = new THREE.Mesh(build(cut), mesh.material);
  piece.name = `${mesh.name}_door`;
  piece.layers.mask = mesh.layers.mask;
  piece.renderOrder = mesh.renderOrder;
  mesh.matrix.decompose(piece.position, piece.quaternion, piece.scale);
  mesh.parent?.add(piece);
  return piece;
}
