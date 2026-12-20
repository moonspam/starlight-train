import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { modelWorldMatrix, positionLocal, smoothstep, vec4 } from 'three/tsl';

/** 한 뿌리에서 비스듬히 갈라지는 두 겹. 카메라가 돌아도 방향이 바뀌지 않는다. */
export function tuft(width: number, height: number) {
  const layers = [0, 1].map(i => {
    const h = height * (i ? .86 : 1);
    const plane = new THREE.PlaneGeometry(width, h, 2, 1);
    const p = plane.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const x = p.getX(j), y = p.getY(j) + h / 2;
      p.setXYZ(j, x * (y ? 1 : .72), y, (x === 0 ? -.08 : .09) * width + y * .14);
    }
    plane.computeVertexNormals();
    return plane.rotateY(i * 1.43);
  });
  const geometry = mergeGeometries(layers);
  layers.forEach(layer => layer.dispose());
  return geometry;
}

/** 반복 타일이 교체되기 전에 식생을 지면에 묻는다. 열차와 함께 움직이는 좌표계 기준. */
export function standDensity(tile: number, edge: number) {
  const p = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz;
  return smoothstep(tile * .52, tile - 2, p.z.abs()).oneMinus()
    .mul(smoothstep(edge * .55, edge, p.x.abs()).oneMinus());
}
