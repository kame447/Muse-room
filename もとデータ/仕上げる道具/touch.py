"""部屋の物どうしの突き抜け、同じ高さで重なる面、浮いている物を洗い出す。
   python3 touch.py room.glb out.json   （影を入れる前の、export.py で書き出した glb で使う。影で面が細かくなると遅い）
   部品 = 点を共有してつながっている形。違う部品の組ごとに、貫いている深さ、範囲、見える所かどうかを調べる。"""
import sys, os, json, re, struct, subprocess, tempfile
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import shade as S
SKIP = re.compile(r'^(sea_backdrop|window_glass|aquarium_(water|glass|back)|aq_(surface|bubbles)|fx_|dev_clock_shine|dev_bottle_shine|lantern_(glass|flame)|dev_clock_glass|sea_glaze)')

def parts(path):
    """(名前, 三角形 n×3×3, 法線なし) を部品ごとに"""
    g = S.Glb(path); j = g.j; nodes = j['nodes']; par = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    out = []
    def world(i):
        m = np.eye(4)
        while i is not None:
            m = S.matrix(nodes[i]) @ m; i = par.get(i)
        return m
    for i, n in enumerate(nodes):
        if 'mesh' not in n: continue
        m = world(i); T = []
        for p in j['meshes'][n['mesh']]['primitives']:
            P = g.acc(p['attributes']['POSITION']).astype(float); I = g.acc(p['indices']).reshape(-1, 3).astype(np.int64)
            P = P @ m[:3, :3].T + m[:3, 3]; T.append(P[I if np.linalg.det(m[:3, :3]) > 0 else I[:, ::-1]])
        T = np.concatenate(T); key = np.round(T.reshape(-1, 3) * 2e4).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); I = inv.reshape(-1, 3); k = I.max() + 1
        _, lab = connected_components(coo_matrix((np.ones(len(I) * 2), (np.r_[I[:, 0], I[:, 1]], np.r_[I[:, 1], I[:, 2]])), (k, k)), directed=False); l = lab[I[:, 0]]
        up = par.get(i); top = nodes[up]['name'] if up is not None else ''
        for q, c in enumerate(np.unique(l)): out.append(dict(node=n['name'], top=top, k=q, T=T[l == c]))
    return out

def main(path, dst, *a):
    ps = [p for p in parts(path) if not SKIP.match(p['node'])]
    here = os.path.dirname(os.path.abspath(__file__)); exe = os.environ.get('TOUCH_EXE', os.path.join(tempfile.gettempdir(), 'touch_parts'))
    if not os.path.exists(exe) or os.path.getmtime(exe) < os.path.getmtime(here + '/touch.cpp'): subprocess.run(['g++', '-O3', '-march=native', '-std=c++20', '-pthread', here + '/touch.cpp', '-o', exe], check=True)
    with tempfile.TemporaryDirectory() as d:
        with open(d + '/in', 'wb') as f:
            f.write(struct.pack('<i', len(ps)))
            for p in ps: f.write(struct.pack('<i', len(p['T']))); f.write(p['T'].astype('<f4').tobytes())
        subprocess.run([exe, d + '/in', d + '/out'], check=True); rows = [r.split() for r in open(d + '/out')]
    name = [f"{p['node'].rsplit('.', 1)[0]}#{p['k']}" for p in ps]; info = [dict(name=n, top=p['top'], node=p['node'], lo=p['T'].min((0, 1)).round(3).tolist(), hi=p['T'].max((0, 1)).round(3).tolist(), tris=len(p['T'])) for n, p in zip(name, ps)]
    pairs, comp = [], []
    for r in rows:
        if r[0] == 'P': v = [float(x) for x in r[3:]]; pairs.append(dict(a=int(r[1]), b=int(r[2]), cuts=int(v[0]), at=[round(x, 3) for x in v[1:4]], size=round(v[4], 3), depth_a=round(v[5], 4), part_a=round(v[6], 3), depth_b=round(v[7], 4), part_b=round(v[8], 3), flat=round(v[9], 5), seen=round(v[10], 3), gap=round(v[11], 4)))
        elif r[0] == 'C': info[int(r[1])].update(closed=float(r[2]), area=round(float(r[3]), 4))
    json.dump(dict(parts=info, pairs=pairs), open(dst, 'w')); print(len(ps), 'parts', len(pairs), 'pairs that meet')
if __name__ == '__main__': main(*sys.argv[1:])
