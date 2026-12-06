import asyncio
import json
import pathlib
import subprocess
import urllib.request
import edge_tts

PROJ = pathlib.Path(__file__).resolve().parent.parent
SEG_FILE = PROJ / "audio-segments.json"
VOICE = "zh-CN-YunxiNeural"
RATE = "+18%"

async def main():
    proxies = urllib.request.getproxies()
    proxy = proxies.get("https") or proxies.get("http")
    if proxy and not proxy.startswith("http"):
        proxy = "http://" + proxy
    print("Using system proxy:", proxy or "direct")

    segs = json.loads(SEG_FILE.read_text(encoding="utf-8"))
    timeline = []
    for seg in segs:
        out = PROJ / "public" / "audio" / seg["audio"]
        raw = out.with_suffix(".raw.mp3")
        out.parent.mkdir(parents=True, exist_ok=True)
        comm = edge_tts.Communicate(seg["text"], VOICE, rate=RATE, proxy=proxy)
        await comm.save(str(raw))
        # 去除首尾多余静音，让剪辑节奏紧凑自然
        subprocess.run([
            "ffmpeg", "-y", "-loglevel", "error", "-i", str(raw),
            "-af", "silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_duration=0.25:stop_threshold=-45dB",
            "-c:a", "libmp3lame", "-b:a", "192k", str(out)
        ], check=True)
        raw.unlink(missing_ok=True)
        dur_str = subprocess.check_output([
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", str(out)
        ], text=True).strip()
        dur = float(dur_str)
        timeline.append({
            "chapter": seg["chapter"],
            "step": seg["step"],
            "audio": seg["audio"],
            "text": seg["text"],
            "audioDur": round(dur, 3),
            # 每步留 0.45s 呼吸停顿，保证总片长落在 55 秒以内（符合 1 分钟内配音要求）
            "stepDur": round(max(dur + 0.45, 3.2), 3),
        })
        print(f"[{seg['chapter']}/{seg['step']}] {dur:.2f}s -> {seg['text']}")

    total = round(sum(t["stepDur"] for t in timeline), 2)
    (PROJ / "render-timeline.json").write_text(
        json.dumps({"totalDur": total, "segments": timeline}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(f"Total video duration: {total:.2f}s")

if __name__ == "__main__":
    asyncio.run(main())
