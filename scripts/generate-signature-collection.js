// Builds src/data/signatureCollection.generated.js and the demo copies in
// src/dev/signature-demo from the Signature Collection source folder:
//
//   <root>/Maison/Blank/*.png      + Maison/Placement.csv
//   <root>/Edition/Blank/*.png     + Edition/Placement.csv
//   <root>/Atelier/<Theme>/*.png   + Atelier/Placement.csv
//
//   node scripts/generate-signature-collection.js "C:\path\to\Photuna"
//
// Every PNG is checked against Placement.csv: its size must match the layout
// and each opening in the CSV must be transparent in the pixels. Slots use the
// CSV's photo_ columns (10 px of extra coverage under the frame edge).
// Then upload the print files with scripts/upload-signature-collection.js.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { PNG } = require("pngjs");

const ROOT = path.join(__dirname, "..");
const OUT_JS = path.join(ROOT, "src", "data", "signatureCollection.generated.js");
const DEMO_DIR = path.join(ROOT, "src", "dev", "signature-demo");
const SIZES = { "2x6": [600, 1800], "4x6": [1200, 1800], "6x2": [1800, 600], "6x4": [1800, 1200] };
const LAYOUT_ORDER = ["2x6", "4x6", "6x2", "6x4"];
const VERSION = "v2";

const COLLECTIONS = [
  { id: "maison", label: "Maison", dir: "Maison/Blank", csv: "Maison/Placement.csv" },
  { id: "edition", label: "Edition", dir: "Edition/Blank", csv: "Edition/Placement.csv" },
  { id: "atelier", label: "Atelier", dir: "Atelier", csv: "Atelier/Placement.csv", themed: true },
];
// Extra styles of one design: same layout and openings, another look. Each
// becomes an extra frame attached to that design's template, so one Apply
// brings every style and guests can pick between them.
//   <dir>/<layout>-<count>-<suffix>.png  (same Placement.csv positions)
const VARIANTS = {
  "atelier/Studio-Photuna": [
    { id: "reverse", label: "Reverse", dir: "Atelier-Reverse/Studio-Photuna", suffix: "Reverse", csv: "Atelier-Reverse/Placement.csv" },
    { id: "opal", label: "Opal", dir: "Gradient/Opal", suffix: "Gradient", csv: "Gradient/Placement.csv" },
  ],
};
const THEME_NAMES = { Christmas: "Christmas", Halloween: "Halloween", Valentine: "Valentine's Day", "Studio-Photuna": "Studio Photuna" };

function readPlacement(file) {
  const [head, ...rows] = fs.readFileSync(file, "utf8").trim().split(/\r?\n/);
  const cols = head.split(",");
  const by = {};
  for (const line of rows) {
    const r = Object.fromEntries(line.split(",").map((v, i) => [cols[i], i === 0 ? v : Number(v)]));
    (by[r.layout] = by[r.layout] || []).push(r);
  }
  for (const k of Object.keys(by)) by[k].sort((a, b) => a.slot - b.slot);
  return by;
}

function checkPixels(file, layout, rows) {
  const png = PNG.sync.read(fs.readFileSync(file));
  const [W, H] = SIZES[layout];
  if (png.width !== W || png.height !== H) throw new Error(`${file}: ${png.width}x${png.height}, expected ${W}x${H}`);
  const alpha = (x, y) => png.data[(y * W + x) * 4 + 3];
  for (const r of rows) {
    // Most of the opening must be see-through (decorations may overlap a
    // corner), and the frame just outside it must be solid.
    let clear = 0, n = 0;
    for (let gy = 1; gy < 20; gy++) for (let gx = 1; gx < 20; gx++, n++) {
      if (alpha(r.x + Math.floor((r.width * gx) / 20), r.y + Math.floor((r.height * gy) / 20)) <= 16) clear++;
    }
    if (clear / n < 0.75) throw new Error(`${file}: slot ${r.slot} is only ${Math.round((100 * clear) / n)}% transparent`);
    const outside = [[r.x - 3, r.y + (r.height >> 1)], [r.x + r.width + 2, r.y + (r.height >> 1)]].filter(([x]) => x >= 0 && x < W);
    if (outside.length && outside.every(([x, y]) => alpha(x, y) <= 16)) throw new Error(`${file}: slot ${r.slot} edge is not framed`);
  }
  return { W, H };
}

