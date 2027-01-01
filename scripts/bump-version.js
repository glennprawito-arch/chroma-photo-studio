#!/usr/bin/env node
/**
 * Single-source version bumper for Chroma Studio by Vive.
 * Updates VERSION.json, sw.js, app.js, and index.html in one step.
 *
 * Usage:
 *   node scripts/bump-version.js 1.17.0 22 [2027-01-02]
 */
const fs = require("fs");
const path = require("path");

const [, , version, buildArg, dateArg] = process.argv;
if (!version || !buildArg || !/^\d+\.\d+\.\d+$/.test(version) || !/^\d+$/.test(buildArg)) {
  console.error("Usage: node scripts/bump-version.js <semver> <buildInt> [YYYY-MM-DD]");
  process.exit(1);
}

const build = Number(buildArg);
const buildDate = dateArg || new Date().toISOString().slice(0, 10);
const cacheName = `chroma-photo-studio-v${build}`;
const root = path.resolve(__dirname, "..");

// 1. VERSION.json
const versionPath = path.join(root, "VERSION.json");
const versionJson = {
  name: "Chroma Studio by Vive",
  version,
  build,
  buildDate,
  cacheName
};
fs.writeFileSync(versionPath, JSON.stringify(versionJson, null, 2) + "\n", "utf8");

// 2. sw.js
const swPath = path.join(root, "sw.js");
let sw = fs.readFileSync(swPath, "utf8");
sw = sw.replace(/const CACHE_NAME = "chroma-photo-studio-v\d+";/, `const CACHE_NAME = "${cacheName}";`);
fs.writeFileSync(swPath, sw, "utf8");

// 3. index.html
const htmlPath = path.join(root, "index.html");
let html = fs.readFileSync(htmlPath, "utf8");
html = html
  .replace(/(<span class="brand-badge" id="brandVerBadge">)v[^<]+(<\/span>)/, `$1v${version}$2`)
  .replace(/(<button[^>]+id="footerVerBtn"[^>]*>)v[^<]+(<\/button>)/, `$1v${version} · b${build}$2`)
  .replace(/(<span class="info-ver-pill" id="infoVerPill">)v[^<]+(<\/span>)/, `$1v${version} · b${build}$2`);
fs.writeFileSync(htmlPath, html, "utf8");

// 4. app.js (if extracted)
const appPath = path.join(root, "app.js");
if (fs.existsSync(appPath)) {
  let app = fs.readFileSync(appPath, "utf8");
  app = app
    .replace(/const APP_VERSION = "[^"]+";/, `const APP_VERSION = "${version}";`)
    .replace(/const APP_BUILD = \d+;/, `const APP_BUILD = ${build};`)
    .replace(/const APP_BUILD_DATE = "[^"]+";/, `const APP_BUILD_DATE = "${buildDate}";`);
  fs.writeFileSync(appPath, app, "utf8");
}

console.log(`Bumped Chroma Studio by Vive to v${version} (build #${build}, ${buildDate}, ${cacheName})`);
