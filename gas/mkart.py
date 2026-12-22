"""Cuts the glass box and a ball out of the ChatGPT video frames, for use as layers on the big screen."""
import cv2, numpy as np, os
OUT = '/home/claude/lucky-draw/public/art/'
s0 = cv2.imread('/mnt/project-files/lucky-draw/ref-chatgpt/still-0.png').astype(np.float32)
UP = 2
X0, Y0, X1, Y1 = 158, 250, 626, 588           # crop in the 1280x720 frame
crop = s0[Y0:Y1, X0:X1]
up = cv2.resize(crop, None, fx=UP, fy=UP, interpolation=cv2.INTER_LANCZOS4)
bl = cv2.GaussianBlur(up, (0, 0), 1.6); up = np.clip(up * 1.45 - bl * 0.45, 0, 255)
H, W = up.shape[:2]
def P(x, y): return [(x - X0) * UP, (y - Y0) * UP]
# whole box (top face + front face) with soft edges
poly = np.array([P(164.5, 290), P(197, 256.5), P(588.5, 256.5), P(620, 290), P(620.5, 582.5), P(164, 582.5)], np.float32)
m = np.zeros((H, W), np.float32); cv2.fillPoly(m, [poly.astype(np.int32)], 1.0)
m = cv2.GaussianBlur(m, (0, 0), 1.2)
bx = up.copy(); bx[m < 0.01] = 0
box = np.dstack([bx, m * 255]).astype(np.uint8)
cv2.imwrite(OUT + 'box.webp', box, [cv2.IMWRITE_WEBP_QUALITY, 82])
# front layer: the four gold bars of the front face, plus the glass glints, drawn over the balls
f = np.zeros((H, W), np.float32)
for (a, b, c, d) in [(164, 289, 181.5, 583), (602, 289, 620.5, 583), (164, 289, 620.5, 308), (164, 561, 620.5, 583)]:
    x0, y0 = P(a, b); x1, y1 = P(c, d); f[int(y0):int(y1), int(x0):int(x1)] = 1
f = cv2.GaussianBlur(f, (0, 0), 1.0)
L = cv2.cvtColor(up.astype(np.uint8), cv2.COLOR_BGR2GRAY).astype(np.float32)
hl = np.clip((L - cv2.GaussianBlur(L, (0, 0), 10)) * 2.2, 0, 90) / 255.0
inner = np.zeros((H, W), np.float32); x0, y0 = P(181.5, 308); x1, y1 = P(602, 512); inner[int(y0):int(y1), int(x0):int(x1)] = 1
a = np.clip(np.maximum(f, hl * inner), 0, 1)
fr = up.copy(); fr[a < 0.02] = 0
front = np.dstack([fr, a * 255]).astype(np.uint8)
cv2.imwrite(OUT + 'box-front.webp', front, [cv2.IMWRITE_WEBP_QUALITY, 70])
# one clean ball from the shaking frame
s4 = cv2.imread('/mnt/project-files/lucky-draw/ref-chatgpt/still-4.2.png').astype(np.float32)
cx, cy, r = 443, 412, 19.6
R = 24; c = s4[cy - R:cy + R + 1, cx - R:cx + R + 1]
S = 160; bu = cv2.resize(c, (S, S), interpolation=cv2.INTER_LANCZOS4)
bb = cv2.GaussianBlur(bu, (0, 0), 2.0); bu = np.clip(bu * 1.5 - bb * 0.5, 0, 255)
bu = np.clip((bu - 128) * 1.12 + 128 + 4, 0, 255)
yy, xx = np.mgrid[0:S, 0:S]; rr = r * S / (2 * R + 1); d = np.sqrt((xx - S / 2 + .5) ** 2 + (yy - S / 2 + .5) ** 2)
al = np.clip((rr - d) / 2.2 + .5, 0, 1)
ball = np.dstack([bu, al * 255]).astype(np.uint8)
cv2.imwrite(OUT + 'ball.webp', ball, [cv2.IMWRITE_WEBP_QUALITY, 88])
for n in ['box.webp', 'box-front.webp', 'ball.webp']: print(n, os.path.getsize(OUT + n) // 1024, 'KB')
print('box layer size', W, H, 'ball radius in sprite', rr)
