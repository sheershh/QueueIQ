// Screenshots of the website for the README (make site-screenshots).
// Usage: node scripts/readme-shots.mjs [url] [outdir]
// Reduced motion is requested, so the home page's story shows each chapter in its finished state.
import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";

const url = (process.argv[2] ?? "https://queueiq-blond.vercel.app").replace(/\/$/, "");
const out = process.argv[3] ?? "../docs/screenshots";
await mkdir(out, { recursive: true });

// SwiftShader lets headless Chrome draw the home page's WebGL scene without a GPU.
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });
const errors = [];

async function open(path, viewport) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, reducedMotion: "reduce" });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url + path, { waitUntil: "networkidle" });
  return page;
}

/** Scroll the home page's story to a chapter (progress 0 to 1) and let the scene draw it. */
async function chapter(page, progress) {
  await page.evaluate((p) => {
    const track = document.querySelector("ol").closest(".relative");
    window.scrollTo(0, track.offsetTop + p * (track.offsetHeight - window.innerHeight));
  }, progress);
  await page.waitForTimeout(2500);
}

// Laptop: the story's opening and its low pass over the county columns.
const home = await open("/", { width: 1440, height: 900 });
await chapter(home, 0);
await home.screenshot({ path: `${out}/site_home_laptop.png` });
await chapter(home, 0.4);
await home.screenshot({ path: `${out}/site_columns_laptop.png` });

// Laptop: the answer for the default project, the explanation.
const check = await open("/check", { width: 1440, height: 900 });
await check.getByText(/Higher than \d+% of/).first().waitFor({ timeout: 30000 });
await check.locator("canvas").first().waitFor();
await check.waitForTimeout(1500); // map and transitions settle
const top = await check.locator("h1").boundingBox();
const warning = await check.getByText(/The model's own percentages run high/).boundingBox();
const scrollY = await check.evaluate(() => window.scrollY);
await check.screenshot({
  path: `${out}/site_answer_laptop.png`,
  fullPage: true,
  clip: { x: 0, y: top.y + scrollY - 40, width: 1440, height: warning.y + warning.height - top.y + 80 },
});
await check.getByRole("tab", { name: "Why this ranking" }).click();
await check.locator("[role=tabpanel] h4").first().waitFor({ timeout: 30000 });
await check.mouse.move(0, 0);
await check.locator("[role=tabpanel]").screenshot({ path: `${out}/site_why_laptop.png` });

// Laptop: the method page.
const method = await open("/method", { width: 1440, height: 900 });
await method.locator("main").screenshot({ path: `${out}/site_method_laptop.png` });

// Phone: the story's opening.
const phone = await open("/", { width: 390, height: 844 });
await chapter(phone, 0);
await phone.screenshot({ path: `${out}/site_home_phone.png` });

await browser.close();
if (errors.length) {
  console.error("console errors:", errors);
  process.exit(1);
}
console.log(`saved to ${out}`);
