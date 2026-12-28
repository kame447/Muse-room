#!/usr/bin/env python3
"""硬い小物と家具に「使い込まれた感じ」の下地を焼く。
  python3 wear.py もと.glb できあがり.glb 
  python3 wear.py さじ.glb さじ_使い込み.glb --prop wood --size 256 [--only 名前の正規表現]    （部屋の外の小物。--prop は KIND の素材名）
形から 3 つの量を測って 1 枚の小さな絵（room_wear）にまとめ、2 つめの UV（TEXCOORD_1）で貼る。
  赤と緑 = 明るいほど角やふち（手や荷物ですれる所）、暗いほどすき間や隅の奥（汚れがたまる所）、まんなかの灰色 = 何もない面
  青 = よく触る所、またはその部品だけの色ぐあい
素材（ほうろう、木、真鍮…）は絵の中の段で分ける。段の表は材料の extras.wear に入る。模様そのものは app/src/room_fx.js が作るので、近づいても粗くならない。
使うのは numpy と scipy、Pillow、g++ だけ。何度やり直してもよい。影（shade.py と thin.mjs）のあとに動かす。"""
import copy, io, json, os, re, struct, subprocess, sys, tempfile
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from shade import Glb, matrix

# 素材。順番は絵の段の順。none は手を加えない部品（お皿、布、絵など）
KIND = ['none', 'enamel', 'iron', 'wood', 'crate', 'paint', 'brass', 'tile', 'grout', 'copper', 'steel', 'plastic', 'drift', 'panel']
TINT = {'tile', 'crate', 'panel'}                                        # 青に「部品ごとの色ぐあい」を入れる素材
teal = lambda c: c[2] > c[0] + .03 and c[1] > c[0] + .06                  # 青緑
brown = lambda c: c[0] > c[2] + .22                                       # 木や真鍮の色
grey = lambda c: max(c) - min(c) < .14
pale = lambda c: min(c) > .5 and max(c) > .8
dark = lambda c: max(c) < .42
# 節点の名前 -> 部品ごとの素材。q: c 色（0-1、見た目の明るさ）、lo hi はこ、size 長さ、big その網のなかで一番かさのある部品
RULES = [
    (r'kettle', lambda q: 'none' if not q['by'] else 'enamel' if teal(q['c']) else 'brass' if min(q['dim']) < .02 and q['size'] > .1 else 'wood' if brown(q['c']) else 'none'),
    (r'stove', lambda q: 'enamel' if q['size'] > .3 else 'brass' if brown(q['c']) else 'none' if pale(q['c']) else 'iron'),
    (r'shelves|counter|desk_top|table_top|window_sill|art_frame|curtain_rod|shelf_board', lambda q: 'wood'),
    (r'dev_board', lambda q: 'wood' if q['mat'] == 'board_frame' else None),
    (r'side_table_top', lambda q: 'drift'),
    (r'desk_legs|table_base', lambda q: 'drift' if q['size'] > .12 else 'none'),
    (r'utensils', lambda q: 'wood' if brown(q['c']) else 'none'),
    (r'shelf_brackets|cabinet_knobs|dev_clock_cap|binocular_rings|curtain_fittings', lambda q: 'brass'),
    (r'lamp_arm', lambda q: 'brass' if brown(q['c']) else 'none'),
    (r'pendant_bracket', lambda q: 'wood' if brown(q['c']) else 'brass'),
    (r'lantern_(posts|roof)', lambda q: 'copper'),
    (r'sea_glaze', lambda q: 'tile'),
    (r'platform_tiles', lambda q: 'tile' if teal(q['c']) else 'grout'),
    (r'backsplash', lambda q: 'grout'),
    (r'cabinet|window_(frame|apron|mullions)|platform_nosing|partition_(cap|panel)|chair_rattan_0', lambda q: 'paint'),
    (r'chair_blue_2', lambda q: 'wood' if brown(q['c']) else 'none'),
    (r'step_stool', lambda q: 'paint' if teal(q['c']) else 'wood'),
    (r'platform_step', lambda q: 'wood' if q['mat'] == 'platform_boards' else 'paint'),
    (r'shelf_back', lambda q: 'paint'),
    (r'dev_clock_frame', lambda q: 'wood' if brown(q['c']) else 'none'),
    (r'dev_crate_trim', lambda q: 'none'),
    (r'dev_crate(\.|$)', lambda q: 'crate'),
    (r'beach_bucket', lambda q: 'enamel' if q['c'][2] > .6 and q['c'][0] < .62 else 'none'),
    (r'sink_basin', lambda q: 'brass' if brown(q['c']) else 'steel'),
    (r'pc_(base|lid)', lambda q: 'plastic' if q['size'] > .2 else 'none'),
    (r'aquarium_trim', lambda q: 'plastic'),
]

