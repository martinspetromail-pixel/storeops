"""Speckled counter, coloured invoices (yellow carbon copy, pink copy) placed by hand. Expected: 2 captures, no hand."""
import numpy as np
from PIL import Image
src=open('/home/claude/tests/cam/make_hands.py').read().split('\nfr=[]')[0]
ns={};exec(src,ns)
W,H,FPS,paper,place,write,bg,hand=ns['W'],ns['H'],ns['FPS'],ns['paper'],ns['place'],ns['write'],ns['bg'],ns['hand']
def tint(p,rgb):a=np.asarray(p).astype(np.float32);t=np.array(rgb,np.float32)/245.0;return Image.fromarray(np.clip(a*t,0,255).astype(np.uint8))
Y=tint(paper(21),(250,228,130));P=tint(paper(22),(248,196,212))
fr=[]
def hold(img,sec):fr.extend([img]*int(sec*FPS))
hold(bg,2.0)
for doc,ang in [(Y,2),(P,-3)]:
    for k in range(5):cy=360+(5-k)*50;fr.append(hand(place(bg,doc,270,cy,ang),300,cy+200))
    hold(hand(place(bg,doc,270,360,ang),300,560),1.0)
    for k in range(1,6):fr.append(hand(place(bg,doc,270,360,ang),300+k*10,560+k*60))
    hold(place(bg,doc,270,360,ang),3.0)
    for k in range(1,5):fr.append(hand(place(bg,doc,270,360+k*60,ang),300,570+k*30))
    hold(bg,2.0)
write('/home/claude/tests/cam/colored.y4m',fr);print('colored frames',len(fr),len(fr)/FPS)
place(bg,Y,270,360,2).save('/tmp/col_Y.png')
