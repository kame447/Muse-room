#!/usr/bin/env python3
"""動かない物どうしの、すき間・角・下側のやわらかい暗さを、部屋の頂点の色に焼き込む。
  python3 shade.py もと.glb できあがり.glb [--strength 1.0]
使うのは numpy と Pillow、g++ だけ。shade.cpp が光線で「空がどれだけ見えるか」を測り、暗さが急に変わる所だけ面を細かく切る。
暗さは COLOR_0 に掛けてあるので、表示側の計算は増えず、どのビューアでもそのまま見える。形・UV・名前は変わらない。

動く物は、ほかの物に暗さを落とさない（下に跡が残らない）。動く物どうしの受け持ちは MOVES / AWAY の表。
"""
import copy, json, os, re, struct, subprocess, sys, tempfile
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
# 風で揺れる物：まわりの暗さは受けるが、まわりには落とさない
MOVES = re.compile(r'^(curtain(?!_rod|_fit)|towel_|.*leaves|.*stems|desk_plant|side_succulent|vase_flowers|hang_|pendant_|beach_grass|aq_(seaweed|anemone)|fx_)')
# 出たり消えたり、手に持たれたりする物：自分の形の暗さだけ
AWAY = re.compile(r'^(dev_bottle|dev_cork|dev_letter|dev_paper|dev_slip|dev_crate_new|dev_clock_(hour|minute|tide)|pc_mouse)')
# 地面。床と砂はなだらかに入れかわるので、たがいに暗くしない（境目に黒いふちが出ないように）
GROUND = re.compile(r'^(floor|dev_crate_sand|dev_bottle_sand)')
# そのまま残す物：光る物、透ける物、絵、泳ぐ魚、窓の外
LEAVE = re.compile(r'^(sea_backdrop|window_glass|pc_screen|aquarium_(lamp|back|glass|water)|aq_(surface|bubbles|clownfish|butterfly|fish|tang|eel|seahorse)|jelly_(bell|core|dots|tentacles|stand)|float_jelly|lamp_(bulb|shade)|pendant_(bulb|shade)|lantern_(flame|glass|candle)|fx_|dev_clock_shine|sea_glaze_none)')
# 暗くしすぎない物と、その割合
SOFT = [(re.compile(r'^(mat_core|plate_mat|doormat|chair_rattan_1|dev_clock_rope|side_table_coral)'), 0.5), (re.compile(r'^(aq_|aquarium_sand)'), 0.55), (re.compile(r'^(pc_keys|pc_base|pc_lid)'), 0.75), (re.compile(r'.*leaves$|^vase|^fruit'), 0.7), (re.compile(r'^(art_|dev_board|map)'), 0.7)]
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


class Glb:
    def __init__(s, path):
        b = open(path, 'rb').read()
        n = struct.unpack('<I', b[12:16])[0]
        s.j, s.b = json.loads(b[20:20 + n]), b[28 + n:]

    def acc(s, i):
        a = s.j['accessors'][i]
        v = s.j['bufferViews'][a['bufferView']]
        t, c, o = np.dtype(CT[a['componentType']]), NC[a['type']], v.get('byteOffset', 0) + a.get('byteOffset', 0)
        step = v.get('byteStride') or t.itemsize * c
        raw = np.frombuffer(s.b, np.uint8, step * (a['count'] - 1) + t.itemsize * c, o)
        d = np.lib.stride_tricks.as_strided(raw, (a['count'], t.itemsize * c), (step, 1)).copy().view(t).reshape(-1, c)
        if a.get('normalized'):
            d = d / np.float32(np.iinfo(t).max)
        return d


