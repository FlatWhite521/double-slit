import { useEffect, useRef, useState } from "react";
import type { ChapterStepProps } from "../../registry/types";
import "./Tune.css";

const H = 6.62607015e-34;
const ME = 9.1093837e-31;
const QE = 1.602176634e-19;
const DIST = 1.0;
const SLIT_A = 0.15e-6;
const XR = 0.8e-3;

const sinc = (z: number) => (Math.abs(z) < 1e-9 ? 1 : Math.sin(z) / z);
const lambdaOf = (U: number) => H / Math.sqrt(2 * ME * QE * U);

function intensity(x: number, U: number, d: number): number {
  const l = lambdaOf(U);
  const env = Math.pow(sinc((Math.PI * SLIT_A * x) / (l * DIST)), 2);
  return Math.pow(Math.cos((Math.PI * d * x) / (l * DIST)), 2) * env;
}

export function Tune({ step }: ChapterStepProps) {
  // 允许自动按步滑到目标值，也允许讲者现场手动拖动调参
  const [voltage, setVoltage] = useState(100);
  const [slitD, setSlitD] = useState(1.0); // μm
  const manualRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    manualRef.current = false;
    const t0 = performance.now();
    let raf = 0;

    const fromU = step === 0 ? 100 : step === 1 ? 100 : 400;
    const toU = step === 0 ? 100 : 400;
    const fromD = step === 2 ? 1.0 : 1.0;
    const toD = step === 2 ? 2.0 : 1.0;

    const animateParams = (now: number) => {
      if (manualRef.current) return;
      const elapsed = Math.max(0, (now - t0) / 1000);
      // 0.35s 停顿后 1.35s 平滑滑向目标值（总耗时 1.7s << 口播 6~7s）
      const u = Math.min(1, Math.max(0, (elapsed - 0.35) / 1.35));
      const ease = u * u * (3 - 2 * u);
      setVoltage(Math.round(fromU + (toU - fromU) * ease));
      setSlitD(Number((fromD + (toD - fromD) * ease).toFixed(2)));
      if (u < 1) raf = requestAnimationFrame(animateParams);
    };

    if (step === 0) {
      setVoltage(100);
      setSlitD(1.0);
    } else {
      raf = requestAnimationFrame(animateParams);
    }
    return () => cancelAnimationFrame(raf);
  }, [step]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    const cs = getComputedStyle(cv);
    const colBg = cs.getPropertyValue("--surface-2").trim();
    const colBase = cs.getPropertyValue("--surface").trim();
    const colText = cs.getPropertyValue("--text").trim();
    const colMute = cs.getPropertyValue("--text-mute").trim();
    const colFaint = cs.getPropertyValue("--text-faint").trim();
    const colRule = cs.getPropertyValue("--rule").trim();
    const colAccent = cs.getPropertyValue("--accent").trim();

    const W = cv.width;
    const H_PX = cv.height;

    ctx.clearRect(0, 0, W, H_PX);
    ctx.fillStyle = colBg;
    ctx.fillRect(0, 0, W, H_PX);

    const padX = 64;
    const stripY = 44;
    const stripH = 148;
    const graphY = stripY + stripH + 42;
    const graphH = H_PX - graphY - 56;
    const plotW = W - padX * 2;
    const mapX = (x: number) => padX + plotW / 2 + (x / XR) * (plotW / 2);

    // 1. 顶部横向干涉条纹带（模拟探测屏正面明暗条纹）
    ctx.fillStyle = colBase;
    ctx.fillRect(padX, stripY, plotW, stripH);

    const cols = 420;
    const colW = plotW / cols;
    const dMeters = slitD * 1e-6;
    for (let i = 0; i < cols; i++) {
      const xv = -XR + ((i + 0.5) / cols) * (2 * XR);
      const val = intensity(xv, voltage, dMeters);
      ctx.fillStyle = colAccent;
      ctx.globalAlpha = 0.06 + val * 0.88;
      ctx.fillRect(padX + i * colW, stripY + 1, colW + 0.6, stripH - 2);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colRule;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(padX, stripY, plotW, stripH);

    // 相邻亮纹间距 Δx 卡尺标尺（位于条纹带正中两峰之间）
    const lam = lambdaOf(voltage);
    const dx = (DIST * lam) / dMeters;
    const c0 = mapX(0);
    const c1 = mapX(dx);
    const calY = stripY + stripH + 22;

    ctx.strokeStyle = colText;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(c0, calY - 8);
    ctx.lineTo(c0, calY + 8);
    ctx.moveTo(c1, calY - 8);
    ctx.lineTo(c1, calY + 8);
    ctx.moveTo(c0, calY);
    ctx.lineTo(c1, calY);
    ctx.stroke();

    ctx.fillStyle = colText;
    ctx.font = `600 18px ${cs.getPropertyValue("--font-mono")}`;
    ctx.textAlign = "left";
    ctx.fillText(`Δx = ${(dx * 1e6).toFixed(1)} μm`, c1 + 14, calY + 6);

    // 2. 下方理论曲线 |ψ(x)|² + 锁定虚线对照
    ctx.strokeStyle = colRule;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(padX, graphY + graphH);
    ctx.lineTo(padX + plotW, graphY + graphH);
    ctx.stroke();

    // 旧曲线作为虚线对比（step 1 对照 U=100V；step 2 对照 U=400V, d=1.00μm）
    if (step >= 1) {
      const refU = step === 1 ? 100 : 400;
      const refD = 1.0e-6;
      ctx.save();
      ctx.strokeStyle = colFaint;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      for (let i = 0; i <= 360; i++) {
        const xv = -XR + (2 * XR * i) / 360;
        const px = mapX(xv);
        const py = graphY + graphH - intensity(xv, refU, refD) * (graphH - 18);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = colMute;
      ctx.font = `500 16px ${cs.getPropertyValue("--font-mono")}`;
      ctx.textAlign = "right";
      ctx.fillText(
        step === 1 ? "虚线参照：U = 100 V, d = 1.00 μm" : "虚线参照：U = 400 V, d = 1.00 μm",
        padX + plotW,
        graphY + 14
      );
    }

    // 当前实线曲线 + 柔和面积填充
    ctx.beginPath();
    for (let i = 0; i <= 360; i++) {
      const xv = -XR + (2 * XR * i) / 360;
      const px = mapX(xv);
      const py = graphY + graphH - intensity(xv, voltage, dMeters) * (graphH - 18);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = colAccent;
    ctx.lineWidth = 3.6;
    ctx.stroke();

    ctx.lineTo(padX + plotW, graphY + graphH);
    ctx.lineTo(padX, graphY + graphH);
    ctx.closePath();
    ctx.fillStyle = colAccent;
    ctx.globalAlpha = 0.08;
    ctx.fill();
    ctx.globalAlpha = 1;

    // 底部刻度
    ctx.fillStyle = colMute;
    ctx.font = `500 16px ${cs.getPropertyValue("--font-mono")}`;
    ctx.textAlign = "center";
    for (const mm of [-0.8, -0.4, 0, 0.4, 0.8]) {
      ctx.fillText(`${mm.toFixed(1)} mm`, mapX(mm * 1e-3), graphY + graphH + 28);
    }
  }, [voltage, slitD, step]);

  const lamPm = lambdaOf(voltage) * 1e12;
  const dxUm = ((DIST * lambdaOf(voltage)) / (slitD * 1e-6)) * 1e6;

  return (
    <div className="tn-root">
      <div className="tn-top">
        <div className="tn-formula-wrap" key={step}>
          <span className="tn-kicker">
            {step === 2 ? "条纹间距公式" : "德布罗意波长"}
          </span>
          <h1 className={`tn-formula-hero ${step === 2 ? "is-highlight" : ""}`}>
            {step === 2 ? "Δx = Dλ / d" : "λ = h / √(2mₑeU)"}
          </h1>
        </div>

        <div className="tn-metric">
          <span className="tn-kicker">波长 λ</span>
          <div className="hero-num tn-metric-val">
            {lamPm.toFixed(1)}
            <span className="tn-metric-unit">pm</span>
          </div>
        </div>

        <div className="tn-metric">
          <span className="tn-kicker">条纹间距 Δx</span>
          <div className="hero-num tn-metric-val is-accent">
            {dxUm.toFixed(1)}
            <span className="tn-metric-unit">μm</span>
          </div>
        </div>
      </div>

      <div className="card tn-canvas-card">
        <canvas ref={canvasRef} width={1660} height={470} className="tn-canvas" />
      </div>

      {step === 0 ? (
        <div className="card tn-constants">
          <span>h = 6.626 × 10⁻³⁴ J·s</span>
          <span>mₑ = 9.109 × 10⁻³¹ kg</span>
          <span>e = 1.602 × 10⁻¹⁹ C</span>
          <span>D = 1.00 m · U = 100 V · d = 1.00 μm</span>
        </div>
      ) : (
        <div className="tn-controls" data-no-advance>
          <div className={`card tn-knob ${step === 1 ? "is-active" : "is-dim"}`}>
            <div className="tn-knob-head">
              <span className="tn-knob-name">加速电压 U</span>
              <span className="tn-knob-read">{voltage} V</span>
            </div>
            <input
              type="range"
              min={50}
              max={500}
              step={10}
              value={voltage}
              className="tn-slider"
              data-no-advance
              onChange={(e) => {
                manualRef.current = true;
                setVoltage(Number(e.target.value));
              }}
            />
            <div className="tn-knob-note">
              <span>50 V</span>
              <span>U 翻 4 倍 → 动量 p 翻倍 → λ 减半</span>
              <span>500 V</span>
            </div>
          </div>

          <div className={`card tn-knob ${step === 2 ? "is-active" : "is-dim"}`}>
            <div className="tn-knob-head">
              <span className="tn-knob-name">缝间距 d</span>
              <span className="tn-knob-read">{slitD.toFixed(2)} μm</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={3.0}
              step={0.05}
              value={slitD}
              className="tn-slider"
              data-no-advance
              onChange={(e) => {
                manualRef.current = true;
                setSlitD(Number(e.target.value));
              }}
            />
            <div className="tn-knob-note">
              <span>0.50 μm</span>
              <span>d 翻倍 → 条纹间距 Δx 缩一半</span>
              <span>3.00 μm</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
