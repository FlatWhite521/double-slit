#!/bin/bash
# 把逐句配音 c_1.wav…c_9.wav 排到时间轴上，与背景音乐、音效混音，再合成进视频。
# 依次运行：python gen.py 1234 m（生成配音）→ 去首尾静音得到 c_i.wav → python music.py → bash mix.sh
S=(0.6 5.4 11.6 17.3 22.3 27.7 33.3 38.9 44.5)   # 每句配音开始时刻，与 double_slit_film.html 中 LINES 一致
inputs=""; filt=""; mix=""
for i in $(seq 1 9); do inputs="$inputs -i c_$i.wav"; ms=$(python3 -c "print(int(${S[$((i-1))]}*1000))"); filt="$filt[$((i-1)):a]adelay=${ms}|${ms}[a$i];"; mix="$mix[a$i]"; done
ffmpeg -y $inputs -filter_complex "${filt}${mix}amix=inputs=9:normalize=0,afftdn=nf=-30,highpass=f=80,equalizer=f=3500:t=q:w=1:g=2.5,acompressor=threshold=-20dB:ratio=3:attack=5:release=80,aformat=channel_layouts=stereo,apad=whole_dur=54.5,atrim=0:54.5,loudnorm=I=-16:TP=-1.5[out]" -map "[out]" -ar 48000 voice.wav
ffmpeg -y -i voice.wav -i music.wav -i sfx.wav -filter_complex "[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asplit[v1][v2];[v2]atrim=start=0.2,asetpts=PTS-STARTPTS,apad[key];[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=0.12[m];[2:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[s];[m][key]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=600[md];[v1][md][s]amix=inputs=3:normalize=0:weights=1 1 0.35:duration=first,alimiter=limit=0.89[out]" -map "[out]" -ar 48000 mix.wav
ffmpeg -y -i ../film_silent.mp4 -i mix.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart ../../电子双缝干涉_演示视频.mp4
