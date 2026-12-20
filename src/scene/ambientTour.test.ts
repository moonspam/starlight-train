import { expect, test } from 'vitest';
import { AmbientTour } from './ambientTour';

test('automatic views change under a full fade every 50 seconds', () => {
  const tour = new AmbientTour();
  let previous = tour.step(0, false);
  const views = [];
  for (let i = 1; i <= 1510; i++) {
    const frame = tour.step(.1, false);
    if (frame.view !== previous.view) {
      expect(frame.fade).toBe(1);
      views.push(frame.view);
      expect(i / 10).toBeCloseTo(views.length * 50, 0);
    }
    previous = frame;
  }
  expect(views).toEqual(['terrace', 'exterior', 'seat']);
});

test('a chosen view stays still, then resumes automatic movement without jumping', () => {
  const tour = new AmbientTour();
  tour.step(10, false);
  tour.select('seat');
  const seat = tour.step(.1, false);
  expect(tour.step(120, false)).toEqual(seat);
  tour.select('exterior');
  expect(tour.step(.5, false).fade).toBe(1);
  expect(tour.step(1, false)).toEqual({view:'exterior', drift:0, fade:0});
  tour.select('auto');
  expect(tour.step(.1, false).view).toBe('exterior');
});

test('reduced motion skips automatic changes and fades but retains manual choices', () => {
  const tour = new AmbientTour();
  expect(tour.step(160, true)).toEqual({view:'seat', drift:0, fade:0});
  tour.select('terrace');
  expect(tour.step(.03, true)).toEqual({view:'terrace', drift:0, fade:0});
});
