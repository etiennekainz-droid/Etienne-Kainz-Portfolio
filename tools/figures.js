/* The drawn figures: hover power (VTOL study), nozzle contour and sizing (Rocket
   Design). Every line is calculated from the numbers at the top of its function,
   which are those of the study and of the lecture; nothing is traced.

   Only needed when one of the numbers changes. The packages stay outside the
   site's folder:

       npm install --prefix /tmp/figures mathjax-full@3.2.2 playwright@1
       /tmp/figures/node_modules/.bin/playwright install chromium
       NODE_PATH=/tmp/figures/node_modules node tools/figures.js

   Then tools/pages.py. */
"use strict";

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { mathjax } = require("mathjax-full/js/mathjax.js");
const { TeX } = require("mathjax-full/js/input/tex.js");
const { SVG } = require("mathjax-full/js/output/svg.js");
const { AllPackages } = require("mathjax-full/js/input/tex/AllPackages.js");
const { liteAdaptor } = require("mathjax-full/js/adaptors/liteAdaptor.js");
const { RegisterHTMLHandler } = require("mathjax-full/js/handlers/html.js");

const ROOT = path.join(__dirname, "..");
const PAPER = "#121212";  // the grey of the block diagrams
const WHITE = "#fff";     // what the figure is about
const INK = "#e8e8e8";
const MUTED = "#9c9c9c";
const THIN = "#7a7a7a";   // dimension and construction lines
const RAD = Math.PI / 180;
const INCH = 25.4;

// ------------------------------------------------------------------ drawing
const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const math = mathjax.document("", {
  InputJax: new TeX({
    packages: AllPackages.filter((name) => !name.startsWith("no")),
    formatError: (jax, error) => { throw error; }
  }),
  OutputJax: new SVG({ fontCache: "none" })
});

const n = (value) => String(Math.round(value * 100) / 100);

function line(x1, y1, x2, y2, dash, colour) {
  return `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${colour || THIN}" stroke-width="2"` +
    (dash ? ` stroke-dasharray="${dash}"` : "") + "/>";
}

function text(x, y, words, o) {
  const size = (o && o.size) || 36;
  return `<text x="${n(x)}" y="${n(y)}" font-family="Geist, sans-serif" font-size="${size}" font-weight="${size > 40 ? 500 : 400}"` +
    ` letter-spacing="${size > 40 ? -0.8 : 0}" fill="${(o && o.colour) || MUTED}"` +
    (o && o.anchor ? ` text-anchor="${o.anchor}"` : "") +
    (o && o.turn ? ` transform="rotate(${o.turn} ${n(x)} ${n(y)})"` : "") + `>${words}</text>`;
}

// A formula, placed by its left end and its baseline.
function formula(source, x, y, size, colour) {
  const out = adaptor.innerHTML(math.convert(source, { display: true, em: 16, ex: 8, containerWidth: 1e5 }));
  const width = Number(out.match(/viewBox="([^"]+)"/)[1].split(" ")[2]);
  const inner = out.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "").replace(/ data-[\w-]+="[^"]*"/g, "");
  return {
    svg: `<g transform="translate(${n(x)} ${n(y)}) scale(${size / 1000})" color="${colour}">${inner}</g>`,
    end: x + width * size / 1000
  };
}

// A dimension line with an arrow at both ends.
function dimension(x1, y1, x2, y2) {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  const arrow = (x, y, s) =>
    `<path d="M${n(x)} ${n(y)}L${n(x + s * ux * 22 - uy * 4.6)} ${n(y + s * uy * 22 + ux * 4.6)}` +
    `L${n(x + s * ux * 22 + uy * 4.6)} ${n(y + s * uy * 22 - ux * 4.6)}Z" fill="${INK}"/>`;
  return line(x1, y1, x2, y2) + arrow(x1, y1, 1) + arrow(x2, y2, -1);
}

