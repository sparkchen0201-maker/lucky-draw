import cv2, numpy as np
src='/mnt/project-files/lucky-draw/ref-chatgpt/still-0.png'
orig=cv2.imread(src).astype(np.float32)
im=orig.copy()
H,W=im.shape[:2]
rng=np.random.default_rng(7)

def feather(x0,y0,x1,y1,s):
    m=np.zeros((H,W),np.float32); cv2.rectangle(m,(x0,y0),(x1,y1),1,-1)
    return cv2.GaussianBlur(m,(0,0),s)[...,None]

def carry(x0,x1,y0,y1,ptop0,ptop1,dark):
    top=im[ptop0:ptop1,x0:x1].mean(axis=0)
    top=cv2.GaussianBlur(top[None],(1,9),0)[0]
    t=np.linspace(0,1,y1-y0)[:,None,None]
    f=top[None]*(1-(1-dark)*t)
    f+=rng.normal(0,1.4,f.shape)
    return f

im=np.clip(im,0,255).astype(np.uint8)
# 3) demo texts and pills
mask=np.zeros((H,W),np.uint8)
for (x0,y0,x1,y1) in [(50,48,322,118),(1030,50,1230,78),(52,676,218,702),(1004,676,1232,702),(218,140,596,196),(204,620,606,668)]:
    cv2.rectangle(mask,(x0,y0),(x1,y1),255,-1)
inp=cv2.inpaint(im,mask,9,cv2.INPAINT_TELEA).astype(np.float32)
inp=cv2.GaussianBlur(inp,(0,0),7)+rng.normal(0,1.3,inp.shape)
mk=cv2.dilate(mask,np.ones((15,15),np.uint8))
mf=cv2.GaussianBlur((mk>0).astype(np.float32),(0,0),8)[...,None]
mf=np.clip(mf*1.3,0,1)
im=(im.astype(np.float32)*(1-mf)+inp*mf)
im=im.astype(np.float32);orig=im.copy()
# 1) glass box: carry the curtain down, then blend with soft edges
out=im.copy()
out[226:604,140:650]=carry(140,650,226,604,200,224,0.80)
m=feather(146,232,644,598,9)
im=im*(1-m)+out*m
# podium top where the box stood: blend each row between the edges just outside the old frame
for y in range(567,600):
    l=orig[y,126:134].mean(axis=0); r=orig[y,652:660].mean(axis=0)
    xs=np.arange(134,652); w=((xs-134)/(652-134))[:,None]
    im[y,134:652]=l*(1-w)+r*w+rng.normal(0,1.0,(len(xs),3))
m2=feather(132,550,658,602,4)
im=orig*(1-m2)*0+im  # rows already written; keep
# 2) list panel
out=im.copy()
out[108:668,678:1242]=carry(678,1242,108,668,80,106,0.74)
m=feather(684,114,1236,662,12)
im=im*(1-m)+out*m
im=np.clip(im,0,255).astype(np.uint8)
im=np.clip(im,0,255).astype(np.uint8)
big=cv2.resize(im,(1920,1080),interpolation=cv2.INTER_LANCZOS4)
g=cv2.GaussianBlur(big,(0,0),1.2)
big=cv2.addWeighted(big,1.3,g,-0.3,0)
cv2.imwrite('/home/claude/lucky-draw/public/art/stage-bg.jpg',big,[cv2.IMWRITE_JPEG_QUALITY,86,cv2.IMWRITE_JPEG_PROGRESSIVE,1])
cv2.imwrite('/tmp/bg-check.jpg',cv2.resize(big,(1280,720)),[cv2.IMWRITE_JPEG_QUALITY,88])
print('ok')
