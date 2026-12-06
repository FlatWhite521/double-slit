import { useEffect, useRef } from "react";
import type { ChapterStepProps } from "../../registry/types";
import "./Which.css";

const H = 6.62607015e-34;
const ME = 9.1093837e-31;
const QE = 1.602176634e-19;
const U0 = 100;
const D0 = 1.0e-6;
const DIST = 1.0;
const SLIT_A = 0.15e-6;
const XR = 0.8e-3;
const LAM = H / Math.sqrt(2 * ME * QE * U0);

const sinc = (z: number) => (Math.abs(z) < 1e-9 ? 1 : Math.sin(z) / z);
const envOf = (x: number) => Math.pow(sinc((Math.PI * SLIT_A * x) / (LAM * DIST)), 2);
const twoOf = (x: number) => Math.pow(Math.cos((Math.PI * D0 * x) / (LAM * DIST)), 2) * envOf(x);

function makePool(fn: (x: number) => number, total: number, seedInit: number) {
  const N = 2000;
  const xs = new Float64Array(N + 1);
  const cdf = new Float64Array(N + 1);
  let sum = 0;
  let prev = fn(-XR);
  xs[0] = -XR;
  for (let i = 1; i <= N; i++) {
    const x = -XR + (2 * XR * i) / N;
    const v = fn(x);
    sum += 0.5 * (v + prev) * (x - xs[i - 1]);
    xs[i] = x;
    cdf[i] = sum;
    prev = v;
  }
  let seed = seedInit;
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

const ENV_POOL = makePool(envOf, 6000, 133701);
const TWO_POOL = makePool(twoOf, 9000, 202602);

export function Which({ step }: ChapterStepProps) {
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const leftDipRef = useRef<HTMLCanvasElement | null>(null);
  const rightDipRef = useRef<HTMLCanvasElement | null>(null);

  // Steps 0 & 1: 单缝遮挡 / 路径探测画布
  useEffect(() => {
    if (step === 2) return;
    const cv = mainCanvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    const cs = getComputedStyle(cv);
    const colSurface = cs.getPropertyValue("--surface-2").trim();
    const colBg = cs.getPropertyValue("--surface").trim();
    const colText = cs.getPropertyValue("--text").trim();
    const colMute = cs.getPropertyValue("--text-mute").trim();
    const colFaint = cs.getPropertyValue("--text-faint").trim();
    const colRule = cs.getPropertyValue("--rule").trim();
    const colAccent = cs.getPropertyValue("--accent").trim();

    const W = cv.width;
    const H_PX = cv.height;
    const t0 = performance.now();
    let raf = 0;

    const draw = (now: number) => {
      const elapsed = Math.max(0, (now - t0) / 1000);
      ctx.clearRect(0, 0, W, H_PX);
      ctx.fillStyle = colSurface;
      ctx.fillRect(0, 0, W, H_PX);

      const topY = 58;
      const plotH = H_PX - topY - 58;
      const cy = topY + plotH / 2;
      const mapY = (x: number) => cy - (x / XR) * (plotH * 0.45);

      const barrierX = 110;
      const screenX = 430;
      const screenW = 190;
      const graphX = 660;
      const graphW = W - graphX - 42;
      const s1Y = cy - 52;
      const s2Y = cy + 52;
      const gap = 10;

      // 波前渲染（step 0: 仅上缝出射；step 1: 双缝非相干虚实两列波）
      ctx.save();
      ctx.beginPath();
      ctx.rect(barrierX + 6, topY, screenX - barrierX - 12, plotH);
      ctx.clip();
      const lamPx = 26;
      const ph = (elapsed * 56) % lamPx;
      const maxR = Math.hypot(screenX - barrierX, plotH * 0.6);
      for (let r = ph; r < maxR; r += lamPx) {
        const al = Math.max(0.03, 0.24 * (1 - r / maxR));
        ctx.strokeStyle = colAccent;
        ctx.globalAlpha = al;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(barrierX, s1Y, r, -Math.PI * 0.48, Math.PI * 0.48);
        ctx.stroke();

        if (step === 1) {
          ctx.save();
          ctx.setLineDash([6, 6]);
          ctx.strokeStyle = colMute;
          ctx.globalAlpha = al * 0.9;
          ctx.beginPath();
          ctx.arc(barrierX, s2Y, r + 9, -Math.PI * 0.48, Math.PI * 0.48);
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();

      // 双缝板
      ctx.fillStyle = colText;
      ctx.fillRect(barrierX - 5, topY, 10, s1Y - gap - topY);
      ctx.fillRect(barrierX - 5, s1Y + gap, 10, s2Y - gap - (s1Y + gap));
      ctx.fillRect(barrierX - 5, s2Y + gap, 10, topY + plotH - (s2Y + gap));

      // Step 0: 平滑滑落的挡板盖住下缝
      if (step === 0) {
        const slide = Math.min(1, elapsed / 0.55);
        const eased = 1 - Math.pow(1 - slide, 3);
        ctx.fillStyle = colAccent;
        ctx.fillRect(barrierX - 9, s2Y - gap - 4, 18, (gap * 2 + 8) * eased);
        ctx.font = `600 17px ${cs.getPropertyValue("--font-body")}`;
        ctx.fillStyle = colAccent;
        ctx.textAlign = "left";
        ctx.fillText("已遮挡", barrierX + 18, s2Y + 6);
      }

      // Step 1: 上缝旁脉冲路径探测器
      if (step === 1) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 7);
        ctx.fillStyle = colAccent;
        ctx.fillRect(barrierX + 14, s1Y - 34, 24, 16);
        ctx.strokeStyle = colAccent;
        ctx.globalAlpha = 0.25 + pulse * 0.65;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(barrierX + 26, s1Y - 8, 12 + pulse * 14, 0.2, Math.PI - 0.2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.font = `600 17px ${cs.getPropertyValue("--font-body")}`;
        ctx.fillStyle = colAccent;
        ctx.textAlign = "left";
        ctx.fillText("路径探测器", barrierX + 46, s1Y - 20);
      }

      // 探测屏 + 单包络落点快速累积（1.8s 演完）
      ctx.fillStyle = colBg;
      ctx.strokeStyle = colRule;
      ctx.lineWidth = 1.5;
      ctx.fillRect(screenX, topY, screenW, plotH);
      ctx.strokeRect(screenX, topY, screenW, plotH);

      const u = Math.min(1, elapsed / 1.8);
      const count = Math.round(u * u * (3 - 2 * u) * (step === 0 ? 3200 : 5400));
      ctx.save();
      ctx.beginPath();
      ctx.rect(screenX + 1, topY + 1, screenW - 2, plotH - 2);
      ctx.clip();
      ctx.fillStyle = colAccent;
      ctx.globalAlpha = 0.42;
      for (let i = 0; i < count; i++) {
        const px = screenX + 10 + ENV_POOL.hy[i] * (screenW - 20);
        const py = mapY(ENV_POOL.hx[i]);
        ctx.fillRect(px - 1.2, py - 1.2, 2.4, 2.4);
      }
      ctx.restore();

      // 右侧对比曲线：虚线双缝干涉 vs 实线平滑包络（1/4 或 1/2 峰值）
      ctx.strokeStyle = colRule;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(graphX, topY);
      ctx.lineTo(graphX, topY + plotH);
      ctx.stroke();

      const uw = graphW - 18;
      // 消失的双缝干涉虚线参照
      ctx.save();
      ctx.strokeStyle = colFaint;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      for (let i = 0; i <= 220; i++) {
        const xv = -XR + (2 * XR * i) / 220;
        const px = graphX + 2 + twoOf(xv) * uw;
        const py = mapY(xv);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();

      // 当前无条纹平滑分布
      const peakScale = step === 0 ? 0.25 : 0.5;
      ctx.strokeStyle = colAccent;
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      for (let i = 0; i <= 220; i++) {
        const xv = -XR + (2 * XR * i) / 220;
        const px = graphX + 2 + envOf(xv) * peakScale * uw;
        const py = mapY(xv);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // 顶部标题
      ctx.fillStyle = colMute;
      ctx.font = `500 16px ${cs.getPropertyValue("--font-mono")}`;
      ctx.textAlign = "left";
      ctx.fillText("SCREEN", screenX, topY - 16);
      ctx.fillText(step === 0 ? "|ψ₁|² (峰值 1/4)" : "|ψ₁|² + |ψ₂|² (峰值 1/2)", graphX, topY - 16);

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [step]);

  // Step 2: 终章双联画（左：单电子随机滴落；右：上万电子条纹 + |ψ|²）
  useEffect(() => {
    if (step !== 2) return;
    const lc = leftDipRef.current;
    const rc = rightDipRef.current;
    if (!lc || !rc) return;
    const lctx = lc.getContext("2d");
    const rctx = rc.getContext("2d");
    if (!lctx || !rctx) return;

    const cs = getComputedStyle(lc);
    const colSurface = cs.getPropertyValue("--surface-2").trim();
    const colText = cs.getPropertyValue("--text").trim();
    const colMute = cs.getPropertyValue("--text-mute").trim();
    const colAccent = cs.getPropertyValue("--accent").trim();
    const fontBody = cs.getPropertyValue("--font-body");

    const t0 = performance.now();
    let raf = 0;

    // 右图静态渲染一次（9000 落点 + 理论曲线）
    const RW = rc.width;
    const RH = rc.height;
    rctx.fillStyle = colSurface;
    rctx.fillRect(0, 0, RW, RH);
    rctx.fillStyle = colText;
    rctx.font = `700 26px ${fontBody}`;
    rctx.fillText("群体分布 · 波动性", 32, 48);
    rctx.fillStyle = colMute;
    rctx.font = `500 19px ${fontBody}`;
    rctx.fillText("上万电子累积，严格贴合 |ψ₁ + ψ₂|²", 32, 80);

    rctx.fillStyle = colText;
    rctx.globalAlpha = 0.34;
    for (let i = 0; i < TWO_POOL.hx.length; i++) {
      const px = RW / 2 + (TWO_POOL.hx[i] / XR) * (RW * 0.44);
      const py = 110 + TWO_POOL.hy[i] * (RH - 146);
      rctx.fillRect(px - 1.1, py - 1.1, 2.2, 2.2);
    }
    rctx.globalAlpha = 1;
    rctx.strokeStyle = colAccent;
    rctx.lineWidth = 3.6;
    rctx.beginPath();
    for (let i = 0; i <= 220; i++) {
      const xv = -XR + (2 * XR * i) / 220;
      const px = RW / 2 + (xv / XR) * (RW * 0.44);
      const py = RH - 34 - twoOf(xv) * 240;
      if (i === 0) rctx.moveTo(px, py);
      else rctx.lineTo(px, py);
    }
    rctx.stroke();

    // 左图逐颗滴落动画
    const LW = lc.width;
    const LH = lc.height;
    const drawLeft = (now: number) => {
      const elapsed = Math.max(0, (now - t0) / 1000);
      lctx.fillStyle = colSurface;
      lctx.fillRect(0, 0, LW, LH);
      lctx.fillStyle = colText;
      lctx.font = `700 26px ${fontBody}`;
      lctx.fillText("单个事件 · 粒子性", 32, 48);
      lctx.fillStyle = colMute;
      lctx.font = `500 19px ${fontBody}`;
      lctx.fillText("每次探测只留下一个孤立亮点", 32, 80);

      const n = Math.min(28, Math.floor(1 + elapsed * 3.5));
      for (let i = 0; i < n; i++) {
        const px = LW / 2 + (TWO_POOL.hx[i] / XR) * (LW * 0.44);
        const py = 110 + TWO_POOL.hy[i] * (LH - 146);
        lctx.fillStyle = colAccent;
        lctx.beginPath();
        lctx.arc(px, py, 5, 0, Math.PI * 2);
        lctx.fill();

        const age = elapsed - i / 3.5;
        if (age >= 0 && age < 0.75) {
          lctx.strokeStyle = colText;
          lctx.globalAlpha = (1 - age / 0.75) * 0.7;
          lctx.lineWidth = 1.8;
          lctx.beginPath();
          lctx.arc(px, py, 6 + age * 30, 0, Math.PI * 2);
          lctx.stroke();
          lctx.globalAlpha = 1;
        }
      }
      raf = requestAnimationFrame(drawLeft);
    };
    raf = requestAnimationFrame(drawLeft);
    return () => cancelAnimationFrame(raf);
  }, [step]);

  if (step === 2) {
    return (
      <div className="wh-root">
        <div className="wh-finale">
          <div className="wh-finale-head">
            <h1 className="wh-hero-word">波粒二象性</h1>
            <p className="wh-hero-sub">个体随机呈现粒子，群体分布服从波函数</p>
          </div>

          <div className="wh-diptych">
            <div className="card wh-dip-card">
              <canvas ref={leftDipRef} width={800} height={440} className="wh-dip-canvas" />
            </div>
            <div className="card wh-dip-card">
              <canvas ref={rightDipRef} width={800} height={440} className="wh-dip-canvas" />
            </div>
          </div>

          <div className="wh-regimes">
            <div className="card wh-regime-item">
              <span className="wh-regime-eq">|ψ₁ + ψ₂|²</span>
              <span className="wh-regime-label">双缝相干干涉 · 明暗条纹</span>
            </div>
            <div className="card wh-regime-item">
              <span className="wh-regime-eq">|ψ₁|²</span>
              <span className="wh-regime-label">挡住一缝 · 单缝衍射包络</span>
            </div>
            <div className="card wh-regime-item">
              <span className="wh-regime-eq">|ψ₁|² + |ψ₂|²</span>
              <span className="wh-regime-label">路径探测 · 退相干无条纹</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="wh-root">
      <div className="wh-grid">
        <div className="card wh-canvas-card">
          <canvas ref={mainCanvasRef} width={960} height={760} className="wh-canvas" />
        </div>

        <div className="wh-panel" key={step}>
          <span className="wh-kicker">
            {step === 0 ? "挡住一条缝" : "双缝全开 · 路径观测"}
          </span>
          <h1 className="wh-title">
            {step === 0 ? "条纹消失" : "退相干"}
          </h1>

          <div className="wh-eq">
            {step === 0 ? (
              "|ψ₁|²"
            ) : (
              <>
                |ψ₁|² + |ψ₂|²
                <span className="wh-crossed">+ 2 Re(ψ₁*ψ₂)</span>
              </>
            )}
          </div>

          <p className="wh-desc">
            {step === 0
              ? "盖上挡板遮住一条缝，波函数不再相干叠加，屏上只剩下平滑的单缝衍射包络。"
              : "只要用探测器测定电子穿过哪条缝，相干项就会消失，分布退化为经典概率相加。"}
          </p>

          <div className="card wh-stat-box">
            <div className="wh-stat-row">
              <span>中央极大相对强度</span>
              <b>{step === 0 ? "1/4 I₀（单缝）" : "1/2 I₀（非相干）"}</b>
            </div>
            <div className="wh-stat-row tr-rule">
              <span>干涉条纹</span>
              <b>完全消失</b>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
