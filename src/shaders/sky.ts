// 하늘 돔 (TSL). 해 고도로 낮·노을·밤 색을 잇고, 해·달(위상)·별·은하수·손그림풍 구름·안개를 그린다.
import * as THREE from 'three/webgpu';
import {
  Fn, If, asin, atan, cameraPosition, clamp, cos, cross, dot, texture, uv, exp, float, floor, fract, hash, length, max, mix, mx_fractal_noise_float, mx_noise_float, normalize,
  positionLocal, positionWorld, pow, sin, smoothstep, sqrt, step, time, vec2, vec3,
} from 'three/tsl';
import { U } from './env';

type N = THREE.Node<'vec3'>;
type F = THREE.Node<'float'>;

// 은하수가 남쪽(큰 창 쪽, -z) 하늘을 비스듬히 가로지르게 둔다
const MW_N = (() => {
  const a = new THREE.Vector3(0.3, 0.06, -0.95).normalize();
  const b = new THREE.Vector3(-0.25, 0.55, -0.8).normalize();
  return a.cross(b).normalize();
})();

/** 방향 d에서 별 한 겹: 3D 격자 칸마다 hash로 별 하나 */
function stars(d: N, scale: number, density: F, size: number): F {
  const p = d.mul(scale);
  const cell = floor(p);
  const seed = dot(cell.add(1000), vec3(1, 57, 113)); // hash()는 음수 seed를 0으로 자른다
  const h = hash(seed);
  const o = vec3(hash(seed.add(1.7)), hash(seed.add(3.1)), hash(seed.add(5.3)));
  const dist = length(fract(p).sub(o));
  const tw = sin(time.mul(2.3).add(h.mul(90))).mul(0.25).add(0.75);
  return smoothstep(size, 0, dist).mul(step(float(1).sub(density), h)).mul(tw).mul(hash(seed.add(9.1)).mul(0.7).add(0.5));
}

/** 하늘 돔에 입히는 그림: 밤하늘 파노라마와 낮 구름 */
export interface SkyTextures { night?: THREE.Texture; clouds?: THREE.Texture }
/** 밤하늘 그림을 돌려 은하수 아치를 남쪽(큰 창·테라스 쪽)에 둔다 (0..1 = 한 바퀴) */
const NIGHT_U = 0.25; // 그림 가운데(은하수 꼭대기)가 남쪽(-z, 테라스 정면)에, 양 끝 줄기는 동·서(부스 창)에 오게

const AURORA_STYLES = [
  { grain: .36, height: .105, haze: .029, edge: .94 },
  { grain: .84, height: .086, haze: .016, edge: 1.16 },
  { grain: .22, height: .145, haze: .069, edge: .68 },
];
const auroraStyle = AURORA_STYLES[Number(new URLSearchParams(globalThis.location?.search).get('aurora')) - 1] ?? AURORA_STYLES[0];

function ribbon(x: F, altitude: F, north: F, t: F, back: boolean, low: boolean): N {
  const { grain, height, haze, edge } = auroraStyle;
  const phase = back ? 5.7 : 1.3;
  const flow = x.add(t.mul(back ? -.16 : .11)).add(phase);
  const bend = mx_noise_float(vec3(flow.mul(1.5), t.mul(.28), phase));
  const folded = flow.add(bend.mul(.57));
  const meander = mx_fractal_noise_float(vec3(folded.mul(2.4), t.mul(.36), phase), low ? 2 : 3, 2, .55);
  const base = mix(.085, .17, north).add(back ? .10 : 0).add(meander.mul(back ? .15 : .19));
  const y = altitude.sub(max(base, .027));
  const up = max(y, 0);
  const below = max(y.negate(), 0);
  const warp = folded.add(up.mul(.32)).add(t.mul(.38));
  const grainNoise = mx_fractal_noise_float(vec3(warp.mul(back ? 29 : 43), up.mul(2.2), phase), low ? 1 : 2, 2, .56);
  const filaments = mix(float(1), smoothstep(-.55, .72, grainNoise).mul(1.18).add(.24),
    exp(up.mul(-6)).mul(grain));
  const pulse = smoothstep(.16, .71, mx_noise_float(vec3(flow.mul(4).sub(t.mul(.8)), phase, t.mul(.18))));
  const light = pulse.mul(.58).add(.58);

  const lower = exp(below.mul(-170));
  const rim = exp(up.mul(-92)).mul(lower).mul(edge).mul(light);
  const veil = exp(up.div(-height)).mul(lower).mul(filaments).mul(light).mul(.39);
  const green = mix(vec3(.024, .71, .32), vec3(.52, .19, .48), smoothstep(.045, .19, up));
  const glow = exp(y.abs().mul(-7)).mul(haze).mul(light);
  return vec3(.35, 1.03, .58).mul(rim)
    .add(green.mul(veil)).add(vec3(.06, .44, .28).mul(glow));
}

