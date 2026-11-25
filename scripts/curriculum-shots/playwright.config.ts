import readme from '../readme-shots/playwright.config';

/** 커리큘럼 예시 화면 (P14-05). `npm run shots:curriculum` → assets-src/raster/*.png (서버·로컬 Supabase 방식은 README 스크린샷과 같음) */
const config = { ...readme, testDir: __dirname };
export default config;