# 絵の中での細かさ（1 = ふつう）。遠くや裏にある物は粗く、顔になる物は細かく
DENSE = [(r'curtain|pendant|binocular|utensils|table_base|desk_legs|shelf_back|window_(frame|mull|apron)|partition|sink|cabinet\.|side_table', .6), (r'aquarium_trim|chair|dev_board|art_frame|lamp_arm|pc_', .8), (r'kettle|shelf_brackets|cabinet_knobs|dev_crate|stove', 1.35)]

def along(P, J, U):
    """木目の絵がある面の、木目の向き（絵の横）"""
    e1, e2 = P[J[:, 1]] - P[J[:, 0]], P[J[:, 2]] - P[J[:, 0]]; a, b = U[J[:, 1]] - U[J[:, 0]], U[J[:, 2]] - U[J[:, 0]]
    d = e1 * b[:, 1:2] - e2 * a[:, 1:2]; d = d * np.sign(a[:, 0] * b[:, 1] - b[:, 0] * a[:, 1])[:, None]; n = np.linalg.norm(d, axis=1)[:, None]
    return np.where(n > 1e-9, d / np.maximum(n, 1e-9), 0)

def stat(text, info, keep):
    import collections
    z = collections.defaultdict(lambda: np.zeros(3))
    for l in text.splitlines():
        if not l.startswith('STAT'): print(l); continue
        v = l.split(); part = int(v[1]); q = next(q for q in keep if q['parts'][0] <= part < q['parts'][1]); z[q['label'], KIND[int(v[2])]] += [float(v[3]), float(v[4]), float(v[5])]
    for k, v in sorted(z.items(), key=lambda x: -x[1][1])[:45]: print(*k, 'charts %d area %d dots %d' % tuple(v))

