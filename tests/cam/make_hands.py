"""Overhead camera over the speckled counter with a HAND placing, resting on, adjusting and removing invoices.
Expected (v44zh rules): exactly 2 captures (A once, B once), none with the hand in them, none of the bare counter."""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
src=open('/home/claude/tests/cam/make_speckled.py').read().split('fr=[]')[0]
ns={};exec(src,ns)
W,H,FPS,paper,place,write,bg,lit,BG0=ns['W'],ns['H'],ns['FPS'],ns['paper'],ns['place'],ns['write'],ns['bg'],ns['lit'],ns['BG0']
_rng=np.random.default_rng(3)
def hand(img,tx,ty,spread=0):
    """An arm reaching in from the bottom edge to a hand at (tx,ty)."""
    base=img.copy().convert('RGBA');ov=Image.new('RGBA',(W,H),(0,0,0,0));d=ImageDraw.Draw(ov)
    skin=(214,168,138,255);dark=(186,140,112,255)
    bx=tx+70
    d.polygon([(bx-55,H+5),(bx+55,H+5),(tx+38,ty+30),(tx-38,ty+30)],fill=dark)          # forearm
    d.ellipse([tx-60,ty-55,tx+60,ty+60],fill=skin)                                       # palm
    for i,dx in enumerate([-48,-22,4,30]):                                                # fingers
        d.rounded_rectangle([tx+dx-11,ty-118-(i%2)*10+spread,tx+dx+11,ty-30],radius=10,fill=skin)
    d.rounded_rectangle([tx-92,ty-20,tx-48,ty+6],radius=12,fill=skin)                     # thumb
    ov=ov.filter(ImageFilter.GaussianBlur(1.2))
    out=Image.alpha_composite(base,ov).convert('RGB')
    return lit(out) if False else out
fr=[]
def hold(img,sec):fr.extend([img]*int(sec*FPS))
def move(frames):fr.extend(frames)
A,B=paper(11),paper(12)
withA=lambda cx=270,cy=360:place(bg,A,cx,cy,3)
withB=lambda cx=270,cy=370:place(bg,B,cx,cy,-2)
# 1. empty counter
hold(bg,2.0)
# 2. hand slides invoice A in from the bottom
for k in range(6):cy=360+(6-k)*45;move([hand(place(bg,A,270,cy,3),300,cy+200)])
# 3. hand rests on the bottom of A, perfectly still (hardest case)
hold(hand(withA(),300,560),1.6)
# 4. hand withdraws, A alone -> ONE capture
for k in range(1,6):move([hand(withA(),300+k*10,560+k*60)])
hold(withA(),3.0)
# 5. hand comes back to straighten A, rests on it, leaves again -> no new capture
for k in range(5,0,-1):move([hand(withA(),300+k*10,560+k*60)])
hold(hand(withA(),300,520),1.2)
for k in range(1,6):move([hand(withA(),300+k*10,520+k*60)])
hold(withA(),1.8)
# 6. hand picks A up and hovers, still, over the empty counter -> no capture
for k in range(1,6):move([hand(place(bg,A,270,360+k*50,3),300,560+k*30)])
for k in range(4):move([hand(bg,300,700-k*40)])
hold(hand(bg,300,540),1.6)
for k in range(1,5):move([hand(bg,300,540+k*70)])
hold(bg,1.5)
# 7. invoice B placed quickly, hand leaves -> ONE capture
for k in range(5):cy=370+(5-k)*50;move([hand(place(bg,B,270,cy,-2),300,cy+200)])
for k in range(1,6):move([hand(withB(),300+k*10,570+k*60)])
hold(withB(),3.0)
# 8. removed
for k in range(1,5):move([hand(place(bg,B,270,370+k*60,-2),300,570+k*30)])
hold(bg,2.5)
write('/home/claude/tests/cam/hands.y4m',fr);print('hands frames',len(fr),'seconds',len(fr)/FPS)
hand(withA(),300,560).save('/tmp/hands_rest.png');withA().save('/tmp/hands_A.png');hand(bg,300,540).save('/tmp/hands_hover.png')
