// Headless QA for TAIFAS: serve a preview build, open it at several URL hashes and viewports,
// save screenshots and report console errors / page errors as JSON.
//
// Build first:  python3 -I app/site/build.py --preview --out <DIST>
// Run:          node app/site/qa/check.mjs --dist <DIST> --port 8890 --out <SHOTS_DIR> \
//                 [--hashes "l=bares,l=sol&c=28079"] [--viewports desktop,mobile,landscape] [--wait 2500]
// Uses playwright-core + the cached Chromium from the trailer project (no install needed).
// Exit code 1 if any console error or page error was seen.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// playwright-core comes from wherever PLAYWRIGHT_FROM points (a package.json whose node_modules has it); default: the trailer project
const require = createRequire(process.env.PLAYWRIGHT_FROM || "/Users/borja/projects/taifas/trailer/package.json");
const { chromium } = require("playwright-core");

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const DIST = path.resolve(arg("dist", "app/site/dist"));
const PORT = Number(arg("port", "8890"));
const OUT = path.resolve(arg("out", "/tmp/taifas-qa"));
const WAIT = Number(arg("wait", "2500"));
const HASHES = arg("hashes", ",l=bares,l=sol,c=28079,l=boom&c=44216").split(",");
const VPS = { desktop: { width: 1440, height: 900 }, laptop: { width: 1280, height: 760 }, mobile: { width: 375, height: 812, isMobile: true, hasTouch: true }, landscape: { width: 812, height: 375, isMobile: true, hasTouch: true } };
const VIEW = arg("viewports", "desktop,mobile,landscape").split(",");

if (!fs.existsSync(path.join(DIST, "preview.html"))) { console.error("no preview.html in " + DIST + " (build with --preview --out)"); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1", "--directory", DIST], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch({ channel: "chrome", headless: true });  // system Google Chrome, like the trailer capture
const report = [];
let bad = 0;
try {
  for (const v of VIEW) {
    const vp = VPS[v];
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
    for (const h of HASHES) {
      const page = await ctx.newPage();
      const errs = [];
      page.on("console", (m) => { if (m.type() === "error" && !/fonts\.(googleapis|gstatic)|ERR_SOCKET|net::ERR|Failed to load resource/.test(m.text())) errs.push("console: " + m.text()); });
      page.on("pageerror", (e) => errs.push("pageerror: " + e.message));
      page.on("response", (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) errs.push(`http ${r.status()}: ${r.url()}`); });
      await page.goto(`http://127.0.0.1:${PORT}/preview.html${h ? "#" + h : ""}`);
      await page.waitForTimeout(WAIT);
      const file = path.join(OUT, `${v}_${(h || "home").replace(/[^a-z0-9]+/gi, "_")}.png`);
      await page.screenshot({ path: file });
      bad += errs.length;
      report.push({ viewport: v, hash: h, screenshot: file, errors: errs });
      await page.close();
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  srv.kill();
}
console.log(JSON.stringify({ errors: bad, shots: report }, null, 1));
process.exit(bad ? 1 : 0);
