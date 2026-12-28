#!/usr/bin/env python3
"""muse.blend から書き出した glb を、大きいモデル/muse.glb と同じ形に仕上げる。使うのは numpy だけ。
  python3 muse_finish.py 書き出した.glb ../大きいモデル/muse.glb
・毛に裏向きの面を足す  ・顔とお腹の面の向きを起こして、下半分が暗く沈まないようにする
・甲羅に入る時だけ使う骨（veil、cave、bowl）を、はじめから見えない大きさにして、出し入れを一瞬で切り替える
・肌の重み、色、表情の形を少ないビットで書く"""
import sys
import json
import struct
import numpy as np

COMP = {5120: '<i1', 5121: '<u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
DIM = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4, MAT4=16)


class Glb:
    def __init__(self, path):
        with open(path, 'rb') as fh:
            d = fh.read()
        jl = struct.unpack_from('<I', d, 12)[0]
        self.js = json.loads(d[20:20 + jl].decode('utf-8'))
        bs = 20 + jl
        self.bin = d[bs + 8:bs + 8 + struct.unpack_from('<I', d, bs)[0]]
        self.arr = [self._read(a) for a in self.js['accessors']]
        self.img = [self.bin[(b := self.js['bufferViews'][i['bufferView']]).get('byteOffset', 0):b.get('byteOffset', 0) + b['byteLength']] for i in self.js.get('images', [])]

    def _read(self, a):
        x = self._dense(a, a['count'])
        if 'sparse' in a:                                                  # Blender はモーフをはじめから疎な形で書く
            q = a['sparse']
            i = self._dense(dict(q['indices'], type='SCALAR'), q['count'])[:, 0]
            x[i] = self._dense(dict(q['values'], type=a['type'], componentType=a['componentType']), q['count'])
        return x

    def _dense(self, a, n):
        k, ty = DIM[a['type']], np.dtype(COMP[a['componentType']])
        if 'bufferView' not in a:
            return np.zeros((n, k), ty)
        b = self.js['bufferViews'][a['bufferView']]
        o = b.get('byteOffset', 0) + a.get('byteOffset', 0)
        st = b.get('byteStride') or ty.itemsize * k
        raw = np.frombuffer(self.bin, np.uint8, st * (n - 1) + ty.itemsize * k, o)
        ix = np.arange(n)[:, None] * st + np.arange(ty.itemsize * k)[None]
        return np.frombuffer(raw[ix].tobytes(), ty).reshape(n, k).copy()

    def add(self, a, typ, minmax=False):
        a = np.asarray(a)
        a = a.reshape(len(a), DIM[typ])
        d = dict(count=len(a), type=typ, componentType={np.dtype(v): k for k, v in COMP.items()}[a.dtype.newbyteorder('<')])
        self.js['accessors'].append(d)
        self.arr.append(a)
        return len(self.arr) - 1

    def save(self, path, sparse=()):
        """accessor ごとに詰め直して書く。sparse：0 の行がほとんどの accessor は、動く点だけを書く。"""
        js = self.js
        blob = bytearray()
        views = []

        def view(b, stride=None, target=None):
            while len(blob) % 4:
                blob.append(0)
            v = dict(buffer=0, byteOffset=len(blob), byteLength=len(b))
            if stride:
                v['byteStride'] = stride
            if target:
                v['target'] = target
            blob.extend(b)
            views.append(v)
            return len(views) - 1
        vert, idx = set(), set()
        used = set()
        for m in js['meshes']:
            for p in m['primitives']:
                vert |= set(p['attributes'].values())
                idx.add(p['indices'])
                for t in p.get('targets', []):
                    used |= set(t.values())
        used |= vert | idx | {s['inverseBindMatrices'] for s in js.get('skins', []) if 'inverseBindMatrices' in s}
        for an in js.get('animations', []):
            for s in an['samplers']:
                used |= {s['input'], s['output']}
        keep = sorted(used)
        new = {o: i for i, o in enumerate(keep)}
        acc = []
        for o in keep:
            a, x = dict(js['accessors'][o]), self.arr[o]
            for k in ('bufferView', 'byteOffset', 'sparse'):
                a.pop(k, None)
            a['count'] = len(x)
            if 'min' in a or a.get('_mm'):
                a.update(min=[float(v) for v in x.min(0)], max=[float(v) for v in x.max(0)])
            a.pop('_mm', None)
            if o in sparse:
                rows = np.where(np.abs(x).max(1) > 0)[0]
                if len(rows) == 0:
                    acc.append(a)
                    continue
                if len(rows) * (x.shape[1] * x.itemsize + 2) < 0.8 * x.nbytes:
                    a['sparse'] = dict(count=len(rows), indices=dict(bufferView=view(rows.astype('<u2' if len(x) < 65536 else '<u4').tobytes()), componentType=5123 if len(x) < 65536 else 5125),
                                       values=dict(bufferView=view(x[rows].tobytes())))
                    acc.append(a)
                    continue
            row = x.shape[1] * x.itemsize
            if o in vert and row % 4:
                pad = -row % 4
                b = np.concatenate([x.view(np.uint8).reshape(len(x), row), np.zeros((len(x), pad), np.uint8)], 1).tobytes()
                a['bufferView'] = view(b, row + pad, 34962)
            else:
                a['bufferView'] = view(x.tobytes(), None, 34962 if o in vert else 34963 if o in idx else None)
            acc.append(a)
        js['accessors'] = acc
        for m in js['meshes']:
            for p in m['primitives']:
                p['attributes'] = {k: new[v] for k, v in p['attributes'].items()}
                p['indices'] = new[p['indices']]
                if 'targets' in p:
                    p['targets'] = [{k: new[v] for k, v in t.items()} for t in p['targets']]
        for s in js.get('skins', []):
            if 'inverseBindMatrices' in s:
                s['inverseBindMatrices'] = new[s['inverseBindMatrices']]
        for an in js.get('animations', []):
            for s in an['samplers']:
                s['input'], s['output'] = new[s['input']], new[s['output']]
        for i, b in zip(js.get('images', []), self.img):
            i['bufferView'] = view(b)
        while len(blob) % 4:
            blob.append(0)
        js['bufferViews'] = views
        js['buffers'] = [dict(byteLength=len(blob))]
        h = json.dumps(js, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        h += b' ' * (-len(h) % 4)
        with open(path, 'wb') as fh:
            fh.write(struct.pack('<III', 0x46546C67, 2, 28 + len(h) + len(blob)))
            fh.write(struct.pack('<II', len(h), 0x4E4F534A) + h)
            fh.write(struct.pack('<II', len(blob), 0x004E4942) + bytes(blob))
        return 28 + len(h) + len(blob)


def _mat(js, p):
    return js['materials'][p.get('material', 0)].get('name')


def double_fur(g):
    """毛（材質 FurTips）の三角に、裏向きの三角を同じ頂点で足す。両面表示の材質だと three.js が裏の面の法線を裏返して黒く沈むので、
    片面の材質のまま裏にも面を持たせる（頂点は増えない）。もう足してあるときは何もしない。"""
    for m in g.js['materials']:
        if m.get('name') == 'FurTips':                     # 毛先の絵の透ける所は描かない（並べ替えの要らない切り抜き）
            m['alphaMode'], m['alphaCutoff'] = 'MASK', 0.4
    for m in g.js['meshes']:
        for p in m['primitives']:
            if _mat(g.js, p) != 'FurTips':
                continue
            ix = g.arr[p['indices']].reshape(-1, 3)
            n = len(ix)
            if n % 2 == 0 and (ix[:n // 2][:, [0, 2, 1]] == ix[n // 2:]).all():
                continue
            g.arr[p['indices']] = np.concatenate([ix, ix[:, [0, 2, 1]]]).reshape(-1, 1)


def light_face(g, lift=0.95, tilt=0.22, flat=0.45):
    """顔（材質 Face）は下半分が下を向いて暗く沈み、横も片側だけ暗くなるので、面の法線だけを前へそろえ、下へ行くほど上へ起こす
    （形は変えない）。お腹の甲羅も、下の方だけ少し起こす。端から端まで、ほぼ同じ明るさに見せるため。済んでいるときは何もしない。"""
    ex = g.js['asset'].setdefault('extras', {})
    if ex.get('face_light'):
        return
    ex['face_light'] = 1

    def unit(N):
        return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)

    def up(P, N):
        t = np.clip((0.83 - P[:, 1]) / 0.19, 0, 1)
        t = t * t * (3 - 2 * t)
        N = N * (1 - flat) + flat * np.array([0.0, 0.05, 1.0])
        return unit(N + np.stack([0 * t, lift * t, tilt * t], 1))

    def belly(P, N):
        t = np.clip((0.42 - P[:, 1]) / 0.26, 0, 1) * np.clip((N[:, 2] + 0.2) / 0.5, 0, 1)
        return unit(N + np.stack([0 * t, 0.42 * t, 0.06 * t], 1))
    done = set()
    for m in g.js['meshes']:
        for p in m['primitives']:
            fn = {'Face': up, 'Plastron': belly}.get(_mat(g.js, p))
            if not fn:
                continue
            i, j = p['attributes']['POSITION'], p['attributes']['NORMAL']
            if j in done:
                continue
            done.add(j)
            P, N = np.asarray(g.arr[i], float), np.asarray(g.arr[j], float)
            M = fn(P, N)
            for q in p.get('targets', []):      # ほっぺが大きくなる表情でも、丸の縁が見えないように差分もそろえる
                if 'NORMAL' in q and q['NORMAL'] not in done:
                    done.add(q['NORMAL'])
                    g.arr[q['NORMAL']] = (fn(P + g.arr[q['POSITION']], N + g.arr[q['NORMAL']]) - M).astype(np.float32)
            g.arr[j] = M.astype(np.float32)


def park(g, names=('veil_1', 'veil_2', 'veil_3', 'veil_4', 'cave', 'bowl'), s=0.001):
    """tuck のときだけ使う骨を、はじめから見えない大きさにしておく（動きのつなぎ目や、動きを止めたときに出てこない）。"""
    for n in g.js['nodes']:
        if n.get('name') in names and 'mesh' not in n:
            n['scale'] = [s, s, s]


def slim(g, morph_eps=1e-6):
    """見た目を変えずに軽くする：肌の重み・色・毛の法線を少ないビットで、表情のモーフは動く点だけ。"""
    done, sparse = {}, set()
    ext = False

    def once(i, fn):
        if i not in done:
            done[i] = True
            fn(i)
    for m in g.js['materials']:
        if m.get('name') == 'FurLayers':                                  # muse_fur.js を通さずに出したときも、毛のない緑の体に見える
            m.setdefault('pbrMetallicRoughness', {})['baseColorFactor'] = [0.29, 0.38, 0.16, 1.0]
    for m in g.js['meshes']:
        for p in m['primitives']:
            fur = _mat(g.js, p) in ('FurTips', 'FurLayers')
            at = p['attributes']
            if fur:
                at.pop('COLOR_1', None)                                   # _FUR の写しは要らない

            def w8(i):
                w = g.arr[i].astype(float)
                top = 255 if fur else 65535
                w = w / w.sum(1, keepdims=True) * top
                q = np.floor(w)
                for _ in range(4):                                        # 合計をちょうど 1 に
                    r = (top - q.sum(1)).astype(int)
                    k = np.argmax(w - q, 1)
                    q[np.arange(len(q)), k] += np.where(r > 0, 1, 0)
                    w[np.arange(len(q)), k] -= 1e3
                g.arr[i] = q.astype('<u1' if fur else '<u2')
                g.js['accessors'][i].update(componentType=5121 if fur else 5123, normalized=True)

            def c8(i):
                g.arr[i] = np.round(np.clip(g.arr[i], 0, 1) * (255 if fur else 65535)).astype('<u1' if fur else '<u2')
                g.js['accessors'][i].update(componentType=5121 if fur else 5123, normalized=True)

            def n8(i):
                v = g.arr[i] / np.linalg.norm(g.arr[i], axis=1, keepdims=True)
                g.arr[i] = np.round(v * 127).astype('<i1')
                g.js['accessors'][i].update(componentType=5120, normalized=True)
                g.js['accessors'][i].pop('min', None), g.js['accessors'][i].pop('max', None)
            if 'WEIGHTS_0' in at and g.arr[at['WEIGHTS_0']].dtype == np.float32:
                once(at['WEIGHTS_0'], w8)
            if 'COLOR_0' in at and g.arr[at['COLOR_0']].dtype == np.float32:
                once(at['COLOR_0'], c8)
            if fur and g.arr[at['NORMAL']].dtype == np.float32:
                once(at['NORMAL'], n8)
                ext = True
            if '_FUR' in at and g.arr[at['_FUR']].dtype == np.float32:     # 毛並みの向きと長さ（0〜1）
                a = at['_FUR']
                g.arr[a] = np.round(np.clip(g.arr[a], 0, 1) * 255).astype('<u1')
                g.js['accessors'][a].update(componentType=5121, normalized=True)
                g.js['accessors'][a].pop('min', None), g.js['accessors'][a].pop('max', None)
            for t in p.get('targets', []):
                for i in t.values():
                    a = g.arr[i]
                    a[np.abs(a).max(1) < morph_eps] = 0
                    sparse.add(i)
    if ext:
        for k in ('extensionsUsed', 'extensionsRequired'):
            g.js.setdefault(k, [])
            if 'KHR_mesh_quantization' not in g.js[k]:
                g.js[k].append('KHR_mesh_quantization')
    return sparse


PARK = ('veil_1', 'veil_2', 'veil_3', 'veil_4', 'cave', 'bowl')


def switch(g):
    """甲羅の中の暗がりの骨は、大きさだけを、途中の大きさなしで切り替える。"""
    for a in g.js.get('animations', []):
        keep = []
        for c in a['channels']:
            n = g.js['nodes'][c['target']['node']].get('name')
            if n in PARK:
                if c['target']['path'] != 'scale':
                    continue
                if n != 'bowl':
                    s = a['samplers'][c['sampler']]
                    s['interpolation'] = 'STEP'
            keep.append(c)
        a['channels'] = keep


if __name__ == '__main__':
    src, dst = sys.argv[1:3]
    g = Glb(src)
    double_fur(g), light_face(g), park(g, PARK), switch(g)
    print(dst, round(g.save(dst, slim(g)) / 1e6, 1), 'MB', len(g.js.get('animations', [])), '個の動き')
