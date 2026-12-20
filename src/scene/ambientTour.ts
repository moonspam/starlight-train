import type { AmbientView } from '../types';

const views = ['seat', 'terrace', 'exterior'] as const;
const interval = 50;

export class AmbientTour {
  private choice: AmbientView = 'auto';
  private index = 0;
  private elapsed = 0;
  private shade = 0;
  private phase = 0;

  select(view: AmbientView) {
    this.choice = view;
    this.elapsed = 0;
  }

  step(dt: number, reduced: boolean) {
    const automatic = this.choice === 'auto';
    if (automatic && !reduced) this.elapsed += dt;
    const target = automatic
      ? (this.index + Number(this.elapsed >= interval - 1.2)) % views.length
      : views.indexOf(this.choice as typeof views[number]);
    if (target !== this.index) {
      this.shade = reduced ? 1 : Math.min(1, this.shade + dt / (automatic ? 1.2 : .42));
      if (this.shade === 1) {
        this.index = target;
        this.elapsed = this.phase = 0;
      }
    } else {
      this.shade = Math.max(0, this.shade - dt / (automatic ? 1.2 : .55));
    }
    if (reduced) this.shade = 0;
    else if (automatic) this.phase += dt * 2 * Math.PI / interval;
    return {
      view: views[this.index],
      drift: Math.sin(this.phase),
      fade: this.shade * this.shade * (3 - 2 * this.shade),
    };
  }
}