const round4 = (n) => Math.round(n * 10000) / 10000;
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function collect(srcRoot) {
  const designs = [];
  for (const c of COLLECTIONS) {
    const placement = readPlacement(path.join(srcRoot, c.csv));
    const groups = c.themed
      ? fs.readdirSync(path.join(srcRoot, c.dir)).filter((n) => fs.statSync(path.join(srcRoot, c.dir, n)).isDirectory()).map((t) => [t, `${c.dir}/${t}`])
      : [[null, c.dir]];
    for (const [theme, rel] of groups) {
      for (const fileName of fs.readdirSync(path.join(srcRoot, rel)).filter((n) => /\.png$/i.test(n))) {
        const parts = fileName.replace(/\.png$/i, "").split("-");
        const layout = parts[0];
        const count = Number(parts[1]);
        const rows = placement[`${layout}-${count}`];
        if (!SIZES[layout] || !rows || rows.length !== count) throw new Error(`${rel}/${fileName}: no placement for ${layout}-${count}`);
        const sourceFile = `${rel}/${fileName}`;
        const { W, H } = checkPixels(path.join(srcRoot, sourceFile), layout, rows);
        const variantDefs = (theme && VARIANTS[`${c.id}/${theme}`]) || [];
        const name = theme ? (THEME_NAMES[theme] || theme.replace(/-/g, " ")) : parts.slice(2).join(" ");
        const key = theme ? `${c.id}-${slug(theme)}-${layout}-${count}` : `${c.id}-${slug(name)}`;
        designs.push({
          key,
          name,
          collection: c.label,
          occasion: c.label,
          layout,
          storagePath: `${VERSION}/${key}.png`,
          sourceFile,
          // Every frame of the design; the first is the original and becomes
          // the template's active frame.
          frames: [{ key, name: THEME_NAMES[theme] || name, label: "Original", storagePath: `${VERSION}/${key}.png`, sourceFile }].concat(
            variantDefs.map((v) => {
              const vFile = `${v.dir}/${layout}-${count}-${v.suffix}.png`;
              const vRows = readPlacement(path.join(srcRoot, v.csv))[`${layout}-${count}`];
              if (JSON.stringify(vRows) !== JSON.stringify(rows)) throw new Error(`${vFile}: placement differs from ${sourceFile}`);
              checkPixels(path.join(srcRoot, vFile), layout, rows);
              return { key: `${key}-${v.id}`, name: `${name} ${v.label}`, label: v.label, storagePath: `${VERSION}/${key}-${v.id}.png`, sourceFile: vFile };
            })
          ),
          slots: rows.map((r) => ({
            id: `sig-${key}-slot-${r.slot}`,
            slotNumber: r.slot,
            rotation: 0,
            x: round4(r.photo_x / W),
            y: round4(r.photo_y / H),
            w: round4(r.photo_width / W),
            h: round4(r.photo_height / H),
          })),
          _order: [COLLECTIONS.indexOf(c), LAYOUT_ORDER.indexOf(layout), count, name],
        });
      }
    }
  }
  designs.sort((a, b) => {
    for (let i = 0; i < 4; i++) if (a._order[i] !== b._order[i]) return a._order[i] < b._order[i] ? -1 : 1;
    return 0;
  });
  const keys = new Set(designs.map((d) => d.key));
  if (keys.size !== designs.length) throw new Error("duplicate design keys");
  return designs;
}

(async () => {
  const srcRoot = process.argv[2];
  if (!srcRoot) throw new Error("Pass the collection source folder.");
  const designs = collect(srcRoot);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sig-"));
  fs.rmSync(DEMO_DIR, { recursive: true, force: true });
  fs.mkdirSync(DEMO_DIR, { recursive: true });
  const jobs = designs.flatMap((d) => d.frames.map((fr) => ({
    src: path.join(srcRoot, fr.sourceFile),
    thumb: path.join(tmp, `${fr.key}.jpg`),
    demo: path.join(DEMO_DIR, `${fr.key}.png`),
  })));
  const jobFile = path.join(tmp, "jobs.json");
  fs.writeFileSync(jobFile, JSON.stringify(jobs));
  execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "signature-images.ps1"), "-JobFile", jobFile], { stdio: "inherit" });

  const thumb = (key) => `data:image/jpeg;base64,${fs.readFileSync(path.join(tmp, `${key}.jpg`)).toString("base64")}`;
  const out = designs.map(({ _order, ...d }) => ({
    ...d,
    // Extra styles carry their own preview so the card can show them.
    frames: d.frames.map((fr, i) => (i === 0 ? fr : { ...fr, thumbnailDataUrl: thumb(fr.key) })),
    thumbnailDataUrl: thumb(d.key),
  }));
  fs.rmSync(tmp, { recursive: true, force: true });

  const header = `// src/data/signatureCollection.generated.js
// GENERATED by scripts/generate-signature-collection.js from the Studio
// Photuna Signature Collection (Maison, Edition and Atelier). Do not edit by
// hand: regenerate instead.
//
// Each design is one ready-made layout: a set of slots plus a full-size PNG
// overlay with transparent openings. Only the small preview thumbnails ship in
// the app. The print-quality PNGs live in the private "signature-frames"
// storage bucket, which only paid plans can read (migration 037), and are
// downloaded into the operator's frame library when a design is applied.

`;
  fs.writeFileSync(OUT_JS, `${header}export const SIGNATURE_DESIGNS = ${JSON.stringify(out, null, 2)};\n`);
  const by = {};
  for (const d of out) by[`${d.collection} ${d.layout}`] = (by[`${d.collection} ${d.layout}`] || 0) + 1;
  console.log(`${out.length} designs`, by);
  console.log(`wrote ${path.relative(ROOT, OUT_JS)} (${Math.round(fs.statSync(OUT_JS).size / 1024)} KB)`);
})().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
