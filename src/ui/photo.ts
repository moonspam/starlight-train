import { FONT, fontReady } from '../font';

export async function stampPhoto(image: Blob, date: Date, station: string): Promise<Blob> {
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  try {
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    ctx.drawImage(bitmap, 0, 0);
  } finally {
    bitmap.close();
  }

  const day = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium' }).format(date);
  await fontReady(`${station}별빛 열차${day}`);
  const width = 238;
  const height = 98;
  const scale = Math.min(canvas.width, canvas.height) / 1080;
  ctx.translate(canvas.width - (width + 30) * scale, canvas.height - (height + 30) * scale);
  ctx.scale(scale, scale);
  ctx.fillStyle = 'rgba(28, 20, 31, 0.88)';
  ctx.strokeStyle = '#d1a565';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 9);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.setLineDash([4, 5]);
  ctx.moveTo(14, 47);
  ctx.lineTo(width - 14, 47);
  ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffdfab';
  ctx.font = `700 25px ${FONT}`;
  ctx.fillText(station, 16, 26);
  ctx.font = `16px ${FONT}`;
  ctx.fillText('별빛 열차', 16, 72);
  ctx.textAlign = 'right';
  ctx.fillText(day, width - 16, 72);

  return new Promise((resolve, reject) => {
    canvas.toBlob((png) => png ? resolve(png) : reject(new Error('PNG encoding failed')), 'image/png');
  });
}
