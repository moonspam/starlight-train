// 역 교체기. 시험할 수 있게 장면·렌더러만 바깥에서 받는다.
import type { Quality, StationId, StationScene } from '../types';

type Route = { station: StationId; nextStation: StationId; progress: number; transition: number };
type Root = StationScene['root'];

/**
 * 운행 시간표에 맞춰 역을 준비·교체한다. 다음 역은 구름 속 통과(transition) 동안 미리 불러 두었다가 가장 짙을 때 바꾼다.
 * 시간표가 그 역으로 넘어간 뒤에만 교체한다 (경계 전 교체 → 되돌림 반복 방지).
 */
export function createStationSwap(first: StationId, deps: {
  create(id: StationId): StationScene;
  /** 불러온 역을 지금 장면에 놓인 것처럼 미리 컴파일한다. */
  compile(root: Root): Promise<unknown>;
  quality(): Quality;
  stage: { add(root: Root): unknown; remove(root: Root): unknown };
}) {
  let stationId = first;
  let station = deps.create(first);
  // 다음 역 준비 슬롯
  type Slot = { id: StationId; scene: StationScene; ready: boolean };
  let incoming: Slot | null = null;
  const failedAt = new Map<StationId, number>(); // 불러오기 실패한 역은 1분 동안 다시 시도하지 않는다
  let fade = 0; // 경계를 놓쳤을 때 직접 씌우는 짧은 구름 (0..1)
  let fadeDir: 0 | 1 | -1 = 0;

  function prepare(id: StationId, now: number) {
    if (incoming || id === stationId || now - (failedAt.get(id) ?? -Infinity) < 60_000) return;
    const slot: Slot = { id, scene: deps.create(id), ready: false };
    incoming = slot;
    slot.scene
      .load(deps.quality())
      .then(() => {
        // Skip GPU work if the timetable moved while assets were loading.
        if (incoming === slot) return deps.compile(slot.scene.root);
      })
      .then(() => {
        if (incoming !== slot) return slot.scene.dispose(); // 그사이 버려진 슬롯
        slot.ready = true;
      }, (err) => {
        if (incoming !== slot) return slot.scene.dispose();
        console.error(err); // 못 불러오면 지금 역을 계속 보여 준다
        failedAt.set(id, performance.now());
        slot.scene.dispose();
        if (incoming === slot) incoming = null;
      });
  }

  function swapIn(slot: Slot) {
    slot.scene.setQuality(deps.quality()); // 준비 중에 품질이 바뀌었을 수 있다
    deps.stage.remove(station.root);
    station.dispose();
    station = slot.scene;
    stationId = slot.id;
    deps.stage.add(station.root);
    incoming = null;
  }

  return {
    /** 지금 장면에 놓인 역. */
    get station() { return station; },
    /** 매 프레임: 시간표에 맞춰 역을 준비·교체하고, 장면에 넘길 구름 강도를 돌려준다. */
    update(state: Route, dt: number): number {
      const now = performance.now();
      // A jump can make the pending scene the next station while we still
      // need to catch up with the current one. Never block the current slot.
      const wanted = state.station === stationId ? state.nextStation : state.station;
      if (incoming && incoming.id !== wanted) {
        const stale = incoming;
        incoming = null;
        if (stale.ready) stale.scene.dispose(); // 로딩 중이면 끝날 때 prepare가 정리한다
      }
      if (state.station !== stationId) prepare(state.station, now); // 늦었다: 지금 역부터
      else if (state.transition > 0 && state.progress > 0.5) prepare(state.nextStation, now); // 구간 끝 구름 동안 다음 역 준비

      if (incoming?.ready && incoming.id === state.station) {
        if (state.transition > 0.9 && fadeDir === 0) swapIn(incoming); // 정상: 경계 직후 구름이 가장 짙을 때
        else if (fadeDir === 0) fadeDir = 1; // 경계를 놓쳤다: 짧은 구름을 씌우고 그 뒤에서 바꾼다
      }
      if (fadeDir !== 0) {
        fade = Math.min(1, Math.max(0, fade + fadeDir * dt / 1.2));
        if (fadeDir === 1 && fade >= 1) {
          if (incoming?.ready && incoming.id === state.station) swapIn(incoming);
          fadeDir = -1;
        } else if (fadeDir === -1 && fade <= 0) fadeDir = 0;
      }
      return Math.max(state.transition, fade);
    },
  };
}