function sheet(width, height, parts) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect width="${width}" height="${height}" fill="${PAPER}"/>${parts.join("")}</svg>`;
}

// ------------------------------------------------------------------ figures
/* Ideal hover power over the total disk area of the rotors, for the thrust of
   the study: P = sqrt(T^3 / (2 rho A)), however many rotors share it. */
function hoverPower() {
  const T = 5.5 * 9.81;  // N
  const RHO = 1.225;     // kg/m3
  const designs = [      // rotors, their radius in m, where the label goes
    { name: "Tilt-rotor", rotors: 2, radius: 0.12, x: 640 },
    { name: "Quad-lift", rotors: 4, radius: 0.15, x: 1250 }
  ];
  const DISK = 480;      // px per metre, for the disks
  const power = (area) => Math.sqrt(T ** 3 / (2 * RHO * area));
  const X = (area) => 170 + area / 0.35 * 1530;
  const Y = (watts) => 1000 - watts / 1200 * 860;
  const axis = "#6a6a6a";
  const out = [line(X(0), Y(0), X(0.35), Y(0), "", axis), line(X(0), Y(0), X(0), Y(1200), "", axis)];

  for (const area of [0, 0.1, 0.2, 0.3]) {
    out.push(line(X(area), Y(0), X(area), Y(0) + 12, "", axis), text(X(area), Y(0) + 56, String(area), { anchor: "middle" }));
  }
  for (const watts of [0, 400, 800, 1200]) {
    if (watts) out.push(line(X(0) - 12, Y(watts), X(0), Y(watts), "", axis));
    out.push(text(X(0) - 26, Y(watts) + 13, watts.toLocaleString("en-US"), { anchor: "end" }));
  }
  out.push(text(X(0) - 12, 88, "Hover power, W", { colour: INK }));
  out.push(text(X(0.35), Y(0) + 118, "Total rotor disk area, m²", { colour: INK, anchor: "end" }));

  const first = T ** 3 / (2 * RHO * 1200 ** 2);  // where the curve comes in at the top
  let curve = "";
  for (let i = 0; i <= 160; i += 1) {
    const area = first * (0.35 / first) ** (i / 160);
    curve += (i ? "L" : "M") + n(X(area)) + " " + n(Y(power(area)));
  }
  out.push(`<path d="${curve}" fill="none" stroke="${WHITE}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>`);

  for (const design of designs) {
    const area = design.rotors * Math.PI * design.radius ** 2;
    const r = design.radius * DISK;
    const step = 2 * r + 22;
    for (let i = 0; i < design.rotors; i += 1) {
      const x = n(design.x + r + (i % 2) * step);
      const y = n(150 + r + Math.floor(i / 2) * step);
      out.push(`<circle cx="${x}" cy="${y}" r="${n(r)}" fill="#1f1f1f" stroke="${INK}" stroke-width="2.5"/><circle cx="${x}" cy="${y}" r="5" fill="${INK}"/>`);
    }
    const below = 150 + design.rotors / 2 * step - 22;
    out.push(text(design.x, below + 62, `${design.name}, ${Math.round(power(area))} W`, { size: 46, colour: WHITE }));
    out.push(text(design.x, below + 108, `${design.rotors} × Ø ${(2 * design.radius).toFixed(2)} m`));
    out.push(`<circle cx="${n(X(area))}" cy="${n(Y(power(area)))}" r="13" fill="${WHITE}" stroke="${PAPER}" stroke-width="14" paint-order="stroke"/>`);
  }

  const law = formula("P = \\sqrt{\\dfrac{T^3}{2\\,\\rho\\,A}}", 640, 796, 54, INK);
  out.push(law.svg);
  out.push(formula(`T = ${T.toFixed(0)}\\ \\mathrm{N}`, law.end + 70, 772, 42, MUTED).svg);
  out.push(formula(`\\rho = ${RHO}\\ \\mathrm{kg/m^3}`, law.end + 70, 832, 42, MUTED).svg);
  return sheet(1800, 1160, out);
}

/* The thrust chamber of the lecture, in section and to scale: two arcs round the
   throat, then a parabola that leaves them at 34 degrees and reaches the exit
   at 10.5. A quadratic Bezier curve is exactly that parabola; its middle point
   is where the two tangents meet. */
