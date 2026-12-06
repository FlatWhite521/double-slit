import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import puppeteer from "puppeteer-core";

const FPS = 30;
const PROJ = path.resolve(import.meta.dirname, "..");
const DIST = path.join(PROJ, "dist");
const TIMELINE_PATH = path.join(PROJ, "render-timeline.json");
const OUT_SILENT = path.join(PROJ, "video_silent.mp4");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".mp3": "audio/mpeg",
  ".json": "application/json",
};

function startStaticServer(): Promise<{ server: http.Server; port: number }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      let filePath = path.join(DIST, urlPath === "/" ? "index.html" : urlPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST, "index.html");
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 5179;
      resolve({ server, port });
    });
  });
}

function findChrome(): string {
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error("Chrome or Edge executable not found");
}

interface Segment {
  chapter: string;
  step: number;
  audio: string;
  text: string;
  audioDur: number;
  stepDur: number;
}

async function main() {
  const tl = JSON.parse(fs.readFileSync(TIMELINE_PATH, "utf-8")) as {
    totalDur: number;
    segments: Segment[];
  };
  const { server, port } = await startStaticServer();
  const executablePath = findChrome();
  console.log(`Serving dist on http://127.0.0.1:${port}, Chrome: ${executablePath}`);

  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ["--window-size=1920,1080", "--disable-gpu-sandbox", "--autoplay-policy=no-user-gesture-required"],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });

  // 注入纯 JS 字符串确定性虚拟时钟（避免 tsx 编译 helper 干扰 evaluateOnNewDocument）
  await page.evaluateOnNewDocument(`
    (function () {
      window.__vt = 0;
      var nextId = 1;
      var rafMap = new Map();
      var animStart = new WeakMap();

      try {
        performance.now = function () { return window.__vt; };
      } catch (e) {
        Object.defineProperty(performance, "now", {
          configurable: true,
          value: function () { return window.__vt; }
        });
      }

      window.requestAnimationFrame = function (cb) {
        var id = nextId++;
        rafMap.set(id, cb);
        return id;
      };
      window.cancelAnimationFrame = function (id) {
        rafMap.delete(id);
      };

      window.__stepFrame = function (vtMs) {
        window.__vt = vtMs;
        if (document.getAnimations) {
          var anims = document.getAnimations();
          for (var i = 0; i < anims.length; i++) {
            var anim = anims[i];
            if (!animStart.has(anim)) animStart.set(anim, vtMs);
            try {
              anim.pause();
              anim.currentTime = Math.max(0, vtMs - animStart.get(anim));
            } catch (err) {}
          }
        }
        var entries = Array.from(rafMap.entries());
        rafMap.clear();
        for (var j = 0; j < entries.length; j++) {
          try { entries[j][1](vtMs); } catch (err) {}
        }
      };
    })();
  `);

  // 清空旧游标后加载第一幕
  await page.goto(`http://127.0.0.1:${port}/?sub=1`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => { localStorage.clear(); });
  await page.goto(`http://127.0.0.1:${port}/?sub=1`, { waitUntil: "domcontentloaded" });
  await new Promise((r) => setTimeout(r, 900));
  await page.evaluate(() => document.fonts?.ready).catch(() => {});

  // 启动 ffmpeg 管道接收 30fps 1080p 帧流
  const ff = spawn("ffmpeg", [
    "-y",
    "-loglevel", "error",
    "-f", "image2pipe",
    "-vcodec", "mjpeg",
    "-framerate", String(FPS),
    "-i", "-",
    "-c:v", "libx264",
    "-preset", "medium",
    "-crf", "17",
    "-pix_fmt", "yuv420p",
    OUT_SILENT,
  ]);

  ff.stderr.on("data", (d) => process.stderr.write(d));

  let vtMs = 0;
  const dtMs = 1000 / FPS;
  let totalFrames = 0;

  for (let s = 0; s < tl.segments.length; s++) {
    const seg = tl.segments[s]!;
    const frames = Math.round(seg.stepDur * FPS);
    console.log(`Rendering [${s + 1}/${tl.segments.length}] ${seg.chapter}/${seg.step} (${seg.stepDur}s, ${frames} frames)`);

    for (let f = 0; f < frames; f++) {
      await page.evaluate((t) => {
        (window as unknown as { __stepFrame: (ms: number) => void }).__stepFrame(t);
      }, vtMs);

      const buf = (await page.screenshot({ type: "jpeg", quality: 92 })) as Buffer;
      if (!ff.stdin.write(buf)) {
        await new Promise<void>((r) => ff.stdin.once("drain", () => r()));
      }
      vtMs += dtMs;
      totalFrames++;
    }

    if (s < tl.segments.length - 1) {
      await page.keyboard.press("ArrowRight");
      // 让 React 提交新章节 DOM
      await new Promise((r) => setTimeout(r, 40));
    }
  }

  ff.stdin.end();
  await new Promise<void>((resolve, reject) => {
    ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`))));
  });

  await browser.close();
  server.close();
  console.log(`Rendered ${totalFrames} frames (${(totalFrames / FPS).toFixed(2)}s) -> ${OUT_SILENT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
