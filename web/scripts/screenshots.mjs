// Screenshots of the site at laptop and phone widths, for visual review: `npm run shots`.
// Usage: node scripts/screenshots.mjs [url] [outdir] [selector-to-scroll-to ...]
import { chromium } from "@playwright/test";

const url = process.argv[2] ?? "http://localhost:3100";
const out = process.argv[3] ?? "shots";
const targets = process.argv.slice(4);
const browser = await chromium.launch({ channel: "chrome" }); // the installed Google Chrome
for (const [name, viewport] of [
  ["laptop", { width: 1440, height: 900 }],
  ["phone", { width: 390, height: 844 }],
]) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(4500);
  await page.screenshot({ path: `${out}/${name}-top.png` });
  for (const sel of targets) {
    const el = page.locator(sel).first();
    await el.scrollIntoViewIfNeeded();
    await page.waitForTimeout(2500);
    await el.screenshot({ path: `${out}/${name}-${sel.replace(/[^a-z0-9]/gi, "")}.png` });
  }
  if (errors.length) console.log(name, "console errors:", errors.slice(0, 5));
  await page.close();
}
await browser.close();
console.log("saved to", out);