function nozzleContour() {
  const throat = 10.58 / 2;    // radii and lengths in inches, as in the lecture
  const chamber = 14.98 / 2;
  const exit = 62.5 / 2;
  const toThroat = 16;
  const toExit = 68.1;
  const before = 7.93;         // the arc ahead of the throat and the one behind it
  const after = 2.02;
  const inwards = 25 * RAD;
  const start = 34 * RAD;
  const end = 10.5 * RAD;
  const soft = throat;         // rounds the chamber's edge; the lecture gives no radius
  const SCALE = INCH / 2;      // px per inch: 1 px is 2 mm
  const X = (x) => 384 + x * SCALE;
  const Y = (r) => 556 - r * SCALE;
  const mm = (inches) => (inches * INCH).toFixed(1);

  const a = [-before * Math.sin(inwards), throat + before * (1 - Math.cos(inwards))];
  const corner = a[0] - (chamber - a[1]) / Math.tan(inwards);
  const t = soft * Math.tan(inwards / 2);
  const b = [after * Math.sin(start), throat + after * (1 - Math.cos(start))];
  const meet = (exit - Math.tan(end) * toExit - b[1] + Math.tan(start) * b[0]) / (Math.tan(start) - Math.tan(end));
  const m = [meet, b[1] + Math.tan(start) * (meet - b[0])];

  const wall = (side) => {     // 1: above the axis, -1: below
    const p = (point) => n(X(point[0])) + " " + n(Y(side * point[1]));
    const arc = (r, clockwise, to) => `A${n(r * SCALE)} ${n(r * SCALE)} 0 0 ${clockwise === (side > 0) ? 1 : 0} ${p(to)}`;
    return `M${p([-toThroat, chamber])}L${p([corner - t, chamber])}` +
      arc(soft, true, [corner + t * Math.cos(inwards), chamber - t * Math.sin(inwards)]) + "L" + p(a) +
      arc(before, false, [0, throat]) + arc(after, false, b) + `Q${p(m)} ${p([toExit, exit])}`;
  };
  const angle = (x, y, r, from, to) =>
    `<path d="M${n(x + r * Math.cos(from))} ${n(y - r * Math.sin(from))}A${r} ${r} 0 0 0 ${n(x + r * Math.cos(to))} ${n(y - r * Math.sin(to))}" fill="none" stroke="${THIN}" stroke-width="2"/>`;

  const left = X(-toThroat);
  const right = X(toExit);
  const out = [1, -1].map((side) => `<path d="${wall(side)}V${n(Y(0))}H${n(left)}Z" fill="#1c1c1c"/>`);
  out.push(line(left - 26, Y(0), right + 24, Y(0), "34 9 5 9"));

  out.push(line(X(b[0]), Y(b[1]), X(m[0]), Y(m[1]), "11 9"), line(X(m[0]), Y(m[1]), right, Y(exit), "11 9"));
  out.push(line(X(b[0]), Y(b[1]), X(b[0]) + 210, Y(b[1])), angle(X(b[0]), Y(b[1]), 176, 0, start));
  out.push(text(X(b[0]) + 92, Y(b[1]) - 14, "34°", { colour: INK }));
  out.push(line(right, Y(exit), right - 420, Y(exit)), angle(right, Y(exit), 380, Math.PI, Math.PI + end));
  out.push(text(right - 366, Y(exit) + 45, "10.5°", { colour: INK }));

  out.push(`<path d="${wall(1)}${wall(-1)}M${n(left)} ${n(Y(chamber))}V${n(Y(-chamber))}M${n(right)} ${n(Y(exit))}V${n(Y(-exit))}"` +
    ` fill="none" stroke="${WHITE}" stroke-width="4.5" stroke-linejoin="round" stroke-linecap="round"/>`);

  const low = Y(-exit) + 78;
  for (const [x, r] of [[left, chamber], [X(0), throat], [right, exit]]) out.push(line(x, Y(-r) + 14, x, low + 14));
  out.push(dimension(left, low, X(0), low), dimension(X(0), low, right, low));
  out.push(text((left + X(0)) / 2, low - 16, mm(toThroat), { anchor: "middle", colour: INK }));
  out.push(text((X(0) + right) / 2, low - 16, mm(toExit), { anchor: "middle", colour: INK }));
  for (const [x, edge, r] of [[left - 74, left - 14, chamber], [right + 78, right + 14, exit]]) {
    const over = x < edge ? -14 : 14;
    out.push(line(x + over, Y(r), edge, Y(r)), line(x + over, Y(-r), edge, Y(-r)), dimension(x, Y(r), x, Y(-r)));
    out.push(text(x - 16, Y(0), "Ø" + mm(2 * r), { anchor: "middle", colour: INK, turn: -90 }));
  }
  out.push(dimension(X(0), Y(throat), X(0), Y(-throat)), text(X(0) + 24, Y(0) + 44, "Ø" + mm(2 * throat), { colour: INK }));
  for (const [x, name, r] of [[left, "Injector", chamber], [X(0), "Throat", throat], [right, "Exit", exit]]) {
    out.push(line(x, 92, x, Y(r) - 14), text(x, 74, name, { anchor: "middle" }));
  }
  return sheet(1400, 1100, out);
}

