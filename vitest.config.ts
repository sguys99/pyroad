import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    // 실제 Pyodide를 띄우는 느린 테스트는 따로 돌린다:
    // *.pyodide.test.ts → `npm run test:pyodide`, *.content.test.ts → `npm run test:content` (P1-13)
    exclude: [
      // Playwright 스펙은 제외. e2e 도우미의 순수 함수 단위 테스트(e2e/support/__tests__/*.test.ts)는 여기서 돈다 (P3-17)
      'e2e/**/*.spec.ts',
      'scripts/curriculum-shots/**', // 커리큘럼 예시 화면 (Playwright, npm run shots:curriculum)
      'scripts/readme-shots/**', // README 스크린샷 (Playwright, npm run shots:readme)
      'node_modules/**',
      'spikes/**',
      '.claude/**', // 워크트리·스킬 폴더의 자체 테스트는 앱 테스트가 아님
      'design/**',
      '**/*.pyodide.test.ts',
      '**/*.content.test.ts',
    ],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // 'server-only'는 Next.js가 빌드 때 처리하므로 패키지가 없음. 테스트에서는 빈 모듈로
      'server-only': path.resolve(
        __dirname,
        './node_modules/next/dist/compiled/server-only/empty.js',
      ),
    },
  },
});
