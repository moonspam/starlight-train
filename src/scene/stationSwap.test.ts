import { afterEach, expect, test, vi } from 'vitest';
import type { StationId, StationScene } from '../types';
import { createStationSwap } from './stationSwap';

type Fake = StationScene & { id: StationId; finish(error?: Error): void; dispose: ReturnType<typeof vi.fn> };

function setup(first: StationId) {
  const made: Fake[] = [];
  const stage: unknown[] = [];
  const compile = vi.fn(() => Promise.resolve());
  const swap = createStationSwap(first, {
    create(id) {
      let finish!: (error?: Error) => void;
      const loaded = new Promise<void>((resolve, reject) => { finish = (error) => (error ? reject(error) : resolve()); });
      const scene = { id, root: { id }, load: () => loaded, setQuality: vi.fn(), update: vi.fn(), dispose: vi.fn(), finish } as unknown as Fake;
      made.push(scene);
      return scene;
    },
    compile,
    quality: () => 'high',
    stage: { add: (root) => stage.push(root), remove: (root) => stage.splice(stage.indexOf(root), 1) },
  });
  stage.push(swap.station.root);
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  const onStage = () => stage.map((root) => (root as { id: StationId }).id);
  return { swap, made, onStage, settle, compile };
}

const at = (station: StationId, nextStation: StationId, progress: number, transition: number) => ({ station, nextStation, progress, transition });

afterEach(() => { vi.restoreAllMocks(); });

test('preloads the next station in the closing cloud and swaps once the timetable has crossed over', async () => {
  const { swap, made, onStage, settle } = setup('wheat');
  expect(swap.update(at('wheat', 'mirrorLake', 0.4, 0), 0.016)).toBe(0);
  expect(made).toHaveLength(1); // 구름이 시작되기 전에는 준비하지 않는다
  swap.update(at('wheat', 'mirrorLake', 0.98, 0.5), 0.016);
  expect(made.map((s) => s.id)).toEqual(['wheat', 'mirrorLake']);
  made[1].finish();
  await settle();
  swap.update(at('wheat', 'mirrorLake', 0.999, 0.99), 0.016);
  expect(onStage()).toEqual(['wheat']); // 경계 전에는 바꾸지 않는다
  expect(swap.update(at('mirrorLake', 'frostForest', 0, 1), 0.016)).toBe(1);
  expect(onStage()).toEqual(['mirrorLake']);
  expect(swap.station).toBe(made[1]);
  expect(made[0].dispose).toHaveBeenCalledOnce();
  expect(made[1].setQuality).toHaveBeenCalledWith('high');
});

test('covers a missed boundary or a timetable jump with a short cloud and swaps behind it', async () => {
  const { swap, made, onStage, settle } = setup('wheat');
  // 탭을 오래 숨겼다 돌아온 때처럼 시간표가 이웃이 아닌 역으로 건너뛴다 (구름 없음)
  swap.update(at('flowerGarden', 'wheat', 0.3, 0), 0.016);
  expect(made.map((s) => s.id)).toEqual(['wheat', 'flowerGarden']);
  made[1].finish();
  await settle();
  expect(swap.update(at('flowerGarden', 'wheat', 0.3, 0), 0.6)).toBeCloseTo(0.5); // 구름이 덮이는 중
  expect(onStage()).toEqual(['wheat']);
  expect(swap.update(at('flowerGarden', 'wheat', 0.3, 0), 0.6)).toBe(1); // 다 덮였을 때 바꾼다
  expect(onStage()).toEqual(['flowerGarden']);
  expect(swap.update(at('flowerGarden', 'wheat', 0.3, 0), 0.6)).toBeCloseTo(0.5);
  expect(swap.update(at('flowerGarden', 'wheat', 0.3, 0), 0.6)).toBe(0); // 구름이 걷힌다
});

test('drops a prepared station the timetable no longer wants', async () => {
  const { swap, made, onStage, settle } = setup('wheat');
  swap.update(at('wheat', 'mirrorLake', 0.98, 0.5), 0.016);
  made[1].finish();
  await settle();
  swap.update(at('cloudSea', 'flowerGarden', 0.2, 0), 0.016); // 탭을 오래 숨겼다 돌아왔다
  expect(made[1].dispose).toHaveBeenCalledOnce();
  expect(made.map((s) => s.id)).toEqual(['wheat', 'mirrorLake', 'cloudSea']);
  expect(onStage()).toEqual(['wheat']);
});

test('keeps the current station when a load fails and waits a minute before retrying', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
  const { swap, made, onStage, settle } = setup('wheat');
  swap.update(at('mirrorLake', 'frostForest', 0.2, 0), 0.016);
  made[1].finish(new Error('offline'));
  await settle();
  expect(made[1].dispose).toHaveBeenCalledOnce();
  clock.mockReturnValue(1000 + 59_000);
  swap.update(at('mirrorLake', 'frostForest', 0.2, 0), 0.016);
  expect(made).toHaveLength(2); // 아직 다시 시도하지 않는다
  expect(onStage()).toEqual(['wheat']);
  clock.mockReturnValue(1000 + 61_000);
  swap.update(at('mirrorLake', 'frostForest', 0.2, 0), 0.016);
  expect(made).toHaveLength(3);
});

test('a pending next stop does not block catching up after a second jump', async () => {
  const { swap, made, compile, onStage, settle } = setup('wheat');
  swap.update(at('cloudSea', 'flowerGarden', .4, 0), .016);
  swap.update(at('frostForest', 'cloudSea', .1, 0), .016);
  expect(made.map(s => s.id)).toEqual(['wheat', 'cloudSea', 'frostForest']);
  made[1].finish();
  made[2].finish();
  await settle();
  expect(compile).toHaveBeenCalledOnce();
  expect(compile).toHaveBeenCalledWith(made[2].root);
  expect(made[1].dispose).toHaveBeenCalledOnce();
  swap.update(at('frostForest', 'cloudSea', .1, 0), 1.2);
  expect(onStage()).toEqual(['frostForest']);
});

test('an obsolete load failure does not put a future stop on cooldown', async () => {
  const { swap, made, settle } = setup('wheat');
  swap.update(at('wheat', 'mirrorLake', .99, 1), .016);
  swap.update(at('cloudSea', 'flowerGarden', .2, 0), .016);
  made[1].finish(new Error('stale'));
  await settle();
  swap.update(at('mirrorLake', 'frostForest', .1, 0), .016);
  expect(made[3].id).toBe('mirrorLake');
  expect(made[1].dispose).toHaveBeenCalledOnce();
});
