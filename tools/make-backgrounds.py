#!/usr/bin/env python3
"""Makes ClearStage's original stock backgrounds: looping videos, a still of each, and extra stills.

Run from the repo root:  python3 tools/make-backgrounds.py [id ...]
Needs numpy, Pillow and ffmpeg. Writes into app/assets/backgrounds and updates manifest.json.
"""
import json, math, os, subprocess, sys
import numpy as np
np.seterr(over='ignore')
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'assets', 'backgrounds')
OW, OH, FPS, SECONDS = 1920, 1080, 30, 20
TAU = 2 * math.pi
DITHER = (np.random.default_rng(7).random((OH, OW, 1)) - 0.5) / 255.0


def hexc(h):
    h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def cmap(v, stops):
    v = np.clip(v, 0, 1); pos = [p for p, _ in stops]; cols = np.array([hexc(c) for _, c in stops])
    return np.stack([np.interp(v, pos, cols[:, k]) for k in range(3)], -1)


def smooth(v): v = np.clip(v, 0, 1); return v * v * (3 - 2 * v)


class Noise:
    """Smooth noise that loops in time: every Fourier phase turns a whole number of times per loop."""
    def __init__(self, seed, w, h, beta=3.0, cutoff=0.06, evolve=1, sx=0, sy=0, stretch=1.0):
        rng = np.random.default_rng(seed)
        fy = np.fft.fftfreq(h)[:, None] * h; fx = np.fft.rfftfreq(w)[None, :] * w
        f = np.sqrt((fx / w * stretch) ** 2 + (fy / h) ** 2) + 1e-9
        amp = f ** (-beta / 2) * (f < cutoff); amp[0, 0] = 0
        self.a = amp * np.exp(1j * rng.uniform(0, TAU, amp.shape))
        n = rng.integers(-evolve, evolve + 1, amp.shape) if evolve else np.zeros(amp.shape, int)
        self.n = n + fx.astype(int) * sx + np.rint(fy).astype(int) * sy
        self.s = (h, w)
        self.std = np.fft.irfft2(self.a, s=self.s).std()

    def __call__(self, t):
        return np.fft.irfft2(self.a * np.exp(1j * TAU * self.n * t), s=self.s) / self.std


def grid(w, h):
    y, x = np.mgrid[0:h, 0:w].astype(float)
    return x / (w - 1), y / (h - 1)


def vignette(x, y, k=0.55):
    return 1 - k * (((x - 0.5) * 1.15) ** 2 + (y - 0.5) ** 2) * 1.6


def gauss(x, y, cx, cy, r, aspect=16 / 9):
    return np.exp(-(((x - cx) * aspect) ** 2 + (y - cy) ** 2) / (2 * r * r))


def splat(img, px, py, r, col, a):
    h, w = img.shape[:2]; R = int(math.ceil(r * 3)) + 1
    x0, x1, y0, y1 = int(px) - R, int(px) + R + 1, int(py) - R, int(py) + R + 1
    xs = np.arange(max(x0, 0), min(x1, w)); ys = np.arange(max(y0, 0), min(y1, h))
    if not len(xs) or not len(ys): return
    g = np.exp(-((xs[None, :] - px) ** 2 + (ys[:, None] - py) ** 2) / (2 * r * r)) * a
    img[ys[0]:ys[-1] + 1, xs[0]:xs[-1] + 1] += g[..., None] * col


def silhouette(x, y, top, soft=0.002):
    return 1 / (1 + np.exp(-(y - top) / soft))


def hills(x, seed, base, amp):
    rng = np.random.default_rng(seed); out = np.full_like(x, base)
    for k in range(1, 5):
        out += amp / k * np.sin(TAU * (k * 0.8 * x + rng.random()))
    return out


# ---------- scenes: f(t) -> RGB float image at their own size ----------

