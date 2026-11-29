import ChatTTS, torch, numpy as np, soundfile as sf, json, sys, re, difflib, logging, opencc
logging.disable(logging.WARNING); torch.set_num_threads(2)
spk_seed=int(sys.argv[1]); tag=sys.argv[2]
chat=ChatTTS.Chat(); chat.load(compile=False, source='huggingface')
from faster_whisper import WhisperModel
asr=WhisperModel('small', device='cpu', compute_type='int8'); cc=opencc.OpenCC('t2s')
torch.manual_seed(spk_seed); spk=chat.sample_random_speaker()
lines=json.load(open('lines.json')); res=[]
for i,(txt,ref) in enumerate(lines,1):
    best=None
    for k in range(4):
        torch.manual_seed(100+k)
        p=ChatTTS.Chat.InferCodeParams(spk_emb=spk, temperature=0.1, top_P=0.7, top_K=20)
        w=chat.infer([txt], skip_refine_text=True, params_infer_code=p)[0].squeeze()
        sf.write('tmp.wav', w, 24000)
        hyp=cc.convert(''.join(s.text for s in asr.transcribe('tmp.wav', language='zh')[0]))
        acc=difflib.SequenceMatcher(None, ref, re.sub(r'[^一-鿿]','',hyp)).ratio()
        dur=len(w)/24000
        ok = dur < len(ref)*0.35 + 1.5   # 防止长时间胡言乱语
        if ok and (best is None or acc>best[0]): best=(acc,w,hyp,k)
        if ok and acc>=0.9: break
    sf.write(f'{tag}_{i}.wav', best[1], 24000)
    res.append({'i':i,'acc':round(best[0],2),'dur':round(len(best[1])/24000,2),'try':best[3],'hyp':best[2]})
    print(res[-1], flush=True)
json.dump(res, open(f'{tag}.json','w'), ensure_ascii=False, indent=1)
