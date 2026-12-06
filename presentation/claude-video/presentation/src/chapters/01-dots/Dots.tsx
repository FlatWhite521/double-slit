import { useEffect, useRef, useState } from "react";
import type { ChapterStepProps } from "../../registry/types";
import "./Dots.css";

// 独立物理模型（来自 article.md §1–§3）
const H = 6.62607015e-34;
const ME = 9.1093837e-31;
const QE = 1.602176634e-19;
const U0 = 100;
const D0 = 1.0e-6;
const DIST = 1.0;
const SLIT_A = 0.15e-6;
const XR = 0.8e-3;
const HIST_BINS = 88;

const sinc = (z: number) => (Math.abs(z) < 1e-9 ? 1 : Math.sin(z) / z);
const LAM = H / Math.sqrt(2 * ME * QE * U0);

function intensity(x: number): number {
  const env = Math.pow(sinc((Math.PI * SLIT_A * x) / (LAM * DIST)), 2);
  return Math.pow(Math.cos((Math.PI * D0 * x) / (LAM * DIST)), 2) * env;
}

// 预构建 CDF 逆采样表与确定性随机电子池（24000 上限）
function buildPool(total: number) {
  const N = 2400;
  const xs = new Float64Array(N + 1);
  const cdf = new Float64Array(N + 1);
  let sum = 0;
  let prev = intensity(-XR);
  xs[0] = -XR;
  for (let i = 1; i <= N; i++) {
    const x = -XR + (2 * XR * i) / N;
    const v = intensity(x);
    sum += 0.5 * (v + prev) * (x - xs[i - 1]);
    xs[i] = x;
    cdf[i] = sum;
    prev = v;
  }
  let seed = 20261202;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const sample = () => {
    const tgt = rand() * sum;
    let lo = 0;
    let hi = N;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (cdf[m] < tgt) lo = m;
      else hi = m;
    }
    return xs[lo] + ((tgt - cdf[lo]) / Math.max(1e-30, cdf[hi] - cdf[lo])) * (xs[hi] - xs[lo]);
  };
  const hx = new Float32Array(total);
  const hy = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    hx[i] = sample();
    hy[i] = rand();
  }
  return { hx, hy };
}

const POOL = buildPool(12000);