def clouds(seed, stops, beta=3.2, sx=1, gain=0.24, top=1.15, w=480, h=270):
    n = Noise(seed, w, h, beta=beta, cutoff=0.03, sx=sx); x, y = grid(w, h); vg = vignette(x, y) * (top - (top - 1) * 2 * y)
    return lambda t: cmap(0.5 + gain * n(t), stops) * vg[..., None]


def haze(seed, stops, tint, w=480, h=270):
    a = Noise(seed, w, h, beta=3.4, cutoff=0.025, evolve=1); b = Noise(seed + 1, w, h, beta=3.0, cutoff=0.03, sx=1); x, y = grid(w, h)
    tint = hexc(tint); vg = vignette(x, y)
    def f(t):
        img = cmap(0.5 + 0.22 * a(t) + 0.12 * (0.6 - y), stops)
        return (img + 0.07 * np.clip(b(t), 0, None)[..., None] * tint) * vg[..., None]
    return f


def glow(bg, blobs, w=480, h=270):
    x, y = grid(w, h); base = cmap(y, [(0, bg[0]), (1, bg[1])]); vg = vignette(x, y, 0.4)
    def f(t):
        img = base.copy()
        for cx, cy, ax, ay, r, col, a, m, ph in blobs:
            px = cx + ax * math.sin(TAU * (m * t + ph)); py = cy + ay * math.cos(TAU * (m * t + ph))
            img += gauss(x, y, px, py, r)[..., None] * hexc(col) * a
        return img * vg[..., None]
    return f


def waves(bg_top, bg_bot, layers, w=960, h=540):
    x, y = grid(w, h); base = cmap(y, [(0, bg_top), (1, bg_bot)]); vg = vignette(x, y, 0.35)
    def f(t):
        img = base.copy()
        for i, (yb, amp, col, a, ph) in enumerate(layers):
            top = yb + amp * np.sin(TAU * (0.7 * x + (i % 2 * 2 - 1) * t + ph)) + amp * 0.5 * np.sin(TAU * (1.6 * x - t + ph * 2))
            m = silhouette(x, y, top, 0.004)
            img = img * (1 - m[..., None] * a) + hexc(col) * m[..., None] * a
        return img * vg[..., None]
    return f


def water(seed, bg, line, w=480, h=270):
    a = Noise(seed, w, h, beta=2.4, cutoff=0.035, evolve=1, sx=1); b = Noise(seed + 5, w, h, beta=2.4, cutoff=0.035, evolve=1, sy=-1)
    x, y = grid(w, h); base = cmap(y, [(0, bg[0]), (1, bg[1])]) * vignette(x, y)[..., None]; lc = hexc(line)
    def f(t):
        r = (1 - np.abs(np.tanh(a(t) * 0.9))) ** 7 * 0.5 + (1 - np.abs(np.tanh(b(t) * 0.9))) ** 7 * 0.5
        return base + r[..., None] * lc * 0.2
    return f


def dust(seed, bg, col, n=80, fog=None, w=960, h=540):
    rng = np.random.default_rng(seed); x, y = grid(w, h)
    base = cmap(y, [(0, bg[0]), (1, bg[1])]) * vignette(x, y)[..., None]
    fn = Noise(seed, 480, 270, beta=3.2, sx=1) if fog else None
    P = [(rng.random(), rng.random(), rng.uniform(1.2, 4.5), rng.uniform(0.25, 0.9), rng.random(), rng.integers(1, 3)) for _ in range(n)]
    c = hexc(col)
    def f(t):
        img = base.copy()
        if fn is not None:
            fz = np.array(Image.fromarray(fn(t).astype(np.float32)).resize((w, h), Image.BICUBIC))
            img += np.clip(fz, 0, None)[..., None] * hexc(fog) * 0.08
        for x0, y0, r, a, ph, m in P:
            px = (x0 + 0.015 * math.sin(TAU * (t + ph))) * w
            py = ((y0 - t * (1 if r > 2.5 else 1)) % 1.0) * (h + 40) - 20
            tw = 0.65 + 0.35 * math.sin(TAU * (m * t + ph))
            splat(img, px, py, r, c, a * tw * 0.5)
        return img
    return f


