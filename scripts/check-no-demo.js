// Fails the build if demo-mode code ended up in a normal app bundle.
// The demo is only for the public demo build (npm run build:demo); src/index.js
// removes it from every other build as long as REACT_APP_PUBLIC_DEMO is set
// to "0" there (an unset variable is not constant, so the demo would stay).
const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "..", process.argv[2] || "build", "static", "js");
const markers = ["NOT A REAL PAYMENT", "__demoStore", "The live demo needs a bigger screen"];
const found = [];
for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".js"))) {
  const text = fs.readFileSync(path.join(dir, f), "utf8");
  for (const m of markers) if (text.includes(m)) found.push(`${f}: "${m}"`);
}
if (found.length) {
  console.error("Demo code found in the app bundle:\n  " + found.join("\n  "));
  process.exit(1);
}
console.log("check-no-demo: no demo code in the app bundle");