function aurora(d: N, low: boolean): N {
  return Fn(() => {
    const light = vec3(0).toVar();
    If(U.aurora.greaterThan(0), () => {
      const x = atan(d.x, d.z);
      const north = smoothstep(0, .85, d.z);
      const t = U.auroraTime.mul(.028);
      const front = ribbon(x, d.y, north, t, false, low);
      const layers = low ? front : front.add(ribbon(x, d.y, north, t, true, low).mul(.45));
      // The last traces reach the diagonally rearward view from the default seat.
      const spread = smoothstep(-.72, -.12, d.z).mul(mix(.62, 1, north));
      light.assign(layers.mul(spread).mul(U.aurora));
    });
    return light;
  })();
}

function skyColor(d: N, low = false, tex: SkyTextures = {}, suv?: THREE.Node<'vec2'>): N {
  const up = max(d.y, 0);
  const night = float(1).sub(U.day);
  let col: N = mix(U.horizon, U.zenith, pow(up, 0.45));

  // 은하수: 띠 + 얼룩 + 어두운 먼지 줄기
  const x = dot(d, vec3(MW_N.x, MW_N.y, MW_N.z));
  const core = exp(x.div(0.075).pow(2).negate());
  const dust = mx_fractal_noise_float(d.mul(5), low ? 2 : 4, 2, 0.55).mul(0.5).add(0.5);
  const lane = low ? float(0) : smoothstep(0.55, 0.75, mx_fractal_noise_float(d.mul(13), 3, 2, 0.5).mul(0.5).add(0.5)).mul(exp(x.div(0.03).pow(2).negate()));
  const mw = core.mul(dust.mul(dust).mul(1.4).add(0.05)).mul(float(1).sub(lane.mul(0.85)));
  const mwCol = mix(vec3(0.38, 0.25, 0.7), vec3(0.9, 0.85, 1.0), core.mul(dust).pow(2));
  const big = stars(d, 90, core.mul(0.2).add(0.06), 0.18).mul(2.6).add(stars(d, 35, float(0.06), 0.1).mul(4));
  const starAmt = low ? big : big.add(stars(d, 220, core.mul(0.45).add(0.12), 0.3).mul(1.6)); // low: 별 겹 3 → 2

  // 달 (위상), 해
  const md = U.moonDir;
  const right = normalize(cross(md, vec3(0, 1, 0.0001)));
  const upv = cross(right, md);
  const R = 0.04;
  const mx = dot(d, right).div(R), my = dot(d, upv).div(R);
  const rr = mx.mul(mx).add(my.mul(my));
  const facing = step(0, dot(d, md));
  const disc = smoothstep(1.0, 0.92, rr).mul(facing);
  const nz = sqrt(max(float(1).sub(rr), 0));
  const ph = U.moonPhase.mul(Math.PI * 2);
  const lit = smoothstep(-0.06, 0.06, mx.mul(sin(ph)).add(nz.mul(cos(ph).negate())));
  const moon = vec3(1.0, 0.95, 0.78).mul(lit.mul(2.2).add(0.04)).mul(disc);
  const mGlow = pow(max(dot(d, md), 0), 180).mul(0.35).mul(U.moonIllum).mul(facing);
  const sd = dot(d, U.sunDir);
  const sun = vec3(1.0, 0.9, 0.7).mul(smoothstep(0.9993, 0.9997, sd).mul(6).add(pow(max(sd, 0), 60).mul(0.5)))
    .add(vec3(1.0, 0.55, 0.3).mul(pow(max(sd, 0), 6).mul(U.dusk).mul(0.5)));

  const clear = float(1).sub(U.cloud.mul(0.85));
  // 구 안쪽에서 보면 uv.x가 거꾸로라 뒤집는다. v: 0.5 = 수평선, 1 = 천정
  const su = suv ? float(1).sub(suv.x).add(NIGHT_U) : float(0);
  if (tex.night && suv) {
    // design 밤하늘(은하수) + 반짝이는 별 한 겹만 절차적으로
    // design 은하수는 높이(40~70°) 있어 창·테라스(0~30°)에서 안 보인다 → 제곱근으로 아래로 끌어내린다 (줄기가 15~25°)
    const sv = clamp(suv.y.sub(0.5).mul(2), 0, 1).sqrt();
    // 그림의 왼쪽 끝과 오른쪽 끝이 서로 이어지지 않아, 한 바퀴가 만나는 곳에 세로선이 섰다 (양쪽 별과 밝기가 다름).
    // 이음매 양옆 6%에서 좌우를 뒤집은 그림과 반씩 섞는다 → 어느 쪽에서 다가가도 같은 색으로 만난다.
    // 뒤집은 좌표는 -su로 쓴다 (fract로 접으면 그 자리에서 밉맵이 튀어 다시 선이 생긴다)
    const edge = fract(su);
    const joined = smoothstep(0, 0.06, edge).mul(smoothstep(0, 0.06, edge.oneMinus()));
    const here = texture(tex.night, vec2(su, sv)).rgb, across = texture(tex.night, vec2(su.negate(), sv)).rgb;
    const nightTex = mix(here.add(across).mul(0.5), here, joined).mul(1.15);
    col = mix(col, nightTex, night.mul(clear).mul(smoothstep(-0.01, 0.03, d.y)));
    col = col.add(vec3(0.85, 0.9, 1.0).mul(stars(d, 90, float(0.03), 0.16).mul(1.6)).mul(night).mul(clear).mul(smoothstep(0.0, 0.12, up)));
  } else {
    col = col.add(mwCol.mul(mw).mul(0.6).add(vec3(0.85, 0.9, 1.0).mul(starAmt)).mul(night).mul(clear).mul(smoothstep(0.0, 0.12, up)));
  }
  const moonVisibility = smoothstep(.22, .65, U.cloud).oneMinus().mul(U.veil.oneMinus());
  col = col.add(moon.add(vec3(0.6, 0.65, 0.9).mul(mGlow)).mul(night.mul(0.85).add(0.15)).mul(moonVisibility));
  col = col.add(aurora(d, low));
  col = col.add(sun.mul(smoothstep(-0.02, 0.02, d.y)));

  // 손그림풍 구름: 평면 투영 fbm, 경계를 또렷하게 (2톤)
  // 큰 뭉게구름: 낮은 주파수 + 도메인 왜곡으로 덩어리지게
  const pc0 = d.xz.div(d.y.add(0.14)).mul(0.3).add(vec2(U.drift.mul(0.001), time.mul(0.003)));
  const warp = mx_fractal_noise_float(vec3(pc0.x.mul(0.7), pc0.y.mul(0.7), 3.1), 2, 2, 0.5).mul(0.35);
  const pc = pc0.add(warp);
  const n = mx_fractal_noise_float(vec3(pc.x, pc.y, time.mul(0.004)), low ? 3 : 5, 2, 0.5).mul(0.5).add(0.5);
  const th = float(0.78).sub(U.cloud.mul(0.62));
  let mask = smoothstep(th, th.add(mix(float(0.05), float(0.015), U.day)), n).mul(smoothstep(0.0, 0.12, d.y)); // 낮엔 가장자리 또렷
  if (tex.clouds) mask = mask.mul(smoothstep(0.42, 0.7, U.cloud)); // design 구름이 있으면 절차 구름은 흐린·비 날에만
  const inner = smoothstep(th.add(0.05), th.add(0.11), n);
  // 낮: 해 쪽 윗면은 흰색, 아랫면은 푸른 회색 그늘 (2톤)
  const cLit = smoothstep(-0.2, 0.6, dot(normalize(vec3(d.x, d.y.add(0.25), d.z)), U.sunDir)).mul(0.4).add(inner.mul(0.6));
  const cDay = mix(vec3(0.58, 0.67, 0.84), vec3(1.0, 1.0, 0.98), smoothstep(0.35, 0.55, cLit));
  const rimC = smoothstep(th.add(0.05), th, n.sub(0.02)).mul(mask); // 구름 가장자리만 달빛에 밝게
  const cNight = mix(vec3(0.06, 0.08, 0.19), vec3(0.05, 0.07, 0.16), inner).add(vec3(0.06, 0.07, 0.13).mul(rimC));
  let cloudCol: N = mix(cNight, cDay, U.day).mul(float(1).sub(U.rain.mul(0.4)));
  col = mix(col, U.horizon, U.rain.mul(0.6));
  cloudCol = mix(cloudCol, vec3(1.0, 0.62, 0.45).mul(inner.mul(0.6).add(0.5)), U.dusk.mul(0.6));
  cloudCol = mix(cloudCol, U.horizon.mul(0.9), U.rain.mul(0.75)); // 비구름은 짙은 푸른 회색 (하얗게 날지 않게)
  col = mix(col, cloudCol, mask.mul(0.95));

  if (tex.clouds && suv) {
    // design 낮 뭉게구름: 하늘 둘레를 도는 띠 (고도 약 3°~36°), 바람에 따라 흘러간다.
    // 그림 양끝(19%·82% 바깥)은 세로로 곧게 흐려져 있어, 그대로 반복하면 구름이 직선으로 끊긴다.
    // 안쪽만 쓰고 끝에서 그림을 뒤집어 접는다 → 구름이 끊기지 않고 한 바퀴 이어진다 (하늘 한 바퀴에 접힌 그림 두 벌).
    // 접은 값은 접는 자리에서도 이어지므로 밉맵이 튀지 않는다
    const alt = asin(clamp(d.y, -1, 1));
    const cv = alt.sub(0.06).div(0.57);
    const turn = su.mul(2).add(U.drift.mul(0.0004).add(time.mul(0.0012)));
    const cu = turn.fract().mul(2).sub(1).abs().mul(0.63).add(0.19);
    const c = texture(tex.clouds, vec2(cu, cv));
    let cc: N = mix(c.rgb, c.rgb.mul(vec3(1.0, 0.68, 0.55)).add(vec3(0.15, 0.05, 0.05)), U.dusk.mul(0.6));
    cc = cc.mul(float(1).sub(U.rain.mul(0.45)));
    // 그림의 맨 윗줄·아랫줄까지 구름이 닿아 있다 → 띠의 위아래 끝에서 곧게 잘리지 않게 옅어지며 끝난다
    const band = smoothstep(0, 0.05, cv).mul(smoothstep(1, 0.93, cv));
    const vis = band.mul(smoothstep(0.05, 0.5, U.day.add(U.dusk.mul(0.5)))).mul(float(1).sub(U.rain));
    col = mix(col, cc, c.a.mul(vis));
  }
  // 안개: 지평선 쪽부터 덮는다. 지평선 아래는 지평선 색.
  col = mix(col, U.horizon, U.fog.mul(float(1).sub(smoothstep(0.0, 0.35, up))).mul(0.9));
  // 안개 날씨(veil): 하늘까지 뿌옇다. 머리 위로 갈수록 해·구름·별이 아주 옅게 비친다
  col = mix(col, U.horizon, U.veil.mul(float(0.98).sub(smoothstep(0.1, 0.9, up).mul(0.3))));
  return mix(U.horizon.mul(0.85), col, smoothstep(-0.02, 0.0, d.y));
}

export function skyMaterial(quality: 'low' | 'medium' | 'high' = 'high', tex: SkyTextures = {}) {
  for (const image of [tex.night, tex.clouds]) {
    if (image) image.wrapT = THREE.ClampToEdgeWrapping;
  }
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  m.colorNode = skyColor(normalize(positionLocal), quality === 'low', tex, uv());
  return m;
}

/** 바깥 물체에 거리 안개 (지평선 색으로 사라진다) */
export function outdoorFog(col: N, base = 0.00045): N {
  const dist = length(positionWorld.sub(cameraPosition));
  const f = float(1).sub(exp(dist.mul(U.fog.mul(0.006).add(base)).negate()));
  return mix(col, U.horizon, clamp(f, 0, 1));
}

