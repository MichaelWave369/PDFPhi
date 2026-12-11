import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'tests', testMatch:'*.browser.ts', workers:1, timeout:60000,
  use:{trace:'retain-on-failure',baseURL:'http://127.0.0.1:4188',launchOptions:process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:undefined},
  projects:[{name:'phone',use:{...devices['Pixel 7']}},{name:'desktop',use:{...devices['Desktop Chrome']}}],
  webServer:{command:'node tests/serve.mjs',url:'http://127.0.0.1:4188/PDFPhi/',reuseExistingServer:false},
});