def main(src, dst, size=1024, prop=None, name='room_wear', only='.'):
    g = Glb(src); j = g.j; nodes = j['nodes']; par = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    def world(i):
        m = np.eye(4)
        while i is not None: m = matrix(nodes[i]) @ m; i = par.get(i)
        return np.diag([grow] * 3 + [1.]) @ m
    grow = 1.
    if prop:                                                             # 手に持つ小物：部屋の道具くらいの大きさに広げてから測る
        lo, hi = np.full(3, 1e9), np.full(3, -1e9)
        for i, n in enumerate(nodes):
            if 'mesh' in n and re.search(only, n.get('name', '')):
                for p in j['meshes'][n['mesh']]['primitives']: X = g.acc(p['attributes']['POSITION']) @ world(i)[:3, :3].T + world(i)[:3, 3]; lo, hi = np.minimum(lo, X.min(0)), np.maximum(hi, X.max(0))
        grow = .6 / float((hi - lo).max())
    used, everything, prims = set(), [], []
    for i, n in enumerate(nodes):
        if 'mesh' not in n: continue
        if n['mesh'] in used: j['meshes'].append(copy.deepcopy(j['meshes'][n['mesh']])); n['mesh'] = len(j['meshes']) - 1
        used.add(n['mesh']); m = world(i); flip = np.linalg.det(m[:3, :3]) < 0; label = n.get('name', '')
        rule = ((lambda q: prop) if re.search(only, label) else None) if prop else next((f for r, f in RULES if re.match(r, label)), None)
        for p in j['meshes'][n['mesh']]['primitives']:
            mat = j['materials'][p['material']] if 'material' in p else {}
            P = g.acc(p['attributes']['POSITION']).astype(float); P = P @ m[:3, :3].T + m[:3, 3]; I = g.acc(p['indices']).reshape(-1, 3).astype(np.int64); J = I[:, ::-1] if flip else I
            clear = mat.get('alphaMode') == 'BLEND' or 'KHR_materials_transmission' in mat.get('extensions', {})
            if not clear and not re.match(r'^(sea_backdrop|fx_)', label): everything.append(P[J])
            if rule is None or clear or 'emissiveTexture' in mat: continue
            q = dict(node=i, p=p, P=P, I=I, J=J, label=label, mat=mat.get('name', ''), m=m, rule=rule); prims.append(q)
    # ---- 部品に分けて、素材を決める
    pts, nrm, tri, tpart, info, off, touch, keep, grain = [], [], [], [], [], 0, [], [], []
    knobs = []
    rng = np.random.default_rng(5)
    for q in prims:
        P, J = q['P'], q['J']; key = np.unique(np.round(P * 2e4).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1); K = key[J]; k = key.max() + 1
        lab = connected_components(coo_matrix((np.ones(len(K) * 2), (np.r_[K[:, 0], K[:, 1]], np.r_[K[:, 1], K[:, 2]])), (k, k)), directed=False)[1][K[:, 0]]
        A = q['p']['attributes']; base = np.array(j['materials'][q['p']['material']].get('pbrMetallicRoughness', {}).get('baseColorFactor', (1, 1, 1, 1))[:3]) if 'material' in q['p'] else np.ones(3)
        C = g.acc(A['COLOR_0'])[:, :3].astype(float) if 'COLOR_0' in A else np.ones((len(P), 3)); C = np.clip(C * base, 0, 1) ** (1 / 2.2)
        names, lab = np.unique(lab, return_inverse=True); ps = []
        for t in range(len(names)):
            f = J[lab == t]; v = np.unique(f); X = P[v]; c = C[v]; c = c[np.argsort(c.sum(1))[int(len(c) * .6):]].mean(0); d = X.max(0) - X.min(0); e = X - X.mean(0); w, V = np.linalg.eigh(e.T @ e + np.eye(3) * 1e-12)
            ps.append(dict(c=c, lo=X.min(0), hi=X.max(0), dim=d, size=float(np.ptp(e @ V[:, 2])), axis=V[:, 2], mat=q['mat'], label=q['label'], by=True, box=float(np.prod(np.maximum(d, .003))), X=X))
        body = max(ps, key=lambda s: min(s['dim']) if teal(s['c']) else 0)
        for s in ps: mid = (s['lo'] + s['hi']) / 2; s['by'] = bool(np.all(mid > body['lo'] - .06) and np.all(mid < body['hi'] + np.array([.12, .13, .12]))); s['big'] = s is body
        kinds = [q['rule'](s) for s in ps]
        if all(x in (None, 'none') for x in kinds): continue
        q['first'] = len(info)
        for s, x in zip(ps, kinds):
            x = x or 'none'; tint = float(rng.random()) if x in TINT else -1.
            info.append((KIND.index(x), *s['axis'], tint, s['size'] if x != 'none' else 0., next((d for r, d in DENSE if re.match(r, q['label'])), 1.))); s['kind'] = x
            if re.match('cabinet_knobs', q['label']): knobs.append((s['lo'] + s['hi']) / 2)
            if re.match('step_stool|platform_step', q['label']) and s['kind'] == 'wood': touch.append((*((s['lo'] + s['hi']) / 2 * [1, 0, 1] + [0, s['hi'][1], 0]), .3, .8, q['first'], q['first'] + len(ps)))
            if re.match('chair_rattan_0|chair_blue_2|beach_bucket|kettle', q['label']) and s['kind'] != 'none' and s['size'] > .15: touch.append((*((s['lo'] + s['hi']) / 2 * [1, 0, 1] + [0, s['hi'][1], 0]), .16, .7, q['first'], q['first'] + len(ps)))
        q['parts'] = (q['first'], len(info)); keep.append(q)
        A = q['p']['attributes']; N = g.acc(A['NORMAL']).astype(float) @ np.linalg.inv(q['m'][:3, :3]) if 'NORMAL' in A else np.zeros_like(P)
        pts.append(P); nrm.append(N); tri.append(J + off); grain.append(along(P, J, g.acc(A['TEXCOORD_0']).astype(float)) if 'TEXCOORD_0' in A and re.search('wood|board', q['mat']) else np.zeros((len(J), 3))); tpart.append(lab + q['first']); off += len(P)
    if not keep: print('nothing hard in', src); return
    for q in keep:
        if re.match('cabinet_(doors|drawers)', q['label']): touch += [(*k, .13, .9, *q['parts']) for k in knobs]
    pts, nrm, tri, tpart = np.concatenate(pts), np.concatenate(nrm), np.concatenate(tri), np.concatenate(tpart); everything = np.concatenate(everything)
    exe = os.environ.get('WEAR_EXE', os.path.join(tempfile.gettempdir(), 'wear_bake')); cpp = HERE + '/wear.cpp'
    if not os.path.exists(exe) or os.path.getmtime(exe) < os.path.getmtime(cpp): subprocess.run(['g++', '-O3', '-march=native', '-std=c++20', '-pthread', cpp, '-o', exe], check=True)
    ROW = size // 256
    with tempfile.TemporaryDirectory() as d:
        with open(d + '/in', 'wb') as f:
            f.write(struct.pack('<8i', size, len(tri), len(info), len(everything), len(touch), ROW, len(pts), 0)); f.write(pts.astype('<f4').tobytes() + nrm.astype('<f4').tobytes() + tri.astype('<i4').tobytes() + tpart.astype('<i4').tobytes() + np.concatenate(grain).astype('<f4').tobytes())
            for x in info: f.write(struct.pack('<i6f', *x))
            for x in touch: f.write(struct.pack('<5f2i', *map(float, x[:5]), *map(int, x[5:])))
            f.write(everything.astype('<f4').tobytes())
        r = subprocess.run([exe, d + '/in', d + '/out'], check=True, capture_output=True, text=True).stdout; stat(r, info, keep); b = open(d + '/out', 'rb').read()
    nc, ns = struct.unpack_from('<2i', b); D, = struct.unpack_from('<f', b, 8); at = 12; nt = len(tri)
    chart = np.frombuffer(b, '<i4', nt, at); at += 4 * nt; uv = np.frombuffer(b, '<f4', nt * 6, at).reshape(-1, 3, 2); at += 24 * nt; band = np.frombuffer(b, '<i4', ns * 2, at).reshape(-1, 2); at += 8 * ns
    img = np.frombuffer(b, np.uint8, size * size * 4, at).reshape(size, size, 4).copy()
    rows = [[KIND[s], int(a) // ROW, int(e) // ROW] for s, (a, e) in enumerate(band) if e > a]
    from PIL import Image
    from scipy.ndimage import distance_transform_edt, gaussian_filter
    hole = img[..., 3] == 0; idx = distance_transform_edt(hole, return_distances=False, return_indices=True); m = img[..., :3][idx[0], idx[1]].astype(float)
    m = gaussian_filter(m, (.75, .75, 0))
    # 絵の形式は色の細かさを半分に落とすので、細かい 2 つ（角と深さ）は明るさ 1 つに：明るい = 角、暗い = 奥。青だけが触る所や色ぐあい
    e = np.clip(127.5 + (m[..., 0] - m[..., 1]) / 2, 0, 255); rgb = np.stack([e, e, m[..., 2]], 2).round().astype(np.uint8)
    buf = io.BytesIO(); Image.fromarray(rgb).save(buf, 'webp', quality=62, method=6)
    if os.environ.get('WEAR_PNG'): Image.fromarray(rgb).save(os.environ['WEAR_PNG'])
    # ---- 書き直す：使っている accessor だけを写し、硬い物には UV を足す
    out = bytearray(); views, accs = [], []; moved = {}
    def push(raw, **k):
        while len(out) % 4: out.append(0)
        views.append(dict(buffer=0, byteOffset=len(out), byteLength=len(raw), **k)); out.extend(raw); return len(views) - 1
    def keepacc(i, target=None):
        if i not in moved:
            a = dict(j['accessors'][i]); v = j['bufferViews'][a['bufferView']]; o = v.get('byteOffset', 0) + a.get('byteOffset', 0); it = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']] * {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}[a['componentType']]
            st = v.get('byteStride') or it; raw = np.lib.stride_tricks.as_strided(np.frombuffer(g.b, np.uint8, st * (a['count'] - 1) + it, o), (a['count'], it), (st, 1)); step = (it + 3) // 4 * 4 if target == 34962 else it
            r = np.zeros((a['count'], step), np.uint8); r[:, :it] = raw; k = {} if not target else dict(target=target); a.pop('byteOffset', None)
            if step != it or target == 34962: k['byteStride'] = step
            a['bufferView'] = push(r.tobytes(), **k); accs.append(a); moved[i] = len(accs) - 1
        return moved[i]
    def take(i, ix):                                                     # 点を選び直した写し
        a = dict(j['accessors'][i]); v = j['bufferViews'][a['bufferView']]; o = v.get('byteOffset', 0) + a.get('byteOffset', 0); it = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']] * {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}[a['componentType']]
        st = v.get('byteStride') or it; raw = np.lib.stride_tricks.as_strided(np.frombuffer(g.b, np.uint8, st * (a['count'] - 1) + it, o), (a['count'], it), (st, 1)); step = (it + 3) // 4 * 4; r = np.zeros((len(ix), step), np.uint8); r[:, :it] = raw[ix]
        a.pop('byteOffset', None); a['count'] = len(ix); a['bufferView'] = push(r.tobytes(), target=34962, byteStride=step); accs.append(a); return len(accs) - 1
    hard = {id(q['p']): q for q in keep}; twin = {}; at = 0; grown = 0
    for q in keep: q['t'] = slice(at, at + len(q['J'])); at += len(q['J'])
    j.setdefault('images', []); j.setdefault('textures', []); j.setdefault('samplers', [])
    tex = len(j['textures'])
    for mesh in j['meshes']:
        for p in mesh['primitives']:
            q = hard.get(id(p))
            if q is None:
                p['attributes'] = {k: keepacc(i, 34962) for k, i in p['attributes'].items()}
                if 'indices' in p: p['indices'] = keepacc(p['indices'], 34963)
                continue
            m = np.linalg.det(q['m'][:3, :3]) < 0; ch = chart[q['t']]; w = uv[q['t']]; w = w[:, ::-1] if m else w; I = q['I']; code = I * (nc + 1) + ch[:, None]
            _, first, inv = np.unique(code.reshape(-1), return_index=True, return_inverse=True); ix = I.reshape(-1)[first]; W = w.reshape(-1, 2)[first]; grown += len(ix) - len(q['P'])
            p['attributes'] = {k: take(i, ix) for k, i in p['attributes'].items() if k != 'TEXCOORD_1'}
            W = np.clip(np.round(W * 65535), 0, 65535).astype('<u2'); accs.append(dict(bufferView=push(W.tobytes(), target=34962, byteStride=4), componentType=5123, normalized=True, count=len(W), type='VEC2')); p['attributes']['TEXCOORD_1'] = len(accs) - 1
            K = inv.reshape(-1); big = len(ix) > 65535; accs.append(dict(bufferView=push(K.astype('<u4' if big else '<u2').tobytes(), target=34963), componentType=5125 if big else 5123, count=len(K), type='SCALAR')); p['indices'] = len(accs) - 1
            k = p.get('material')
            if k not in twin:
                t = copy.deepcopy(j['materials'][k]) if k is not None else dict(name='plain'); t['name'] = t.get('name', '') + '.worn'; t['occlusionTexture'] = dict(index=tex, texCoord=1, strength=0); t.setdefault('extras', {})['wear'] = dict(rows=rows, unit=round(D / size, 5), **({'scale': round(grow, 4)} if prop else {})); j['materials'].append(t); twin[k] = len(j['materials']) - 1
            p['material'] = twin[k]
    for im in j['images']:
        v = j['bufferViews'][im['bufferView']]; im['bufferView'] = push(g.b[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']])
    webp = any('EXT_texture_webp' in t.get('extensions', {}) for t in j['textures']); im = len(j['images'])
    if not webp: buf = io.BytesIO(); Image.fromarray(rgb).save(buf, 'png', optimize=True)
    j['images'].append(dict(name=name, mimeType='image/webp' if webp else 'image/png', bufferView=push(buf.getvalue()))); j['samplers'].append(dict(magFilter=9729, minFilter=9987, wrapS=33071, wrapT=33071))
    j['textures'].append(dict(name=name, sampler=len(j['samplers']) - 1, **({'extensions': {'EXT_texture_webp': {'source': im}}} if webp else {'source': im})))
    for a in j.get('animations', []):
        for s in a['samplers']: s['input'], s['output'] = keepacc(s['input']), keepacc(s['output'])
    for s in j.get('skins', []):
        if 'inverseBindMatrices' in s: s['inverseBindMatrices'] = keepacc(s['inverseBindMatrices'])
    # 使わなくなった材料をはずす
    live = sorted({p['material'] for m in j['meshes'] for p in m['primitives'] if 'material' in p}); to = {k: i for i, k in enumerate(live)}; j['materials'] = [j['materials'][k] for k in live]
    for m in j['meshes']:
        for p in m['primitives']:
            if 'material' in p: p['material'] = to[p['material']]
    while len(out) % 4: out.append(0)
    j['bufferViews'], j['accessors'], j['buffers'] = views, accs, [dict(byteLength=len(out))]; head = json.dumps(j, separators=(',', ':'), ensure_ascii=False).encode(); head += b' ' * (-len(head) % 4)
    open(dst, 'wb').write(struct.pack('<4sIIII', b'glTF', 2, 28 + len(head) + len(out), len(head), 0x4E4F534A) + head + struct.pack('<II', len(out), 0x004E4942) + out)
    print(f'{os.path.basename(src)}: {len(keep)} meshes, {len(info)} parts, points +{grown}, picture {len(buf.getvalue()) // 1000} kB, rows', ' '.join(f'{a}:{e - b}' for a, b, e in rows), f'-> {os.path.getsize(dst) / 1e6:.1f} MB')

if __name__ == '__main__':
    a = sys.argv[1:]; k = {}
    while '--size' in a: i = a.index('--size'); k['size'] = int(a[i + 1]); del a[i:i + 2]
    while '--prop' in a: i = a.index('--prop'); k['prop'] = a[i + 1]; del a[i:i + 2]
    while '--name' in a: i = a.index('--name'); k['name'] = a[i + 1]; del a[i:i + 2]
    while '--only' in a: i = a.index('--only'); k['only'] = a[i + 1]; del a[i:i + 2]
    main(a[0], a[1], **k)