def silk(seed, stops, hi, w=480, h=270):
    n = Noise(seed, w, h, beta=4.0, cutoff=0.012, evolve=1); x, y = grid(w, h); vg = vignette(x, y, 0.5); hc = hexc(hi)
    def f(t):
        v = 0.5 + 0.5 * np.sin(TAU * (1.3 * x + 0.45 * y) + 1.3 * n(t))
        return (cmap(0.15 + v * 0.7, stops) + (v ** 6)[..., None] * hc * 0.12) * vg[..., None]
    return f


def starfield(seed, w=960, h=540, count=320):
    rng = np.random.default_rng(seed)
    return [(rng.random() * w, rng.random() * h * 0.95, rng.uniform(0.5, 1.4), rng.uniform(0.25, 1.0), rng.random(), int(rng.integers(1, 4))) for _ in range(count)]


def nebula(seed, w=960, h=540):
    neb = Noise(seed, 480, 270, beta=2.8, evolve=1, sx=1); neb2 = Noise(seed + 3, 480, 270, beta=3.2, evolve=1)
    x, y = grid(w, h); base = cmap(y, [(0, '#04050c'), (1, '#0a0b1c')]); stars = starfield(seed)
    def f(t):
        a = np.array(Image.fromarray(neb(t).astype(np.float32)).resize((w, h), Image.BICUBIC))
        b = np.array(Image.fromarray(neb2(t).astype(np.float32)).resize((w, h), Image.BICUBIC))
        img = base + (np.clip(a, 0, None) ** 2)[..., None] * hexc('#5a3c9a') * 0.07 + (np.clip(b, 0, None) ** 2)[..., None] * hexc('#2c5ca8') * 0.06
        for sx_, sy_, r, a_, ph, m in stars:
            splat(img, sx_, sy_, r, np.ones(3), a_ * (0.7 + 0.3 * math.sin(TAU * (m * t + ph))))
        return img * vignette(x, y, 0.3)[..., None]
    return f


def dawn(seed, cross=False, w=960, h=540):
    x, y = grid(w, h)
    sky = cmap(y, [(0, '#121a33'), (0.45, '#3b3a5c'), (0.7, '#a0605a'), (0.82, '#e3a06b')])
    cl = Noise(seed, 480, 270, beta=3.0, cutoff=0.05, sx=1, stretch=4.0)
    far = silhouette(x, y, hills(x, seed, 0.80, 0.025), 0.003); near = silhouette(x, y, hills(x, seed + 1, 0.88, 0.03), 0.002)
    mask = far
    if cross:
        cx, cw, top, bar_y, bar_w = 0.70, 0.0075, 0.50, 0.58, 0.05
        ground = hills(np.array([cx]), seed + 1, 0.88, 0.03)[0]
        sv = 1 / (1 + np.exp(-(cw - np.abs(x - cx) * 16 / 9) / 0.0012)) * silhouette(x, y, top, 0.0012) * (y < ground + 0.01)
        sh = 1 / (1 + np.exp(-(bar_w - np.abs(x - cx) * 16 / 9) / 0.0012)) * (1 / (1 + np.exp(-(0.0075 - np.abs(y - bar_y)) / 0.0012)))
        near = np.maximum(near, np.maximum(sv, sh))
    def f(t):
        c = np.array(Image.fromarray(cl(t).astype(np.float32)).resize((w, h), Image.BICUBIC))
        img = sky + gauss(x, y, 0.5, 0.80, 0.16)[..., None] * hexc('#ffcf8a') * (0.38 + 0.06 * math.sin(TAU * t))
        img = img + (np.clip(c, 0, None) * smooth((0.72 - y) / 0.5))[..., None] * hexc('#f2b8a0') * 0.10
        img = img * (1 - mask[..., None]) + hexc('#2a1f2c') * mask[..., None]
        img = img * (1 - near[..., None]) + hexc('#140e16') * near[..., None]
        return img * vignette(x, y, 0.3)[..., None]
    return f


