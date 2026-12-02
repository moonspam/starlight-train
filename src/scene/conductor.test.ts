import { expect, test } from 'vitest';
import { planVisit, poseAt, VISIT_AT } from './conductor';

// 자리 여덟의 x·z (blender/build_cabin.py의 SEATS)
const SEATS = [[-1.02, 0.74], [-0.6, 0.74], [-1.02, -0.74], [-0.6, -0.74], [1.02, 0.74], [0.6, 0.74], [1.02, -0.74], [0.6, -0.74]].map(([x, z]) => ({ x, z }));
const ARMREST = { x: [0.355, 0.435], z: 0.5, y: 0.72 };
const HALF = 0.1; // 몸통 반폭

const cases: [string, number, number[]][] = [
  ...SEATS.map((_, mine): [string, number, number[]] => [`alone in seat ${mine}`, mine, []]),
  ['with a friend across', 0, [2]], ['with a friend behind the aisle', 3, [4]], ['in a full cabin', 0, [1, 2, 3, 4, 5, 6, 7]],
  ['with friends on both sides of my row', 1, [0, 4, 5]], ['from a back window seat in a full cabin', 6, [0, 1, 2, 3, 4, 5, 7]],
];

test.each(cases)('walks the aisle without jumping, clears the armrests and leaves: %s', (_, mine, friends) => {
  const { steps } = planVisit(SEATS, mine, friends);
  const end = steps.at(-1)!.end;
  let last = poseAt(steps, 0)!;
  const door = last.z;
  expect([last.x, last.y]).toEqual([0, 0]);
  for (let t = 0.02; t < end; t += 0.02) {
    const at = poseAt(steps, t)!;
    expect(Math.hypot(at.x - last.x, at.y - last.y, at.z - last.z)).toBeLessThan(0.08); // 한 프레임에 순간 이동하지 않는다
    const turned = Math.atan2(Math.sin(at.yaw - last.yaw), Math.cos(at.yaw - last.yaw));
    expect(Math.abs(turned)).toBeLessThan(0.1); // 몸도 한 번에 돌지 않는다
    const x = Math.abs(at.x);
    if (x > ARMREST.x[0] && x < ARMREST.x[1] && at.y < ARMREST.y - 0.05) expect(Math.abs(at.z) + HALF).toBeLessThan(ARMREST.z + 0.05);
    if (x <= 0.3 && !at.step.kind.startsWith('hop')) expect(at.y).toBe(0); // 통로에서는 바닥을 걷는다
    if (at.y > 0.4 && !at.step.kind.startsWith('hop')) {
      // 방석 위: 등받이(z 0.89)까지 0.24m, 팔걸이 안쪽 면(x 0.43)에서 0.3m 넘게 (blender/build_conductor.py의 꼬리 확인이 이 거리를 쓴다)
      expect(0.89 - Math.abs(at.z)).toBeCloseTo(0.24);
      expect(x - 0.43).toBeGreaterThan(0.3);
      // 몸이 방석보다 길다 → 서 있는 동안에는 방석과 거의 나란하고, 앉으면서 돌아본다
      if (at.step.kind === 'walk' || at.step.kind === 'turn') expect(Math.abs(Math.cos(at.yaw))).toBeLessThan(0.5);
    }
    // 코끝(0.45m)이 벽과 문(z ±3, x ±1.5)을 뚫지 않는다
    expect(Math.abs(at.z) + 0.45).toBeLessThan(2.95);
    expect(x + 0.45).toBeLessThan(1.5);
    last = at;
  }
  expect([last.x, last.y]).toEqual([0, 0]);
  expect(last.z).toBe(door); // 들어온 앞문으로 나간다
  expect(poseAt(steps, end)).toBeUndefined();
  expect(VISIT_AT + end).toBeLessThan(400); // 다음 구름(400초) 전에 끝난다
});

