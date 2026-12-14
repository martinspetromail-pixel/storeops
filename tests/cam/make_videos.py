"""Synthetic overhead-camera feeds (y4m) for testing hands-free capture."""
import random, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
W,H,FPS=540,720,10
font=ImageFont.load_default()
def paper(seed,w=300,h=400):
    r=random.Random(seed);im=Image.new('RGB',(w,h),(245,245,240));d=ImageDraw.Draw(im)
    d.text((14,10),f'SUPPLIER {seed} LTD',fill=(0,0,0),font=font);d.text((14,26),f'Invoice #{1000+seed}',fill=(0,0,0),font=font)
    y=50
    while y<h-30:
        x=14
        while x<w-60:
            n=r.randint(3,9);d.text((x,y),''.join(r.choice('ABCDEFGHJKLMNP0123456789') for _ in range(n)),fill=(20,20,20),font=font);x+=n*7+10
        y+=r.choice([14,16,18])
    d.rectangle([2,2,w-3,h-3],outline=(200,200,200))
    return im
def desk(seed=0):
    rng=np.random.default_rng(seed);a=np.full((H,W,3),48,np.uint8);a=np.clip(a+rng.integers(-6,6,(H,W,1)),0,255).astype(np.uint8);return Image.fromarray(a)
def place(bg,p,cx,cy,angle=0,blur=0):
    q=p.rotate(angle,expand=True,fillcolor=None).convert('RGBA') if angle else p.convert('RGBA')
    if angle:
        m=Image.new('L',p.size,255).rotate(angle,expand=True);q.putalpha(m)
    if blur:q=q.filter(ImageFilter.GaussianBlur(blur))
    out=bg.copy();out.paste(q,(int(cx-q.width/2),int(cy-q.height/2)),q);return out
def write(path,frames):
    with open(path,'wb') as f:
        f.write(f'YUV4MPEG2 W{W} H{H} F{FPS}:1 Ip A1:1 C420jpeg\n'.encode())
        for im in frames:
            ycc=np.asarray(im.convert('YCbCr'));Y=ycc[:,:,0];Cb=ycc[::2,::2,1];Cr=ycc[::2,::2,2]
            f.write(b'FRAME\n');f.write(Y.tobytes());f.write(Cb.tobytes());f.write(Cr.tobytes())
bg=desk()
# Standard: empty, A still, removed, B still, C swapped in without removal, empty, then A again (same invoice re-placed)
fr=[]
def hold(img,sec):fr.extend([img]*int(sec*FPS))
def jitter(img,sec):
    for i in range(int(sec*FPS)):fr.append(img if i%2 else img.transpose(Image.FLIP_LEFT_RIGHT))
A,B,C=paper(1),paper(2),paper(3)
hold(bg,1.5)
for k in range(5):fr.append(place(bg,A,270+(5-k)*30,360,3))   # sliding in
hold(place(bg,A,270,360,3),3)
hold(bg,1.5)
for k in range(5):fr.append(place(bg,B,270-(5-k)*30,370,-2))
hold(place(bg,B,270,370,-2),3)
for k in range(4):fr.append(place(bg,C,270+(4-k)*40,360,1))     # C slides over B without B leaving
hold(place(bg,C,270,360,1),3)
hold(bg,1.5)
hold(place(bg,A,265,350,2),3)
hold(bg,3)
write('/home/claude/tests/cam/standard.y4m',fr);print('standard frames',len(fr))
# Long receipt sliding up through the frame in 3 stops (~28% overlap)
R=paper(9,280,1500);fr=[]
hold(bg,1.2)
stops=[0,1,2]
top0=40
step=int(H*0.72)
for i,s in enumerate(stops):
    cy=top0+R.height/2-s*step
    if i:
        prev=top0+R.height/2-(s-1)*step
        for k in range(1,8):fr.append(place(bg,R,270,prev+(cy-prev)*k/7))
    hold(place(bg,R,270,cy),3)
hold(bg,3)
write('/home/claude/tests/cam/long.y4m',fr);print('long frames',len(fr))