export function Dots({ step }: ChapterStepProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [displayN, setDisplayN] = useState(0);

  useEffect(() => {
    if (step === 0) return;
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    const cs = getComputedStyle(cv);
    const colSurface = cs.getPropertyValue("--surface-2").trim() || cs.getPropertyValue("--surface").trim();
    const colBg = cs.getPropertyValue("--surface").trim();
    const colText = cs.getPropertyValue("--text").trim();
    const colMute = cs.getPropertyValue("--text-mute").trim();
    const colRule = cs.getPropertyValue("--rule").trim();
    const colAccent = cs.getPropertyValue("--accent").trim();

    const W = cv.width;
    const H_PX = cv.height;
    let raf = 0;
    const t0 = performance.now();

    // 预分配 88 分箱直方图缓存
    const bins = new Uint32Array(HIST_BINS);

    const draw = (now: number) => {
      const elapsed = Math.max(0, (now - t0) / 1000);

      // 决定当前步的电子数（严格在口播时长内演完）
      let count = 0;
      if (step === 1) {
        // 5 个/秒，前 3.5 秒自然滴落约 18 颗
        count = Math.min(24, Math.floor(1 + elapsed * 5));
      } else if (step === 2) {
        // 2.6 秒内从 24 平滑冲到 12,000 形成清晰条纹
        const u = Math.min(1, elapsed / 2.6);
        const eased = u * u * (3 - 2 * u);
        count = Math.round(24 + eased * (12000 - 24));
      } else {
        count = 12000;
      }
      setDisplayN(count);

      ctx.clearRect(0, 0, W, H_PX);
      ctx.fillStyle = colSurface;
      ctx.fillRect(0, 0, W, H_PX);

      const showCurve = step === 3;
      const curveReveal = showCurve ? Math.min(1, elapsed / 1.45) : 0;

      // 布局：step 1–2 居中大探测屏 + 左侧微弱波前；step 3 屏与右侧直方图+|ψ|² 并列
      const pad = 44;
      const topY = 58;
      const plotH = H_PX - topY - 66;
      const cy = topY + plotH / 2;
      const mapY = (x: number) => cy - (x / XR) * (plotH * 0.45);

      const leftZoneW = showCurve ? 240 : 340;
      const screenX = pad + leftZoneW;
      const screenW = showCurve ? 300 : W - screenX - pad;
      const graphX = screenX + screenW + 44;
      const graphW = W - graphX - pad;

      // 左侧：双缝到探测屏的相干波纹（step 2/3 显示）
      const barrierX = pad + 38;
      const s1Y = cy - 46;
      const s2Y = cy + 46;

      if (step >= 2) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(barrierX + 4, topY, screenX - barrierX - 10, plotH);
        ctx.clip();
        const lamPx = 24;
        const phase = (elapsed * 58) % lamPx;
        const maxR = Math.hypot(screenX - barrierX, plotH * 0.6);
        ctx.lineWidth = 1.6;
        for (let r = phase; r < maxR; r += lamPx) {
          const al = Math.max(0.03, 0.22 * (1 - r / maxR));
          ctx.globalAlpha = al;
          ctx.strokeStyle = colAccent;
          ctx.beginPath();
          ctx.arc(barrierX, s1Y, r, -Math.PI * 0.48, Math.PI * 0.48);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(barrierX, s2Y, r, -Math.PI * 0.48, Math.PI * 0.48);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 双缝挡板
      ctx.fillStyle = colText;
      const gap = 9;
      ctx.fillRect(barrierX - 4, topY, 8, s1Y - gap - topY);
      ctx.fillRect(barrierX - 4, s1Y + gap, 8, s2Y - gap - (s1Y + gap));
      ctx.fillRect(barrierX - 4, s2Y + gap, 8, topY + plotH - (s2Y + gap));

      // 探测屏底板
      ctx.fillStyle = colBg;
      ctx.strokeStyle = colRule;
      ctx.lineWidth = 1.5;
      ctx.fillRect(screenX, topY, screenW, plotH);
      ctx.strokeRect(screenX, topY, screenW, plotH);

      // 绘制电子落点（纯 token 颜色）
      ctx.save();
      ctx.beginPath();
      ctx.rect(screenX + 1, topY + 1, screenW - 2, plotH - 2);
      ctx.clip();

      if (step === 1) {
        // 稀疏单粒子：清晰墨点 + 强调色扩散环
        for (let i = 0; i < count; i++) {
          const px = screenX + 24 + POOL.hy[i] * (screenW - 48);
          const py = mapY(POOL.hx[i]);
          ctx.fillStyle = colText;
          ctx.globalAlpha = 0.92;
          ctx.beginPath();
          ctx.arc(px, py, 5.5, 0, Math.PI * 2);
          ctx.fill();

          const hitTime = i / 5;
          const age = elapsed - hitTime;
          if (age >= 0 && age < 0.85) {
            ctx.strokeStyle = colAccent;
            ctx.globalAlpha = (1 - age / 0.85) * 0.85;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(px, py, 7 + age * 38, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      } else {
        // 上万电子累积成清晰干涉条纹（深墨底片质感）
        ctx.fillStyle = colText;
        ctx.globalAlpha = 0.44;
        for (let i = 0; i < count; i++) {
          const px = screenX + 12 + POOL.hy[i] * (screenW - 24);
          const py = mapY(POOL.hx[i]);
          ctx.fillRect(px - 1.2, py - 1.2, 2.5, 2.5);
        }
      }
      ctx.restore();

      // Step 3: 右侧 88 分箱直方图 + 自绘 |ψ₁+ψ₂|² 曲线
      if (showCurve && graphW > 120) {
        bins.fill(0);
        let maxB = 1;
        for (let i = 0; i < count; i++) {
          const b = Math.floor(((POOL.hx[i] + XR) / (2 * XR)) * HIST_BINS);
          if (b >= 0 && b < HIST_BINS) {
            bins[b]++;
            if (bins[b] > maxB) maxB = bins[b];
          }
        }

        // 基线
        ctx.strokeStyle = colRule;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(graphX, topY);
        ctx.lineTo(graphX, topY + plotH);
        ctx.stroke();

        // 88 分箱直方图（深墨半透明，衬托朱红理论曲线）
        const histReveal = Math.min(1, elapsed / 0.85);
        const binH = (plotH * 0.9) / HIST_BINS;
        ctx.save();
        ctx.fillStyle = colText;
        ctx.globalAlpha = 0.16;
        for (let b = 0; b < HIST_BINS; b++) {
          const xv = -XR + ((b + 0.5) / HIST_BINS) * (2 * XR);
          const bw = (bins[b] / maxB) * (graphW - 24) * histReveal;
          ctx.fillRect(graphX + 2, mapY(xv) - binH / 2, bw, Math.max(2, binH - 1));
        }
        ctx.restore();

        // 理论概率密度红线 |ψ₁+ψ₂|²（使用主题强调色 --accent）
        const steps = 220;
        const limit = Math.max(1, Math.floor(steps * curveReveal));
        ctx.strokeStyle = colAccent;
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let i = 0; i <= limit; i++) {
          const xv = -XR + (2 * XR * i) / steps;
          const px = graphX + 2 + intensity(xv) * (graphW - 24);
          const py = mapY(xv);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();

        // 曲线标注
        ctx.fillStyle = colAccent;
        ctx.font = `600 18px ${cs.getPropertyValue("--font-mono")}`;
        ctx.textAlign = "left";
        ctx.fillText("|ψ₁ + ψ₂|²  (88 bins)", graphX + 6, topY - 18);
      }

      // 探测屏顶部与刻度标注
      ctx.fillStyle = colMute;
      ctx.font = `500 17px ${cs.getPropertyValue("--font-mono")}`;
      ctx.textAlign = "left";
      ctx.fillText("DETECTOR SCREEN · ±0.8 mm", screenX, topY - 18);
      ctx.textAlign = "right";
      ctx.fillText("双缝板 d=1.00μm", screenX - 18, topY + plotH + 34);

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [step]);

  // Step 0: 提问 + 三件套自绘装置图
  if (step === 0) {
    return (
      <div className="dt-root">
        <div className="dt-intro">
          <div className="dt-question-wrap">
            <h1 className="dt-question">屏上会出现什么？</h1>
            <div className="dt-specs">
              <span>加速电压 <strong>U = 100 V</strong></span>
              <span>缝间距 <strong>d = 1.00 μm</strong></span>
              <span>屏距 <strong>D = 1.00 m</strong></span>
              <span>单缝宽 <strong>a = 0.15 μm</strong></span>
            </div>
          </div>

          <div className="card dt-diagram-card">
            <svg className="dt-svg" viewBox="0 0 1540 360" fill="none">
              {/* 光轴基准线 */}
              <line
                x1="120" y1="180" x2="1420" y2="180"
                stroke="var(--rule)" strokeWidth="2" strokeDasharray="8 8"
              />
              {/* 电子枪 */}
              <rect
                x="110" y="128" width="146" height="104" rx="6"
                fill="var(--surface)" stroke="var(--text)" strokeWidth="3"
                className="dt-draw-path"
              />
              <rect x="256" y="158" width="20" height="44" fill="var(--accent)" />
              <text x="183" y="274" textAnchor="middle" className="dt-svg-label">电子枪</text>
              <text x="183" y="302" textAnchor="middle" className="dt-svg-accent">一次仅发射 1 个电子</text>

              {/* 入射单电子路径 */}
              <path
                d="M 284 180 L 675 180"
                stroke="var(--accent)" strokeWidth="3"
                className="dt-draw-path"
              />
              <circle cx="480" cy="180" r="8" fill="var(--accent)" />

              {/* 双缝板 */}
              <rect x="690" y="32" width="14" height="98" fill="var(--text)" />
              <rect x="690" y="152" width="14" height="56" fill="var(--text)" />
              <rect x="690" y="230" width="14" height="98" fill="var(--text)" />
              <text x="697" y="354" textAnchor="middle" className="dt-svg-label">双缝板</text>
              <text x="735" y="186" className="dt-svg-mono">d = 1.00 μm</text>

              {/* 两条可能路径虚线 */}
              <path
                d="M 706 141 Q 980 120 1280 154"
                stroke="var(--accent)" strokeWidth="2" strokeDasharray="6 6" opacity="0.65"
                className="dt-draw-path"
              />
              <path
                d="M 706 219 Q 980 240 1280 154"
                stroke="var(--accent)" strokeWidth="2" strokeDasharray="6 6" opacity="0.65"
                className="dt-draw-path"
              />

              {/* 探测屏 */}
              <rect
                x="1286" y="32" width="136" height="296" rx="6"
                fill="var(--surface)" stroke="var(--text)" strokeWidth="3"
                className="dt-draw-path"
              />
              <text x="1354" y="194" textAnchor="middle" className="dt-svg-accent" style={{ fontSize: "48px" }}>?</text>
              <text x="1354" y="354" textAnchor="middle" className="dt-svg-label">探测屏</text>
            </svg>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dt-root">
      <div className="dt-stage">
        <div className="card dt-canvas-panel">
          <canvas ref={canvasRef} width={1160} height={760} className="dt-canvas" />
        </div>

        <div className="dt-side" key={step}>
          <div className="dt-count-block">
            <span className="dt-caption">已探测电子数 N</span>
            <div className="hero-num dt-count-num">{displayN.toLocaleString()}</div>
          </div>

          <hr className="rule" />

          {step === 1 && (
            <>
              <h2 className="dt-phase-title">随机落点</h2>
              <p className="dt-phase-sub">
                每个电子打到屏上都只是一个局部亮点，位置完全不可预测。
              </p>
              <div className="card dt-formula-box">
                <div className="dt-meta-list">
                  <div className="dt-meta-row"><span>发射速率</span><b>5 个 / 秒</b></div>
                  <div className="dt-meta-row tr-rule"><span>单次表现</span><b>粒子性</b></div>
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <h2 className="dt-phase-title">干涉条纹</h2>
              <p className="dt-phase-sub">
                电子累积到上万个，明暗相间的条纹从随机落点中浮现出来。
              </p>
              <div className="card dt-formula-box">
                <div className="dt-meta-list">
                  <div className="dt-meta-row"><span>抽样方式</span><b>CDF 逆变换</b></div>
                  <div className="dt-meta-row tr-rule"><span>群体表现</span><b>波动性</b></div>
                </div>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <h2 className="dt-phase-title">概率波</h2>
              <p className="dt-phase-sub">
                单个落点随机，大量统计分布却精确贴合波函数模的平方。
              </p>
              <div className="card dt-formula-box">
                <div className="dt-formula-math">
                  I(x) = cos²(πdx / λD) · sinc²(πax / λD)
                </div>
                <div className="dt-meta-list">
                  <div className="dt-meta-row tr-rule"><span>叠加规律</span><b>|ψ₁ + ψ₂|² 相干干涉</b></div>
                  <div className="dt-meta-row tr-rule"><span>统计分箱</span><b>88 bins · ±0.8 mm</b></div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
