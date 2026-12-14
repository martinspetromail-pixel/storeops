"""Overhead camera over a speckled countertop (like the store's), for Batch Scan detection tests."""
import numpy as np, importlib.util
from PIL import Image, ImageFilter
spec=importlib.util.spec_from_file_location('mv','/home/claude/tests/cam/make_videos.py')
src=open('/home/claude/tests/cam/make_videos.py').read().split('bg=desk()')[0]
ns={};exec(src,ns)
W,H,FPS,paper,place,write=ns['W'],ns['H'],ns['FPS'],ns['paper'],ns['place'],ns['write']
rng=np.random.default_rng(7)
a=np.zeros((H,W,3),np.float32);a[:]=(166,146,128)                 # warm beige counter
a+=rng.normal(0,10,(H,W,1))
for color,dens,size in [((245,243,238),0.10,2),((250,250,250),0.04,4),((235,232,228),0.03,6),((70,55,50),0.05,2),((120,70,70),0.03,3)]:
    n=int(W*H*dens/(size*size))
    ys=rng.integers(0,H-size,n);xs=rng.integers(0,W-size,n)
    for y,x in zip(ys,xs):a[y:y+size,x:x+size]=color
yy,xx=np.mgrid[0:H,0:W];light=0.74+0.24*(1-((xx-W*0.35)**2+(yy-H*0.3)**2)/(W*W*0.9))   # uneven overhead light
a*=np.clip(light,0.62,1.0)[:,:,None]
bg=Image.fromarray(np.clip(a,0,255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))
LIGHT=np.clip(light,0.62,1.0)
def lit(img):
    b=np.asarray(img).astype(np.float32)*LIGHT[:,:,None]*0.96
    b[:, int(W*0.55):int(W*0.70)]*=0.84                         # stand arm shadow
    return Image.fromarray(np.clip(b,0,255).astype(np.uint8))
_place=place
def place(bg,p,cx,cy,angle=0,blur=0):return lit(_place(BG0,p,cx,cy,angle,blur))
BG0=bg;bg=lit(bg)
fr=[]
def hold(img,sec):fr.extend([img]*int(sec*FPS))
A,B=paper(4),paper(5)
hold(bg,1.5)
for k in range(5):fr.append(place(bg,A,270+(5-k)*30,360,4))
hold(place(bg,A,270,360,4),3)
hold(bg,1.5)
for k in range(5):fr.append(place(bg,B,270-(5-k)*30,370,-3))
hold(place(bg,B,270,370,-3),3)
hold(bg,3)
write('/home/claude/tests/cam/speckled.y4m',fr);print('speckled frames',len(fr))
bg.save('/tmp/speckled_bg.png');place(bg,A,270,360,4).save('/tmp/speckled_A.png')
