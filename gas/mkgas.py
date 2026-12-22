"""Builds the Apps Script files (Index.html, Bg.html, Code.gs, appsscript.json) from the web version,
and a browser preview that runs Code.gs on the stand-in services. Usage: python3 mkgas.py [outdir]"""
import base64, json, os, re, sys, shutil
ROOT = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.join(ROOT, '..', 'public')
out = sys.argv[1] if len(sys.argv) > 1 else '/mnt/project-files/lucky-draw/apps-script'
os.makedirs(out, exist_ok=True)
src = open(os.path.join(PUB, 'index.html'), encoding='utf-8').read()
qr = open(os.path.join(PUB, 'vendor/qrcode.min.js'), encoding='utf-8').read()
shim = open(os.path.join(ROOT, 'shim.js'), encoding='utf-8').read()
for bad in ('<?', '?>'):
    assert bad not in src and bad not in qr and bad not in shim, 'template marker found: ' + bad

GAS_CSS = '''<style>
#s-qr,#top nav a[data-v="m"],#cf-phone,#lf-phone{display:none!important}
</style>'''

def build(head_scripts, bg_css):
    s = src
    tags = ['<script src="vendor/qrcode.min.js"></script>', '<script src="vendor/supabase.js"></script>', '<script src="config.js"></script>']
    for t in tags:
        assert s.count(t) == 1, t
    s = s.replace(tags[0], '<script>' + qr + '</script>')
    s = s.replace(tags[1], '')
    s = s.replace(tags[2], head_scripts)
    s = s.replace('</head>', bg_css + GAS_CSS + '</head>', 1)
    s = re.sub(r'<title>.*?</title>', '<title>尾牙春酒抽獎</title>', s, count=1)
    return s

# ---- Apps Script files ----
import cv2
_im = cv2.resize(cv2.imread(os.path.join(PUB, 'art/stage-bg.jpg')), (1600, 900), interpolation=cv2.INTER_AREA)
bg = base64.b64encode(cv2.imencode('.jpg', _im, [cv2.IMWRITE_JPEG_QUALITY, 80, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])[1].tobytes()).decode()
index = build("<script>window.LD_ART=<?!= include_('Bg') ?>;</script><script>" + shim + '</script>', '').replace('<meta charset="utf-8">', '<meta charset="utf-8"><script>window.LD_BOOT=<?!= boot ?>;</script>', 1)
open(os.path.join(out, 'Index.html'), 'w', encoding='utf-8').write(index)
def b64(name, mime):
    return 'data:' + mime + ';base64,' + base64.b64encode(open(os.path.join(PUB, 'art', name), 'rb').read()).decode()
art = {'bg': 'data:image/jpeg;base64,' + bg, 'box': b64('box.webp', 'image/webp'), 'front': b64('box-front.webp', 'image/webp'), 'ball': b64('ball.webp', 'image/webp')}
open(os.path.join(out, 'Bg.html'), 'w', encoding='utf-8').write(json.dumps(art))
shutil.copy(os.path.join(ROOT, 'Code.gs'), os.path.join(out, 'Code.gs'))
shutil.copy(os.path.join(ROOT, '安裝步驟.md'), os.path.join(out, '安裝步驟.md'))
manifest = {
    "timeZone": "Asia/Taipei",
    "runtimeVersion": "V8",
    "exceptionLogging": "STACKDRIVER",
    "oauthScopes": [
        "https://www.googleapis.com/auth/spreadsheets.currentonly",
        "https://www.googleapis.com/auth/script.container.ui"
    ],
    "webapp": {"executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS"}
}
open(os.path.join(out, 'appsscript.json'), 'w', encoding='utf-8').write(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
manifest['webapp']['access'] = 'DOMAIN'
open(os.path.join(out, 'appsscript-限網域.json'), 'w', encoding='utf-8').write(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')

# ---- browser preview: Code.gs runs in the page on the stand-in services; data is shared between tabs of the same browser ----
sim = open(os.path.join(ROOT, 'sim.js'), encoding='utf-8').read()
code = open(os.path.join(ROOT, 'Code.gs'), encoding='utf-8').read()
bridge = open(os.path.join(ROOT, 'preview-bridge.js'), encoding='utf-8').read()
pv = build('<script>' + sim + '</script><script>window.__GAS_CODE=' + json.dumps(code) + ';</script><script>' + bridge + '</script><script>' + shim + '</script>',
           '<meta name="robots" content="noindex">')
pv = pv.replace('<title>尾牙春酒抽獎</title>', '<title>Apps Script 版預覽（假資料）</title>', 1)
open(os.path.join(PUB, 'preview-gas.html'), 'w', encoding='utf-8').write(pv)
print('apps script files:', ', '.join(sorted(os.listdir(out))))
print('Index.html', len(index) // 1024, 'KB; Bg.html', len(bg) // 1024, 'KB; preview-gas.html', len(pv) // 1024, 'KB')
