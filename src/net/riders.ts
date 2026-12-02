// 함께 탄 사람과 자리. 연결 라이브러리와 떨어진 순수 로직이라 그대로 시험한다.
import type { Rider, Sky, Weather } from '../types';
import { clean } from './filter';

export const SEATS = 8;
export const NAME_MAX = 10;
export const LOOKS = 2; // 실루엣 모습 수 (Rider.look)
// 탁자 건너 마주 보는 자리 (0↔2, 1↔3, 4↔6, 5↔7), 그리고 빈 객실을 채우는 순서 (창가부터, 마주 보게)
export const FACING = [2, 3, 0, 1, 6, 7, 4, 5];
const ORDER = [0, 2, 1, 3, 4, 6, 5, 7];
const byFirst = (a: Rider, b: Rider) => a.since - b.since || (a.id < b.id ? -1 : 1); // 먼저 앉은 사람, 동시면 id 순

const WEATHERS: Weather[] = ['clear', 'cloudy', 'rain', 'snow', 'fog', 'storm'];
/** 친구 동네의 하늘도 바깥 입력이다. 틀리거나 없으면 undefined (그 사람의 다른 값은 그대로 쓴다). */
function readSky(value: unknown): Sky | undefined {
  if (typeof value !== 'object' || value === null) return;
  const { weather, temperature, night } = value as Record<string, unknown>;
  const known = WEATHERS.find((one) => one === weather);
  if (!known || typeof temperature !== 'number' || !(Math.abs(temperature) <= 80)) return;
  return { weather: known, temperature: Math.round(temperature), night: night === true };
}

/**
 * 친구가 보낸 상태는 바깥 입력이다: 모양과 범위를 확인하고, 이름은 자르고 가린다. 틀린 값이면 undefined.
 * since는 그 자리에 앉은 시각(ms). 먼저 앉은 사람이 자리를 지키는 데 쓴다.
 */
export function readRider(id: string, value: unknown): Rider | undefined {
  if (typeof value !== 'object' || value === null) return;
  const { name, look = 0, seat, since, no, away, sky } = value as Record<string, unknown>; // look이 없으면 예전 화면에서 탄 사람
  if (typeof name !== 'string' || typeof look !== 'number' || typeof seat !== 'number' || typeof since !== 'number') return;
  if (!Number.isInteger(look) || look < 0 || look >= LOOKS) return;
  if (!Number.isInteger(seat) || seat < -1 || seat >= SEATS || !Number.isFinite(since)) return;
  const local = readSky(sky);
  const order = Number.isInteger(no) && (no as number) >= 1 && (no as number) <= 99 ? (no as number) : undefined; // 예전 화면에서 탄 사람은 없다
  return { id, name: clean(name, NAME_MAX) || '손님', look, seat, since, ...(order && { no: order }), ...(away === true && { away }), ...(local && { sky: local }) };
}

/**
 * 자리마다 앉는 사람 한 명. 같은 자리를 여럿이 골랐으면 먼저 앉은 사람이 지키고, 동시에 골랐으면 id가 앞선 사람이 앉는다.
 * 모든 사람의 화면에서 같은 답이 나와야 하므로 받은 값만으로 정한다.
 */
export function seated(riders: Rider[]): Map<number, Rider> {
  const seats = new Map<number, Rider>();
  for (const rider of riders) {
    if (rider.seat < 0) continue;
    const holder = seats.get(rider.seat);
    if (!holder || rider.since < holder.since || (rider.since === holder.since && rider.id < holder.id)) seats.set(rider.seat, rider);
  }
  return seats;
}

/**
 * 내가 앉을 자리: 내 자리를 지켰으면 그대로. 아직 없거나 밀렸으면 먼저 탄 사람과 마주 보는 자리부터 고른다
 * (옆자리에 앉으면 서로 기본 시선 밖이라 실루엣이 안 보인다). 빈자리가 없으면 -1.
 */
export function settle(riders: Rider[], self: string): number {
  const seats = seated(riders);
  const mine = riders.find((rider) => rider.id === self)?.seat ?? -1;
  if (mine >= 0 && seats.get(mine)?.id === self) return mine;
  const earliest = [...seats.values()].sort(byFirst);
  for (const rider of earliest) if (!seats.has(FACING[rider.seat])) return FACING[rider.seat];
  return ORDER.find((seat) => !seats.has(seat)) ?? -1;
}

/** 방장: 나를 빼고 가장 먼저 앉은 사람 (settle이 마주 보게 앉히는 그 사람). 없으면 undefined. */
export function host(riders: Rider[], self: string): Rider | undefined {
  return [...seated(riders).values()].filter((rider) => rider.id !== self).sort(byFirst)[0];
}

/**
 * 같은 이름이 여럿이면 둘째부터 이름 뒤에 (2), (3)을 붙인 목록. no도 그 번호로 바꿔 준다.
 * 번호를 정한 사람이 먼저고, 같은 번호를 골랐으면 먼저 앉은 사람, 그다음은 id 순이다.
 * 받은 값만으로 정하므로 모든 사람의 화면에서 같다. 앞사람이 내려도 남은 사람의 번호는 그대로다 (이미 나눈 대화의 이름과 맞게).
 */
export function numbered(riders: Rider[]): Rider[] {
  const names = new Set(riders.map((rider) => rider.name));
  const last = new Map<string, number>();
  const order = [...riders].sort((a, b) => (a.no ?? Infinity) - (b.no ?? Infinity) || a.since - b.since || (a.id < b.id ? -1 : 1));
  const label = new Map(order.map((rider) => {
    let no = Math.max(rider.no ?? 1, (last.get(rider.name) ?? 0) + 1);
    while (no > 1 && names.has(`${rider.name} (${no})`)) no++; // 그 이름을 직접 쓴 사람이 있다
    last.set(rider.name, no);
    return [rider.id, { ...rider, no, name: no > 1 ? `${rider.name} (${no})` : rider.name }];
  }));
  return riders.map((rider) => label.get(rider.id)!);
}
