// Records a phone-sized walkthrough of the fan app with headless Chrome and
// writes numbered JPEG frames. Turn them into a video with ffmpeg (see the end).
// Usage: node scripts/record-demo.mjs <base-url> <frames-dir>
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.argv[2] || "http://localhost:3001";
const OUT = process.argv[3] || join(tmpdir(), "crush-claus-frames");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9347;
const W = 390, H = 844;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const profile = join(tmpdir(), `crush-claus-chrome-${Date.now()}`);
const chrome = spawn(CHROME, [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  "--enable-unsafe-swiftshader", "--hide-scrollbars", "--no-first-run", `--window-size=${W},${H}`, "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 40 && !target; i++) {
  await sleep(250);
  target = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === "page")).catch(() => null);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
let onEvent = () => {};
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } else if (m.method) onEvent(m); };
const cdp = (method, params = {}) => new Promise((res) => { const n = ++id; pending.set(n, res); ws.send(JSON.stringify({ id: n, method, params })); });
const js = (expression) => cdp("Runtime.evaluate", { expression, awaitPromise: true });

await cdp("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 2, mobile: true });
await cdp("Page.enable");

// Frame capture: Chrome pushes a frame whenever the page changes (screencast).
let frame = 0;
const t0 = Date.now();
const stamps = [];
onEvent = (m) => {
  if (m.method !== "Page.screencastFrame") return;
  const name = `f${String(frame++).padStart(5, "0")}.jpg`;
  writeFileSync(join(OUT, name), Buffer.from(m.params.data, "base64"));
  stamps.push([name, Date.now()]);
  ws.send(JSON.stringify({ id: ++id, method: "Page.screencastFrameAck", params: { sessionId: m.params.sessionId } }));
};
await cdp("Page.startScreencast", { format: "jpeg", quality: 80, maxWidth: 780, maxHeight: 1688, everyNthFrame: 3 });

const caption = (text) => js(`(() => { let c = document.getElementById("__cap"); if (!c) { c = document.createElement("div"); c.id = "__cap";
  c.style.cssText = "position:fixed;left:12px;right:12px;bottom:16px;z-index:99;background:rgba(13,27,42,.92);color:#fdf6e9;font:600 15px Inter,system-ui;padding:12px 16px;border-radius:16px;text-align:center;border:1px solid rgba(242,193,78,.6)";
  document.body.append(c); } c.textContent = ${JSON.stringify(text)}; })()`);
const tap = (selector, nth = 0) => js(`(() => { const e = document.querySelectorAll(${JSON.stringify(selector)})[${nth}]; if (!e) return false;
  e.scrollIntoView({ block: "center", behavior: "smooth" }); return new Promise((r) => setTimeout(() => { e.click(); r(true); }, 500)); })()`);
const tapText = (selector, text) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.textContent.includes(${JSON.stringify(text)})); if (!e) return false;
  e.scrollIntoView({ block: "center", behavior: "smooth" }); return new Promise((r) => setTimeout(() => { e.click(); r(true); }, 500)); })()`);
const scrollTo = (y) => js(`window.scrollTo({ top: ${y}, behavior: "smooth" })`);

// ---- the walkthrough --------------------------------------------------------
await cdp("Page.navigate", { url: BASE + "/" });
await sleep(6500);                                   // 3D Santa loads and floats
await caption("Crush Claus: tap who you're crushing on. Santa asks them.");
await sleep(3500);
await caption("Step 1. Tap what you're into. No typing, ever.");
await tapText(".bubble", "Musicians"); await sleep(900);
await tapText(".bubble", "Actors"); await sleep(1200);
await tap("#next"); await sleep(1800);
await caption("Step 2. Real creators from Oriane, curated by an open model on Nebius.");
await sleep(2500);
await caption("Tap one and more like them drop in.");
await tap(".face", 0); await sleep(2200);
await tap(".face", 3); await sleep(2200);
await tap("#next"); await sleep(1500);
await caption("Step 3. What's it for?");
await tap("#purposes .tag", 1); await sleep(1500);
await caption("Step 4. When works for you?");
await tap("#whens .tag", 1); await sleep(1200);
await caption("Wish received. Santa does a happy hop.");
await sleep(3500);
await scrollTo(420); await sleep(2500);
await caption("Behind the scenes: Santa, an ASI:One agent, sends his elves to work.");
await js(`document.getElementById("mine")?.scrollIntoView({ block: "center", behavior: "smooth" })`);
await sleep(11000);                                  // elves report in on the wish card
await caption("Scout elf found the official channel. Invite elf drafted the invite.");
await sleep(4500);
await cdp("Page.navigate", { url: BASE + "/sponsors" });
await sleep(2500);
await caption("Linq texts. ASI:One agents. Nebius curates. All hosted on Luxor.");
await sleep(2500);
for (const y of [350, 800, 1300, 1800]) { await scrollTo(y); await sleep(2200); }
await sleep(1000);

await cdp("Page.stopScreencast");
const end = Date.now();
// Each frame stays on screen until the next one arrived.
const lines = stamps.map(([name, at], i) => `file '${name}'\nduration ${(((stamps[i + 1]?.[1] ?? end) - at) / 1000).toFixed(3)}`);
if (stamps.length) lines.push(`file '${stamps[stamps.length - 1][0]}'`);
writeFileSync(join(OUT, "frames.txt"), lines.join("\n"));
console.log(JSON.stringify({ frames: frame, seconds: Number(((end - t0) / 1000).toFixed(1)), dir: OUT }));
ws.close();
chrome.kill();
// ffmpeg -f concat -safe 0 -i <dir>/frames.txt -vf "fps=30,scale=780:-2" -c:v libx264 -pix_fmt yuv420p out.mp4