/* The sizing example of the lecture (another engine than the contour), from
   thrust and chamber pressure to the diameters, in SI units. */
function chamberSizing() {
  const F = 747000 * 4.4482216;    // lbf in N
  const PC = 1000 * 6894.757;      // psi in Pa
  const CF = 1.531;
  const area = F / (CF * PC);
  const throat = Math.sqrt(4 * area / Math.PI);
  const mega = (value) => (value / 1e6).toFixed(3);
  const result = (value, unit) => `\\color{#fff}{${value}\\ \\mathrm{${unit}}}`;
  const rows = [
    [116, 232, "Throat area", `A_t = \\dfrac{F}{C_F\\,p_c} = \\dfrac{${mega(F)}\\ \\mathrm{MN}}{${CF}\\cdot ${mega(PC)}\\ \\mathrm{MPa}} = ` + result(area.toFixed(3), "m^2")],
    [394, 528, "Throat diameter", "D_t = \\sqrt{\\dfrac{4}{\\pi}\\,A_t} = " + result(throat.toFixed(3), "m")],
    [684, 778, "Exit diameter, expansion ratio 14", "D_e = \\sqrt{14}\\;D_t = " + result((throat * Math.sqrt(14)).toFixed(2), "m")],
    [894, 988, "Chamber diameter, contraction ratio 1.6", "D_c = \\sqrt{1.6}\\;D_t = " + result((throat * Math.sqrt(1.6)).toFixed(3), "m")]
  ];
  return sheet(1400, 1100, rows.flatMap(([label, base, name, source]) => [text(110, label, name), formula(source, 110, base, 60, "#bdbdbd").svg]));
}

// ----------------------------------------------------------------- pictures
(async () => {
  const font = fs.readFileSync(path.join(ROOT, "assets/fonts/Geist-Variable.woff2")).toString("base64");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1800, height: 1160 }, deviceScaleFactor: 2 });
  const figures = {
    "assets/projects/vtol/hover-power.png": hoverPower(),
    "assets/projects/rocket-design/nozzle-contour.png": nozzleContour(),
    "assets/projects/rocket-design/chamber-sizing.png": chamberSizing()
  };
  for (const [file, svg] of Object.entries(figures)) {
    await page.setContent(`<style>@font-face{font-family:Geist;font-weight:100 900;src:url(data:font/woff2;base64,${font})}body{margin:0}svg{display:block}</style>${svg}`);
    await page.evaluate(() => document.fonts.load("36px Geist"));
    await page.locator("svg").screenshot({ path: path.join(ROOT, file) });
    console.log(file);
  }
  await browser.close();
  // They are all grey: saved as such they take a third of the space.
  execFileSync("python3", ["-c", "import sys\nfrom PIL import Image\nfor f in sys.argv[1:]: Image.open(f).convert('L').save(f, optimize=True)", ...Object.keys(figures)], { cwd: ROOT });
})();
