import json
import pathlib
import subprocess
import wave
import numpy as np

PROJ = pathlib.Path(__file__).resolve().parent.parent
WORKSPACE = PROJ.parent.parent
TL_PATH = PROJ / "render-timeline.json"
SILENT_MP4 = PROJ / "video_silent.mp4"
FINAL_MP4 = WORKSPACE / "电子双缝干涉_暖白演播版.mp4"

SR = 48000

def write_wav_stereo(path: pathlib.Path, left: np.ndarray, right: np.ndarray):
    stereo = np.stack([left, right], axis=1)
    pcm = np.clip(stereo * 32767.0, -32768, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())

def gen_bgm(duration: float, out_wav: pathlib.Path):
    n = int(np.ceil(duration * SR))
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(42)

    def midi_hz(m):
        return 440.0 * (2.0 ** ((m - 69) / 12.0))

    # 温暖克制的学术纪录片和弦进行：Cmaj9 - Am9 - Fmaj7 - G6
    chords = [
        [48, 55, 60, 62, 64, 71],
        [45, 52, 57, 60, 64, 71],
        [41, 48, 53, 57, 60, 64],
        [43, 50, 55, 59, 64, 67],
    ]
    pad = np.zeros(n, dtype=np.float64)
    seg = 6.5
    for k in range(int(duration / seg) + 2):
        t0 = k * seg
        i0 = int(max(0, t0 - 1.4) * SR)
        i1 = min(n, int((t0 + seg + 2.2) * SR))
        if i0 >= n:
            break
        tt = t[i0:i1] - t0
        env = np.clip((tt + 1.4) / 2.8, 0, 1) * np.clip((seg + 2.2 - tt) / 2.8, 0, 1)
        for m in chords[k % len(chords)]:
            f = midi_hz(m)
            for det in (-0.1, 0.0, 0.11):
                ph = rng.uniform(0, 2 * np.pi)
                amp = 0.42 if m < 52 else 0.24
                pad[i0:i1] += env * np.sin(2 * np.pi * f * (1 + det / 100.0) * tt + ph) * amp

    # 温和包络与淡入淡出
    pad *= 1.0 + 0.12 * np.sin(2 * np.pi * 0.12 * t)
    fade = np.clip(t / 2.0, 0, 1) * np.clip((duration - t) / 2.5, 0, 1)
    pad *= fade
    pad /= (np.max(np.abs(pad)) + 1e-9)
    pad *= 0.42
    write_wav_stereo(out_wav, pad, np.roll(pad, 220))

def main():
    tl = json.loads(TL_PATH.read_text(encoding="utf-8"))
    segs = tl["segments"]
    total_dur = float(tl["totalDur"])

    bgm_wav = PROJ / "tmp_bgm.wav"
    voice_wav = PROJ / "tmp_voice.wav"
    mix_wav = PROJ / "tmp_mix.wav"

    gen_bgm(total_dur, bgm_wav)

    # 拼装 10 段配音到精确时间轴（每步开始后 +0.18s 启口，与画面进入同步）
    inputs = []
    filters = []
    mix_tags = []
    cursor = 0.0
    for idx, seg in enumerate(segs):
        mp3 = PROJ / "public" / "audio" / seg["audio"]
        inputs += ["-i", str(mp3)]
        delay_ms = int(round((cursor + 0.18) * 1000))
        filters.append(f"[{idx}:a]adelay={delay_ms}|{delay_ms}[a{idx}]")
        mix_tags.append(f"[a{idx}]")
        cursor += float(seg["stepDur"])

    voice_fc = (
        ";".join(filters)
        + f";{''.join(mix_tags)}amix=inputs={len(segs)}:normalize=0,"
        + "highpass=f=85,equalizer=f=3200:t=q:w=1.0:g=2.0,"
        + "acompressor=threshold=-18dB:ratio=2.8:attack=5:release=80,"
        + f"aformat=channel_layouts=stereo,apad=whole_dur={total_dur:.3f},atrim=0:{total_dur:.3f},"
        + "loudnorm=I=-16:TP=-1.5[out]"
    )

    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", voice_fc, "-map", "[out]", "-ar", str(SR), str(voice_wav)],
        check=True,
    )

    # 配音压低背景音乐（sidechain ducking）后混音
    mix_fc = (
        "[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asplit[v1][v2];"
        "[v2]atrim=start=0.15,asetpts=PTS-STARTPTS,apad[key];"
        "[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=0.13[m];"
        "[m][key]sidechaincompress=threshold=0.02:ratio=7:attack=20:release=550[md];"
        "[v1][md]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.90[out]"
    )
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(voice_wav), "-i", str(bgm_wav), "-filter_complex", mix_fc, "-map", "[out]", "-ar", str(SR), str(mix_wav)],
        check=True,
    )

    # 封装最终 1080p MP4（兼容所有播放器与网页在线预览）
    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error",
            "-i", str(SILENT_MP4), "-i", str(mix_wav),
            "-map", "0:v", "-map", "1:a",
            "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
            "-shortest", "-movflags", "+faststart",
            str(FINAL_MP4),
        ],
        check=True,
    )

    # 清理临时音频文件
    for f in (bgm_wav, voice_wav, mix_wav):
        f.unlink(missing_ok=True)

    print("FINAL MP4 READY ->", FINAL_MP4)

if __name__ == "__main__":
    main()
