"""Render the exact RGB565 LVGL frame capture to lossless stills and GIFs."""
from PIL import Image, ImageSequence
from pathlib import Path
import numpy as np, hashlib, json
root=Path(__file__).resolve().parents[1]
out=root/'ui/public/prospector'
check=root/'checks'
inp=root/'firmware/verification/r29'
out.mkdir(parents=True,exist_ok=True)
check.mkdir(exist_ok=True)
log={}
def frames(path):
    dat=np.memmap(path,dtype='<u2',mode='r',shape=(300,240,280))
    assert np.array_equal(dat[0],dat[-1])
    return dat
def rgb(b):
    return Image.fromarray(np.stack([((b>>11)*255+15)//31,((((b>>5)&63)*255)+31)//63,((b&31)*255+15)//31],axis=-1).astype('uint8'))
for role in ('home','work'):
    for scanner in (1,0):
        for large in (0,1):
            paths=[inp/f'{role}-{n}-{scanner}-{large}.raw' for n in (36,48)]
            sig=[hashlib.sha256(p.read_bytes()).hexdigest() for p in paths]
            assert sig[0]==sig[1]
            a=frames(paths[0])
            prefix=role+'-r30'+('' if scanner else '-classic')+('-19' if large else '')
            still=rgb(a[27]);still.save(out/(prefix+'.png'))
            if role=='home' and scanner and not large:
                for i,name in [(27,'Press'),(0,'Idle'),(178,'Nav'),(271,'Game')]:
                    rgb(a[i]).resize((840,720),Image.Resampling.NEAREST).save(check/(name+'-3x.png'))
            ids=[i for i in range(300) if not i or not np.array_equal(a[i-1],a[i])]
            ends=[round(i*3.3)*10 for i in ids+[300]]
            ms=[end-start for start,end in zip(ends,ends[1:])]
            inds=ids[::max(1,len(ids)//18)]+[27,177,205,266]
            palette=rgb(np.vstack(a[inds])).quantize(256,dither=Image.Dither.NONE)
            seq=[rgb(a[i]).quantize(palette=palette,dither=Image.Dither.NONE) for i in ids]
            gif=out/(prefix+'.gif')
            seq[0].save(gif,save_all=True,append_images=seq[1:],duration=ms,loop=0,disposal=1,optimize=False)
            with Image.open(gif) as im:
                assert im.size==(280,240) and im.info['loop']==0 and im.n_frames>65
                assert sum(f.info['duration'] for f in ImageSequence.Iterator(im))==9900
                im.seek(0); start=np.asarray(im.convert('RGB'));im.seek(im.n_frames-1)
                assert np.array_equal(start,np.asarray(im.convert('RGB')))
                log[prefix]=dict(sha256_RGB565_36_and_48=sig[0],raw_frames=len(a),GIF_frames=im.n_frames,ms=9900)
                print(prefix,len(a),im.n_frames,gif.stat().st_size,flush=True)
(check/'frame-checks.json').write_text(json.dumps(log,indent=2)+'\n')
