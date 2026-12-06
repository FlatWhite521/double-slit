import json
import pathlib
import subprocess

proj = pathlib.Path(__file__).resolve().parent.parent
segs = json.loads((proj / "audio-segments.json").read_text(encoding="utf-8"))
timeline = []

for i, seg in enumerate(segs):
    mp3 = proj / "public" / "audio" / seg["audio"]
    tmp = mp3.with_suffix(".tmp.mp3")
    af = "silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_duration=0.25:stop_threshold=-45dB"
    if i > 0:
        af = "atempo=1.09," + af
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error", "-i", str(mp3),
        "-af", af, "-c:a", "libmp3lame", "-b:a", "192k", str(tmp)
    ], check=True)
    tmp.replace(mp3)
    dur = float(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", str(mp3)
    ], text=True).strip())
    step_dur = round(max(dur + 0.45, 3.3), 3)
    timeline.append({
        "chapter": seg["chapter"],
        "step": seg["step"],
        "audio": seg["audio"],
        "text": seg["text"],
        "audioDur": round(dur, 3),
        "stepDur": step_dur,
    })
    print(f"[{seg['chapter']}/{seg['step']}] audio={dur:.2f}s step={step_dur:.2f}s")

total = round(sum(t["stepDur"] for t in timeline), 2)
(proj / "render-timeline.json").write_text(
    json.dumps({"totalDur": total, "segments": timeline}, ensure_ascii=False, indent=2),
    encoding="utf-8",
)
print(f"Total video duration: {total:.2f}s")