def christmas_star(seed, w=960, h=540):
    x, y = grid(w, h); sky = cmap(y, [(0, '#050a1a'), (0.7, '#0f1d3a'), (0.85, '#1d2e52')])
    land = silhouette(x, y, hills(x, seed, 0.86, 0.03), 0.002); stars = [s for s in starfield(seed, count=220) if s[1] < h * 0.8]
    sx_, sy_ = 0.62, 0.26
    def f(t):
        tw = 0.9 + 0.1 * math.sin(TAU * 2 * t)
        dx, dy = (x - sx_) * 16 / 9, y - sy_
        star = np.exp(-(dx ** 2 + dy ** 2) / 0.00004) * 1.2 + np.exp(-(dx ** 2 + dy ** 2) / 0.004) * 0.35
        star += np.exp(-np.abs(dx) / 0.05) * np.exp(-dy ** 2 / 0.000002) * 0.45 + np.exp(-np.abs(dy) / 0.06) * np.exp(-dx ** 2 / 0.000002) * 0.45
        img = sky + star[..., None] * hexc('#fff3d6') * tw
        for px, py, r, a, ph, m in stars:
            splat(img, px, py, r, np.ones(3), a * 0.8 * (0.7 + 0.3 * math.sin(TAU * (m * t + ph))))
        img = img * (1 - land[..., None]) + hexc('#03050b') * land[..., None]
        return img * vignette(x, y, 0.25)[..., None]
    return f