test('sits across from a lone passenger, and only passes through when friends are aboard', () => {
  const alone = planVisit(SEATS, 0, []);
  expect(alone.perch).toBe(2);
  expect(alone.steps.filter((step) => step.kind === 'stamp')).toHaveLength(1);
  const sitting = alone.steps.find((step) => step.kind === 'sit')!;
  expect(sitting.to).toEqual({ x: -1.02, y: 0.45, z: -0.65 });

  const together = planVisit(SEATS, 0, [2, 4]);
  expect(together.perch).toBeUndefined();
  expect(together.steps.some((step) => step.kind === 'sit' || step.kind.startsWith('hop'))).toBe(false);
  // 앞줄의 왼쪽(나)과 오른쪽, 뒷줄의 왼쪽: 사람이 있는 줄과 쪽마다 한 번
  expect(together.steps.filter((step) => step.kind === 'stamp').map((step) => +step.to.z.toFixed(2))).toEqual([0.29, 0.29, -0.29]);
});

const rowOf = (seat: number) => SEATS[seat].z, sideOf = (seat: number) => Math.sign(SEATS[seat].x);
/** 그 걸음에서 몸이 향한 쪽 (-1 왼쪽, 1 오른쪽). 앞은 -z다 */
const facing = (yaw: number) => Math.sign(-Math.sin(yaw));
// 함께 탄 자리들: 두 사람의 모든 짝(좌우 창가·통로, 앞뒤 줄), 같은 줄에 여럿, 만석
const groups: number[][] = [[0, 1], [0, 1, 4, 5], [0, 1, 2, 3], [0, 3, 5, 6], [0, 1, 2, 3, 4, 5, 6, 7]];
for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) groups.push([a, b]);

test('with friends, stops ahead of each occupied row, looks at each occupied side once, and is the same on every screen', () => {
  for (const group of groups) {
    const plans = group.map((mine) => planVisit(SEATS, mine, group.filter((seat) => seat !== mine)));
    const stamps = plans[0].steps.filter((step) => step.kind === 'stamp');
    // 사람이 있는 (줄, 쪽)마다 한 번: 앞줄부터, 왼쪽 먼저
    const wanted = [0.74, -0.74].flatMap((row) => [-1, 1].filter((side) => group.some((seat) => rowOf(seat) === row && sideOf(seat) === side)).map((side) => [row, side]));
    expect(stamps.map((step) => [step.to.z > 0 ? 0.74 : -0.74, facing(step.yaw[1])])).toEqual(wanted);
    for (const step of stamps) {
      // 통로 한가운데, 그 줄에서 탁자 쪽으로 0.45m 나온 자리 (승객의 무릎 앞이라 팔걸이에 가리지 않는다)
      expect(step.to.x).toBe(0);
      expect(Math.abs(step.to.z)).toBeCloseTo(0.29);
      expect(step.from).toEqual(step.to);
      // 그 줄, 그쪽에서 통로에 가장 가까이 앉은 사람을 똑바로 본다
      const row = step.to.z > 0 ? 0.74 : -0.74;
      const [near] = group.filter((seat) => rowOf(seat) === row && sideOf(seat) === facing(step.yaw[1])).sort((a, b) => Math.abs(SEATS[a].x) - Math.abs(SEATS[b].x));
      expect(step.yaw[1]).toBeCloseTo(Math.atan2(-SEATS[near].x, -(SEATS[near].z - step.to.z)));
    }
    plans.forEach(({ steps, perch }, i) => {
      expect(perch).toBeUndefined();
      // 누가 보든 같은 걸음이다. 다른 것은 내 도장뿐: 내 줄에서 내 쪽을 보고 찍을 때 한 번
      expect(steps.map((step) => ({ ...step, mine: undefined }))).toEqual(plans[0].steps.map((step) => ({ ...step, mine: undefined })));
      const mine = steps.filter((step) => step.mine);
      expect(mine).toHaveLength(1);
      expect([mine[0].to.z > 0 ? 0.74 : -0.74, facing(mine[0].yaw[1])]).toEqual([rowOf(group[i]), sideOf(group[i])]);
    });
    expect(plans[0].steps.at(-1)!.to).toEqual({ x: 0, y: 0, z: plans[0].steps[0].from.z }); // 검표가 끝나면 앞문으로 돌아간다
  }
});
