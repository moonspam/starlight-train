import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './', // GitHub Pages 하위 경로(/<repo>/)에서도 그대로 동작
  test: { include: ['src/{scene,systems,net,ui}/**/*.test.ts'] },
});
