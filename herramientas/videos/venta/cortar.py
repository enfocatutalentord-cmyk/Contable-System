# Recorta de cada audio la instrucción que la voz a veces lee antes de la frase (transcripción local con faster-whisper).
# Uso: python cortar.py <carpeta venta>
import sys,os,json,subprocess,re,unicodedata,shutil
import numpy as np
from faster_whisper import WhisperModel
base=sys.argv[1]; voz=os.path.join(base,"salida","voz"); crudo=os.path.join(base,"salida","voz-cruda")
if not os.path.exists(crudo): shutil.copytree(voz,crudo)
m=WhisperModel("small",device="cpu",compute_type="int8")
def pcm(f): return np.frombuffer(subprocess.run(["ffmpeg","-v","error","-i",f,"-ac","1","-ar","16000","-f","f32le","-"],capture_output=True).stdout,np.float32)
def n(w): return re.sub(r"[^a-z0-9]","",unicodedata.normalize("NFD",w.lower()).encode("ascii","ignore").decode())
def palabras(a):
    s,_=m.transcribe(a,language="es",word_timestamps=True)
    return [w for x in s for w in x.words]
for i,t in json.load(open(os.path.join(base,"escenas.json"),encoding="utf-8")):
    f=os.path.join(crudo,i+".mp3"); ws=palabras(pcm(f))
    ini=[n(x) for x in t.split()[:3]]
    k=[j for j in range(len(ws)-2) if [n(w.word) for w in ws[j:j+3]]==ini]
    assert k, (i,[w.word for w in ws])
    j=k[-1]; desde=max(0,ws[j].start-0.25)
    if j: desde=max(desde,(ws[j-1].end+ws[j].start)/2)
    sal=os.path.join(voz,i+".mp3")
    subprocess.run(["ffmpeg","-v","error","-y","-i",f,"-ss",f"{desde:.3f}","-af","afade=t=in:d=0.04,silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse","-b:a","96k",sal],check=True)
    a=pcm(sal); print(i,round(len(a)/16000,1),"".join(w.word for w in palabras(a)).strip(),flush=True)
