"""把 double_slit_film.html 逐帧导出为无声 MP4（1920x1080，30 fps），并导出时间轴 film_timeline.json。
用法: python render_film.py
依赖: pip install playwright && playwright install chromium；系统需安装 ffmpeg"""
import subprocess, json, pathlib
from playwright.sync_api import sync_playwright

FPS = 30
HERE = pathlib.Path(__file__).resolve().parent
url = (HERE / 'double_slit_film.html').as_uri() + '?export=1'
out = HERE / 'film_silent.mp4'
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1920, 'height': 1080})
    pg.goto(url); pg.wait_for_timeout(800)
    film = pg.evaluate('window.FILM')
    (HERE / 'film_timeline.json').write_text(json.dumps(film, ensure_ascii=False, indent=1), encoding='utf-8')
    n = round(film['duration'] * FPS)
    ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', str(FPS), '-i', '-',
                           '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', str(out)], stdin=subprocess.PIPE)
    for i in range(n):
        pg.evaluate(f'renderAt({i / FPS})')
        ff.stdin.write(pg.screenshot(type='jpeg', quality=95))
        if i % 300 == 0: print(f'{i / FPS:.0f}s / {film["duration"]}s', flush=True)
    ff.stdin.close(); ff.wait(); b.close()
print('done ->', out)
