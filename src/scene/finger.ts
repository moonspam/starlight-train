// 속도 단위는 초당 창 너비. 펜과 감압식 터치만 실제 압력을 반영한다.
export function fingerWidth(speed: number, pressure: number, previous: number) {
  const target = 1.08 - .36 * Math.min(1, speed / 1.6) + (pressure - .5) * .38;
  return previous + (target - previous) * .38;
}

// 가장자리의 얇은 물막은 남겨 두고, 같은 곳을 지나도 겹친 자국이 얼룩지지 않게 한다.
export function fingerBrush() {
  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = 64;
  const c = stamp.getContext('2d')!;
  const tint = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, shade] of [[0, 3], [.54, 10], [.72, 40], [.85, 135], [1, 255]]) {
    tint.addColorStop(at, 'rgb(' + [shade, shade, shade].join(',') + ')');
  }
  c.fillStyle = tint;
  c.fillRect(0, 0, 64, 64);
  return (ctx: CanvasRenderingContext2D, a: {x:number; y:number}, b: {x:number; y:number}, width: number) => {
    const { width: w, height: h } = ctx.canvas;
    const dx = (b.x - a.x) * w, dy = (a.y - b.y) * h;
    const d = w * .043 * width;
    const steps = Math.min(96, Math.max(1, Math.ceil(Math.hypot(dx, dy) / (d * .14))));
    ctx.globalCompositeOperation = 'darken';
    for (let i = 1; i <= steps; i++) {
      ctx.drawImage(stamp, a.x * w + dx * i / steps - d / 2, (1 - a.y) * h + dy * i / steps - d / 2, d, d);
    }
    ctx.globalCompositeOperation = 'source-over';
  };
}
