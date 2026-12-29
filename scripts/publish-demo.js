// Copies the public demo build (npm run build:demo) into the website repo's
// live-demo/ folder, served at https://studiophotuna.com/live-demo/.
// Usage: node scripts/publish-demo.js [path-to-website-repo]
const fs = require("fs");
const path = require("path");
const src = path.join(__dirname, "..", "build-demo");
const site = path.resolve(process.argv[2] || path.join(__dirname, "..", "..", "studiophotuna-website"));
const dest = path.join(site, "live-demo");
if (!fs.existsSync(path.join(src, "index.html"))) throw new Error("Run npm run build:demo first.");
if (!fs.existsSync(path.join(site, "vercel.json"))) throw new Error("Not the website repo: " + site);
// Not used by the demo: the marketing images, the Electron entry and the PWA worker.
const skip = new Set(["website", "electron.js", "service-worker.js"]);
fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
for (const name of fs.readdirSync(src)) {
  if (skip.has(name)) continue;
  fs.cpSync(path.join(src, name), path.join(dest, name), { recursive: true });
}
console.log("Demo copied to", dest);
