#!/usr/bin/env node
/**
 * Dev-only screenshot script using puppeteer-core + local Chrome.
 * Waits for [data-ready="true"], clicks each tab, and captures 1280-wide full-height PNGs
 * into docs/screenshots/{timeline,daily,grades}.png.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const puppeteer = require(path.resolve(process.cwd(), "web/node_modules/puppeteer-core"));

const DIST_DIR = path.resolve(process.cwd(), "web/dist");
const OUT_DIR = path.resolve(process.cwd(), "docs/screenshots");
fs.mkdirSync(OUT_DIR, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  const filePath = path.join(DIST_DIR, urlPath === "/" ? "index.html" : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}/`;

const chromePath =
  process.env.CHROME_PATH ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  args: ["--no-sandbox", "--disable-setuid-sandbox"],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });
  await page.goto(baseUrl, { waitUntil: "networkidle0" });
  await page.waitForSelector('[data-ready="true"]', { timeout: 10000 });
  await new Promise((r) => setTimeout(r, 900));

  const tabs = [
    { label: "Timeline", file: "timeline.png" },
    { label: "Daily Print-to-Move", file: "daily.png" },
    { label: "Grades", file: "grades.png" },
  ];

  for (const t of tabs) {
    await page.evaluate((text) => {
      const btn = [...document.querySelectorAll("nav button")].find((b) => b.textContent?.trim() === text);
      if (!btn) throw new Error(`Tab button not found: ${text}`);
      btn.click();
    }, t.label);
    await new Promise((r) => setTimeout(r, 900));
    const outPath = path.join(OUT_DIR, t.file);
    await page.screenshot({ path: outPath, fullPage: true });
    console.log(`Captured ${t.file} (${fs.statSync(outPath).size} bytes)`);
  }
} finally {
  await browser.close();
  server.close();
}
