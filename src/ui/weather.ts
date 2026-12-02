import type { Weather } from '../types';
import { MOON } from './icon';

// 날씨 아이콘: 24×24 선 그림 (기호 문자는 기기마다 다르게 보여서 직접 그린다)
const CLOUD = 'M7 15h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 8.2 3.5 3.5 0 0 0 7 15z';
export const weatherText: Record<Weather, readonly [icon: string, label: string]> = {
  clear: ['M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', '맑음'],
  cloudy: ['M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 11.2 3.5 3.5 0 0 0 7 18z', '흐림'],
  rain: [`${CLOUD}M8 18l-1 3M12 18l-1 3M16 18l-1 3`, '비'],
  snow: [`${CLOUD}M8 18.5v.01M12 20.5v.01M16 18.5v.01M10 22v.01M14 22v.01`, '눈'],
  fog: ['M5 8h14M3 12h14M7 16h14M5 20h10', '안개'],
  storm: [`${CLOUD}M13 17l-2.5 2.5H14L11.5 22`, '뇌우'],
};

/** 그 날씨의 그림 (맑은 밤은 달). */
export const weatherSign = (weather: Weather, night: boolean) => (night && weather === 'clear' ? MOON : weatherText[weather][0]);