def plain(top, bottom, texture=0.0, linen=False, seed=1):
    def f(t):
        x, y = grid(OW, OH); img = cmap(y, [(0, top), (1, bottom)]) * vignette(x, y, 0.5)[..., None]
        if texture:
            rng = np.random.default_rng(seed); g = rng.normal(0, 1, (OH // 2, OW // 2)).astype(np.float32)
            g = np.array(Image.fromarray(g).resize((OW, OH), Image.BICUBIC))
            img = img + g[..., None] * texture
        if linen:
            rng = np.random.default_rng(seed + 1)
            rows = rng.normal(0, 1, (OH, 1)); cols = rng.normal(0, 1, (1, OW))
            img = img + (rows * 0.012 + cols * 0.012)[..., None]
        return img
    return f


VIDEOS = [
    ('soft-clouds', 'Soft clouds', ['clouds', 'blue', 'calm', 'worship'], lambda: clouds(11, [(0, '#0a1424'), (0.5, '#1b304b'), (0.78, '#3a5878'), (1, '#7b97b3')])),
    ('evening-clouds', 'Evening clouds', ['clouds', 'warm', 'calm', 'worship'], lambda: clouds(12, [(0, '#1a0f1a'), (0.5, '#3a2236'), (0.78, '#6e4150'), (1, '#b77e72')])),
    ('purple-haze', 'Purple haze', ['gradient', 'purple', 'calm', 'worship'], lambda: haze(21, [(0, '#0e0820'), (0.5, '#2a1550'), (0.8, '#55307a'), (1, '#8a5aa0')], '#c060a0')),
    ('teal-flow', 'Teal flow', ['gradient', 'teal', 'calm'], lambda: haze(22, [(0, '#03121a'), (0.5, '#0a2e38'), (0.8, '#155660'), (1, '#3b8a88')], '#40a0c0')),
    ('blue-flow', 'Blue flow', ['gradient', 'blue', 'calm', 'worship'], lambda: haze(23, [(0, '#050b1e'), (0.5, '#0f2350'), (0.8, '#22448a'), (1, '#4a74b8')], '#6080e0')),
    ('warm-glow', 'Warm glow', ['light', 'warm', 'calm', 'worship'], lambda: glow(('#140c07', '#0b0604'), [
        (0.3, 0.4, 0.12, 0.06, 0.28, '#d08a3a', 0.35, 1, 0.0), (0.7, 0.55, 0.10, 0.08, 0.32, '#c0603a', 0.28, 1, 0.4), (0.5, 0.7, 0.15, 0.05, 0.35, '#e0b060', 0.18, 1, 0.7)])),
    ('quiet-blue', 'Quiet blue', ['plain', 'blue', 'calm', 'text'], lambda: glow(('#0d1a30', '#071020'), [
        (0.35, 0.35, 0.08, 0.05, 0.40, '#2a4a7a', 0.35, 1, 0.1), (0.68, 0.65, 0.07, 0.06, 0.38, '#1f3a68', 0.30, 1, 0.6)])),
    ('gentle-waves', 'Gentle waves', ['waves', 'blue', 'calm', 'worship'], lambda: waves('#081428', '#0e2440', [
        (0.62, 0.03, '#1a3a5e', 0.35, 0.0), (0.70, 0.035, '#20507a', 0.30, 0.3), (0.78, 0.03, '#2a6a8e', 0.28, 0.6), (0.86, 0.025, '#3a84a0', 0.25, 0.85)])),
    ('calm-water', 'Calm water', ['water', 'blue', 'calm'], lambda: water(31, ('#061a2c', '#031020'), '#7ec8e8')),
    ('floating-dust', 'Floating light', ['particles', 'gold', 'calm', 'worship'], lambda: dust(41, ('#120d0a', '#070504'), '#ffcf8a', fog='#5a3a20')),
    ('forest-mist', 'Forest mist', ['green', 'nature', 'calm'], lambda: clouds(51, [(0, '#04100a'), (0.5, '#0e2a1a'), (0.8, '#24503a'), (1, '#6a8f78')], beta=3.4, gain=0.2)),
    ('crimson-silk', 'Crimson silk', ['silk', 'red', 'easter'], lambda: silk(61, [(0, '#1a0306'), (0.6, '#4a0a14'), (1, '#7a1a24')], '#ff9aa0')),
    ('golden-silk', 'Golden silk', ['silk', 'gold', 'warm'], lambda: silk(62, [(0, '#0e0b08'), (0.6, '#2e2414'), (1, '#5c4824')], '#ffd890')),
    ('nebula', 'Nebula', ['stars', 'night', 'space', 'calm'], lambda: nebula(71)),
    ('dawn-horizon', 'Dawn horizon', ['sunrise', 'warm', 'hills', 'easter'], lambda: dawn(81)),
    ('cross-at-dawn', 'Cross at dawn', ['cross', 'sunrise', 'easter', 'worship'], lambda: dawn(82, cross=True)),
    ('christmas-star', 'Christmas star', ['christmas', 'star', 'night'], lambda: christmas_star(91)),
]

STILLS = [
    ('charcoal', 'Charcoal', ['plain', 'grey', 'dark', 'text'], plain('#232528', '#111214', texture=0.006)),
    ('plum', 'Plum', ['plain', 'purple', 'advent', 'text'], plain('#2c1838', '#140a1c', texture=0.005)),
    ('forest-green', 'Forest green', ['plain', 'green', 'text'], plain('#13301f', '#07140c', texture=0.005)),
    ('deep-teal', 'Deep teal', ['plain', 'teal', 'text'], plain('#0f3036', '#061518', texture=0.005)),
    ('wine', 'Wine', ['plain', 'red', 'text'], plain('#3a0f18', '#180509', texture=0.005)),
    ('linen', 'Linen', ['plain', 'light', 'cream', 'dark text'], plain('#efe6d6', '#d8cbb4', linen=True)),
]

OLD_VIDEOS = ['bokeh-drift', 'golden-drift', 'aurora-flow', 'light-rays', 'colour-flow', 'gentle-snow', 'rising-embers', 'twinkling-stars']


def to_out(img):
    h, w = img.shape[:2]
    if (w, h) != (OW, OH):
        img = np.stack([np.array(Image.fromarray(img[..., k].astype(np.float32)).resize((OW, OH), Image.BICUBIC)) for k in range(3)], -1)
    return (np.clip(img + DITHER, 0, 1) * 255 + 0.5).astype(np.uint8)


def save_still(arr, vid, title, tags, man, from_video=None):
    Image.fromarray(arr).save(os.path.join(ROOT, 'photos', vid + '.jpg'), quality=90, optimize=True, progressive=True)
    Image.fromarray(arr).resize((384, 216), Image.LANCZOS).save(os.path.join(ROOT, 'thumbs', vid + '.jpg'), quality=82)
    it = {'id': vid, 'kind': 'image', 'title': title, 'tags': tags, 'file': 'photos/' + vid + '.jpg', 'thumb': 'thumbs/' + vid + '.jpg'}
    if from_video: it['stillOf'] = from_video
    man[vid] = it


def make_video(vid, title, tags, mk, man):
    f = mk(); n = FPS * SECONDS
    out = os.path.join(ROOT, 'videos', vid + '.mp4')
    if os.environ.get('RESUME') and os.path.exists(out): n = 1  # already rendered: only refresh its thumb and still
    p = None if n == 1 else subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{OW}x{OH}', '-r', str(FPS), '-i', '-',
                          '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-x264-params', 'aq-mode=3', '-pix_fmt', 'yuv420p', '-g', str(FPS * 2),
                          '-movflags', '+faststart', '-an', out], stdin=subprocess.PIPE)
    first = None
    for i in range(n):
        fr = to_out(f(i / n))
        if first is None: first = fr
        if p: p.stdin.write(fr.tobytes())
    if p: p.stdin.close(); p.wait()
    Image.fromarray(first).resize((384, 216), Image.LANCZOS).save(os.path.join(ROOT, 'thumbs', vid + '.jpg'), quality=82)
    man[vid] = {'id': vid, 'kind': 'video', 'title': title, 'tags': tags, 'file': 'videos/' + vid + '.mp4', 'thumb': 'thumbs/' + vid + '.jpg', 'seconds': SECONDS, 'loop': True}
    save_still(first, vid + '-still', title, tags + ['still'], man, vid)
    print('video', vid, os.path.getsize(out) // 1024, 'KB', flush=True)


def main():
    only = set(sys.argv[1:])
    mpath = os.path.join(ROOT, 'manifest.json'); M = json.load(open(mpath))
    man = {it['id']: it for it in M['items']}
    for vid in OLD_VIDEOS:
        if only and vid + '-still' not in only and 'old' not in only: continue
        it = man[vid]; tmp = os.path.join(ROOT, 'photos', vid + '-still.png')
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-ss', '3', '-i', os.path.join(ROOT, it['file']), '-frames:v', '1', tmp], check=True)
        arr = np.array(Image.open(tmp).convert('RGB')); os.remove(tmp)
        save_still(arr, vid + '-still', it['title'], it['tags'] + ['still'], man, vid)
    for vid, title, tags, mk in VIDEOS:
        if not only or vid in only: make_video(vid, title, tags, mk, man)
    for vid, title, tags, f in STILLS:
        if not only or vid in only:
            save_still(to_out(f(0)), vid, title, tags, man); print('still', vid, flush=True)
    order = {k: i for i, k in enumerate(man)}
    items = sorted(man.values(), key=lambda it: (it['kind'] != 'video', order[it['id']]))
    M['items'] = items
    json.dump(M, open(mpath, 'w'), indent=1, ensure_ascii=False); open(mpath, 'a').write('\n')


if __name__ == '__main__':
    main()