def matrix(n):
    if 'matrix' in n:
        return np.array(n['matrix'], float).reshape(4, 4).T
    m = np.eye(4)
    x, y, z, w = n.get('rotation', (0, 0, 0, 1))
    m[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * np.array(n.get('scale', (1, 1, 1)))
    m[:3, 3] = n.get('translation', (0, 0, 0))
    return m


def main(src, dst, strength=1.0, rays=160, err=0.05, fine=0.032, coarse=0.85, spare=None):
    g = Glb(src)
    j = g.j
    nodes, world = j['nodes'], {}

    def walk(i, m, top):
        w = m @ matrix(nodes[i])
        world[i] = (w, top or nodes[i].get('name', ''))
        for c in nodes[i].get('children', []):
            walk(c, w, top or nodes[i].get('name', ''))
    for r in j['scenes'][j.get('scene', 0)]['nodes']:
        walk(r, np.eye(4), None)
    # 画像の平均の色（まわりの色を拾った暗さにするため）
    prims, taken = [], set()
    for i, n in enumerate(nodes):
        if 'mesh' not in n or i not in world:
            continue
        if n['mesh'] in taken:                                           # 同じ形を使い回す物も、置き場所ごとに暗さが違う
            j['meshes'].append(copy.deepcopy(j['meshes'][n['mesh']]))
            n['mesh'] = len(j['meshes']) - 1
        taken.add(n['mesh'])
        for p in j['meshes'][n['mesh']]['primitives']:
            m = j['materials'][p['material']] if 'material' in p else {}
            prims.append(dict(name=n['name'], top=world[i][1], m=world[i][0], p=p, mat=m, clear=m.get('alphaMode') == 'BLEND' or 'KHR_materials_transmission' in m.get('extensions', {})))
    # --- 光をさえぎる物
    group, tris = {}, [[], []]                                           # 0: 動かない物、1: 地面、2..: 動く物どうし、地面の 1 枚ずつ
    for q in prims:
        P = g.acc(q['p']['attributes']['POSITION']).astype(float)
        q['P'] = P @ q['m'][:3, :3].T + q['m'][:3, 3]
        N = g.acc(q['p']['attributes']['NORMAL']).astype(float) @ np.linalg.inv(q['m'][:3, :3])
        q['N'] = N / np.maximum(1e-9, np.linalg.norm(N, axis=1))[:, None]
        q['I'] = g.acc(q['p']['indices']).reshape(-1, 3).astype(np.int64)
        q['leave'] = bool(LEAVE.match(q['name']) or q['clear'])
        if q['leave']:
            continue
        kind = q['kind'] = 2 if AWAY.match(q['name']) else 1 if MOVES.match(q['name']) else 3 if GROUND.match(q['name']) else 0
        T = q['P'][q['I'] if np.linalg.det(q['m'][:3, :3]) > 0 else q['I'][:, ::-1]]    # 鏡写しの物は表と裏をもどす
        q['sees'] = {0: [0, 1], 1: [0, 1], 2: [], 3: [0]}[kind]
        if kind in (0, 3) and not AWAY.match(q['name']):
            tris[0 if kind == 0 else 1].append(T)
        if kind:
            key = (kind, q['top'] if kind != 3 else q['name'])
            if key not in group:
                group[key] = len(tris)
                tris.append([])
            tris[group[key]].append(T)
            q['sees'] = q['sees'] + [group[key]]
    todo = [q for q in prims if not q['leave']]
    with tempfile.TemporaryDirectory() as d:
        with open(d + '/in', 'wb') as f:
            f.write(struct.pack('<i', len(tris)))
            for t in tris:
                t = np.concatenate(t) if t else np.zeros((0, 3, 3))
                f.write(struct.pack('<i', len(t)))
                f.write(t.astype('<f4').tobytes())
            f.write(struct.pack('<i', len(todo)))
            for q in todo:
                f.write(struct.pack(f"<{4 + len(q['sees'])}i", len(q['P']), len(q['I']), len(q['sees']), q['kind'] != 1, *q['sees']))
                f.write(q['P'].astype('<f4').tobytes() + q['N'].astype('<f4').tobytes() + q['I'].astype('<i4').tobytes())
        exe = os.environ.get('SHADE_EXE') or d + '/shade'
        if not os.path.exists(exe):
            subprocess.run(['g++', '-O3', '-march=native', '-std=c++20', '-pthread', HERE + '/shade.cpp', '-o', exe], check=True)
        subprocess.run([exe, d + '/in', d + '/out', str(rays), str(err), str(fine), str(coarse)], check=True)
        out = open(d + '/out', 'rb').read()
    # --- 頂点の色に掛けて、書き直す
    at, blob, views, accs = 0, bytearray(), [], []

    def put(a, typ, comp, norm=False, stride=None, target=34962, mm=False):
        while len(blob) % 4:
            blob.append(0)
        raw = a.tobytes()
        v = dict(buffer=0, byteOffset=len(blob), byteLength=len(raw), target=target)
        if stride:
            v['byteStride'] = stride
        views.append(v)
        blob.extend(raw)
        e = dict(bufferView=len(views) - 1, componentType=comp, count=len(a), type=typ)
        if norm:
            e['normalized'] = True
        if mm:
            e['min'], e['max'] = [float(x) for x in a.min(0)], [float(x) for x in a.max(0)]
        accs.append(e)
        return len(accs) - 1
    images = {}
    for k, im in enumerate(j.get('images', [])):
        v = j['bufferViews'][im['bufferView']]
        images[k] = g.b[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]
    mean = {}

    def albedo(m):
        pb = m.get('pbrMetallicRoughness', {})
        c = np.array(pb.get('baseColorFactor', (1, 1, 1, 1))[:3], float)
        if 'baseColorTexture' in pb:
            t = j['textures'][pb['baseColorTexture']['index']]
            k = t.get('source', t.get('extensions', {}).get('EXT_texture_webp', {}).get('source'))
            if k not in mean:
                try:
                    from PIL import Image
                    import io
                    im = np.asarray(Image.open(io.BytesIO(images[k])).convert('RGB').resize((32, 32)), float) / 255
                    mean[k] = (im ** 2.2).mean((0, 1))
                except Exception:
                    mean[k] = np.array([.5, .42, .34])
            c = c * mean[k]
        return c
    v0 = v1 = 0
    for q in prims:
        p, A = q['p'], q['p']['attributes']
        D = {k: g.acc(i) for k, i in A.items()}
        v0 += len(q['P'])
        I = q['I']
        if not q['leave']:
            nv, nt = struct.unpack_from('<2i', out, at)
            at += 8
            n0 = len(q['P'])
            pair = np.frombuffer(out, '<i4', 2 * (nv - n0), at).reshape(-1, 2)
            at += 8 * (nv - n0)
            I = np.frombuffer(out, '<i4', nt * 3, at).reshape(-1, 3)
            at += 12 * nt
            seen = np.frombuffer(out, '<f4', nv, at).astype(float)
            at += 4 * nv
            for k in D:                                                  # 新しい点は、辺のまん中。前の点から順に作られている
                a = np.zeros((nv, D[k].shape[1]), np.float64)
                a[:n0] = D[k]
                i = n0
                while i < nv:                                            # 親がもうできている所までを、まとめて
                    e = i + int(np.argmax(np.append(pair[i - n0:].max(1) >= i, True)))
                    a[i:e] = (a[pair[i - n0:e - n0, 0]] + a[pair[i - n0:e - n0, 1]]) / 2
                    i = e
                if k == 'NORMAL':
                    a /= np.maximum(1e-9, np.linalg.norm(a, axis=1))[:, None]
                D[k] = a.astype(np.float32)
            col = D['COLOR_0'][:, :3].astype(float) if 'COLOR_0' in D else np.ones((nv, 3))
            soft = next((s for r, s in SOFT if r.match(q['name'])), 1.0)
            v = np.clip(seen, 0, 1)
            v = 1 - (1 - v ** 1.9) * 0.97 * strength * soft
            v = np.maximum(v, 0.24)[:, None]                             # いちばん奥でも真っ黒にはしない
            al = np.clip(albedo(q['mat']) * col, 0, 0.9)                 # 近くの面の照り返し：明るい色ほど、暗がりが浅く、色が残る
            a_, b_, c_ = 2.0404 * al - 0.3324, -4.7951 * al + 0.6417, 2.7552 * al + 0.6903
            tone = v + 0.5 * (np.maximum(v, ((v * a_ + b_) * v + c_) * v) - v)
            warm = tone ** np.array([0.94, 1.0, 1.08])                   # 灰色でなく、少し茶に寄せる
            D['COLOR_0'] = np.clip(col * warm, 0, 1)
            D['_NEW'] = (np.arange(nv) >= n0).astype(np.float32)[:, None]    # 切り足した点の印。thin.mjs がこの中からだけ間引いて、印を消す
            q['tone'] = tone
        elif 'COLOR_0' in D and D['COLOR_0'].shape[1] == 3:
            D['COLOR_0'] = D['COLOR_0'].astype(float)
        used = np.unique(I)
        if len(used) < len(next(iter(D.values()))):
            back = np.zeros(used.max() + 1, np.int64)
            back[used] = np.arange(len(used))
            I, D = back[I], {k: a[used] for k, a in D.items()}
        n = len(used)
        v1 += n
        att = {}
        for k, a in D.items():
            if k.startswith('COLOR') and (a.shape[1] == 3 or not q['leave']):
                c = np.zeros((n, 4), '<u2')
                c[:, :3] = np.round(a[:, :3] * 65535)
                att[k] = put(c, 'VEC3', 5123, True, 8)
            elif k.startswith('COLOR'):
                att[k] = put(np.round(np.clip(a, 0, 1) * 65535).astype('<u2'), 'VEC4', 5123, True)
            else:
                att[k] = put(a.astype('<f4'), {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4'}[a.shape[1]], 5126, mm=k == 'POSITION')
        p['attributes'] = att
        p['indices'] = put(I.reshape(-1, 1).astype('<u2' if n < 65535 else '<u4'), 'SCALAR', 5123 if n < 65535 else 5125, target=34963)
    for k, im in enumerate(j.get('images', [])):
        while len(blob) % 4:
            blob.append(0)
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=len(images[k])))
        blob.extend(images[k])
        im['bufferView'] = len(views) - 1
    while len(blob) % 4:
        blob.append(0)
    j['accessors'], j['bufferViews'], j['buffers'] = accs, views, [dict(byteLength=len(blob))]
    t = json.dumps(j, ensure_ascii=False, separators=(',', ':')).encode()
    t += b' ' * (-len(t) % 4)
    with open(dst, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(t) + len(blob)) + struct.pack('<I4s', len(t), b'JSON') + t + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
    print(f'{os.path.basename(src)}: 頂点 {v0} -> {v1}, {os.path.getsize(src) / 1e6:.1f} MB -> {os.path.getsize(dst) / 1e6:.1f} MB')
    if spare:
        grow = sorted(((len(q['tone']) - len(q['P']), q['name']) for q in todo), reverse=True)[:25]
        print(grow)


if __name__ == '__main__':
    a = sys.argv[1:]
    opt = {}
    while '--' in ' '.join(a):
        k = next(i for i, x in enumerate(a) if x.startswith('--'))
        opt[a[k][2:]] = float(a[k + 1])
        del a[k:k + 2]
    if 'rays' in opt:
        opt['rays'] = int(opt['rays'])
    main(a[0], a[1], **opt)
