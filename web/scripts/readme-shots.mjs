// Screenshots of the website for the README (make site-screenshots).
// Usage: node scripts/readme-shots.mjs [url] [outdir]
// Reduced motion is requested, so the opening figure is captured in its final state.
import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";

const url = process.argv[2] ?? "https://queueiq-blond.vercel.app";
const out = process.argv[3] ?? "../docs/screenshots";
await mkdir(out, { recursive: true });

const browser = await chromium.launch({ channel: "chrome" });
const errors = [];

async function open(viewport) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, reducedMotion: "reduce" });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url, { waitUntil: "networkidle" });
  return page;
}

async function answered(page) {
  await page.getByText(/Higher than \d+% of/).first().waitFor({ timeout: 30000 });
  await page.locator("#check canvas").first().waitFor();
  await page.waitForTimeout(1500); // map tiles and transitions settle
}

// Laptop: the opening view, the answer for the default project, the explanation, the method.
const laptop = await open({ width: 1440, height: 900 });
await laptop.screenshot({ path: `${out}/site_home_laptop.png` });

await answered(laptop);
const top = await laptop.locator("#check h2").boundingBox();
const warning = await laptop.getByText(/The model's own percentages run high/).boundingBox();
const scrollY = await laptop.evaluate(() => window.scrollY);
await laptop.screenshot({
  path: `${out}/site_answer_laptop.png`,
  fullPage: true,
  clip: { x: 0, y: top.y + scrollY - 40, width: 1440, height: warning.y + warning.height - top.y + 80 },
});

await laptop.getByRole("tab", { name: "Why this ranking" }).click();
await laptop.locator("[role=tabpanel] h4").first().waitFor({ timeout: 30000 });
await laptop.locator("[role=tabpanel]").screenshot({ path: `${out}/site_why_laptop.png` });

await laptop.locator("#method").screenshot({ path: `${out}/site_method_laptop.png` });

// Phone: the opening view and the answer.
const phone = await open({ width: 390, height: 844 });
await phone.screenshot({ path: `${out}/site_home_phone.png` });

await browser.close();
if (errors.length) {
  console.error("console errors:", errors);
  process.exit(1);
}
console.log(`saved to ${out}`);
