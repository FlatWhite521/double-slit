import numpy as np, soundfile as sf, json
sr=48000; tl=json.load(open('../film_timeline.json',encoding='utf-8'))
T=tl['duration']; n=int(T*sr); t=np.arange(n)/sr
rng=np.random.default_rng(3)
def note(f): return 440*2**((f-69)/12)
# 和弦进行：Am9 – Fmaj7 – Cmaj7/E – G6sus，每 6.8 秒一换
chords=[[45,52,57,60,64,71],[41,48,53,57,64,69],[40,48,55,59,64,67],[43,50,55,62,64,69]]
pad=np.zeros(n); seg=6.8
for k in range(int(T/seg)+2):
    t0=k*seg; ch=chords[k%4]
    i0=int(max(0,(t0-1.5))*sr); i1=min(n,int((t0+seg+2.5)*sr))
    if i0>=n: break
    tt=t[i0:i1]-t0
    env=np.clip((tt+1.5)/3.0,0,1)*np.clip((seg+2.5-tt)/3.0,0,1)
    for m in ch:
        f=note(m)
        for det in (-0.12,0.0,0.13):
            ph=rng.uniform(0,2*np.pi)
            pad[i0:i1]+=env*np.sin(2*np.pi*f*(1+det/100)*tt+ph)*(0.5 if m<50 else 0.28)
# 柔化：简单一阶低通 + 慢速颤动
from scipy.signal import butter, sosfilt
pad=sosfilt(butter(2,1800,'low',fs=sr,output='sos'),pad)
pad*=1+0.15*np.sin(2*np.pi*0.11*t)
# 低频长音
pad+=0.35*np.sin(2*np.pi*note(33)*t)*np.clip(t/4,0,1)
fade=np.clip(t/2.5,0,1)*np.clip((T-t)/3.0,0,1)
pad*=fade; pad/=np.max(np.abs(pad))+1e-9; pad*=0.5
sf.write('music.wav', np.stack([pad, np.roll(pad,240)],1), sr)
# 音效：电子落点的“滴”声 + 转场的气流声
sfx=np.zeros(n)
for i,ht in enumerate(tl['hitSounds']):
    i0=int(ht*sr); L=int(0.12*sr)
    if i0+L>=n: continue
    tt=np.arange(L)/sr; f=2200+300*((i*7)%5)
    sfx[i0:i0+L]+=np.sin(2*np.pi*f*tt)*np.exp(-tt/0.018)*0.5+np.sin(2*np.pi*f*2.01*tt)*np.exp(-tt/0.008)*0.15
cuts=[5.0,11.2,17.0,22.0,27.4,33.0,38.6,44.2,51.4]
noise=rng.standard_normal(n)
wh=sosfilt(butter(2,[300,3000],'band',fs=sr,output='sos'),noise)
for ct in cuts:
    i0=int((ct-0.6)*sr); i1=int((ct+0.3)*sr); tt=(np.arange(i1-i0)/sr)-0.6
    env=np.where(tt<0, np.exp(-((tt)/0.28)**2), np.exp(-tt/0.08))
    sfx[i0:i1]+=wh[i0:i1]*env*0.12
sf.write('sfx.wav', np.stack([sfx,sfx],1), sr)
print('ok', T)
