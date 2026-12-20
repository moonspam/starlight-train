// A common suspension phase, with the liquid and fixtures lagging the carriage.
// Distances are metres, roll is radians and liquid slope is rise / run.
export function createRideMotion() {
  let phase = 0, amplitude = 0;
  return (speed: number, dt: number, reduced: boolean) => {
    amplitude = reduced ? 0 : speed + (amplitude - speed) * Math.exp(-dt * 3.5);
    if (amplitude < .0001) amplitude = 0;
    phase += dt * (1.8 + speed * .95);
    if (!amplitude) return { x: 0, y: 0, roll: 0, lamp: 0, tilt: 0, ripple: 0, phase };
    const sway = (delay: number) => amplitude *
      (.71 * Math.sin(phase - delay) + .29 * Math.sin(phase * 1.67 - delay * 1.67));
    const lateral = sway(0);
    const heave = amplitude * (.76 * Math.sin(phase * 2.21) + .24 * Math.sin(phase * 4.2));
    return {
      x: lateral * .0045, y: heave * .0018, roll: lateral * .0026,
      lamp: sway(.38) * .0035,
      tilt: sway(.67) * .042, ripple: heave * .032, phase,
    };
  };
}
