import { chromium } from 'playwright';

const OUT = 'C:\\Users\\ASUS\\AppData\\Local\\Temp\\claude\\e--UNITY-vr-test-Void-Monument-WebXR\\78e1e930-bf6a-4215-a8a0-a263aaa57d5d\\scratchpad';
const URL = 'http://localhost:5174';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('[console.error]', msg.text());
});
page.on('pageerror', (err) => console.log('[pageerror]', err.message));

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForSelector('#desktop-menu button', { timeout: 30000 });
await page.waitForTimeout(1500); // let hub finish loading/settle
await page.screenshot({ path: `${OUT}/01-hub.png` });
console.log('hub loaded, buttons:', await page.locator('#desktop-menu button').allTextContents());

async function gotoLevel(label, shot) {
  await page.locator('#desktop-menu button', { hasText: label }).click();
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `${OUT}/${shot}` });
  console.log('captured', shot);
}

await gotoLevel('P1', '02-p1.png');
await gotoLevel('P3', '03-p3.png');
await gotoLevel('P6', '04-p6.png');
await gotoLevel('P2', '05-p2.png');
await gotoLevel('P4', '06-p4.png');
await gotoLevel('P5', '07-p5.png');
await gotoLevel('P7', '08-p7.png');

await browser.close();
console.log('done');
