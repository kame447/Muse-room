// Finds where the parts of the room run into each other. Called by touch.py; plain binary in, one line of text per finding out.
#include <vector>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <algorithm>
#include <thread>
#include <atomic>
#include <unordered_map>
#include <map>
#include <array>
#include <random>
using namespace std;
struct V { float x, y, z; };
static V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; } static V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; } static V operator*(V a, float k) { return {a.x * k, a.y * k, a.z * k}; }
static float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; } static V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static float len(V a) { return sqrtf(dot(a, a)); } static V norm(V a) { float l = len(a); return l > 1e-12f ? a * (1 / l) : V{0, 1, 0}; }
struct Tri { V a, e1, e2; };
struct Node { V lo, hi; int left, n; };                                  // n > 0: leaf with n triangles from left; else children left, left + 1
struct Bvh {
  vector<Tri> t; vector<Node> nodes; vector<V> c, lo, hi;
  void build() {
    int n = t.size(); if (!n) return; vector<int> id(n); c.resize(n); lo.resize(n); hi.resize(n);
    for (int i = 0; i < n; i++) { V p = t[i].a, q = p + t[i].e1, r = p + t[i].e2; id[i] = i; lo[i] = {min({p.x, q.x, r.x}), min({p.y, q.y, r.y}), min({p.z, q.z, r.z})}; hi[i] = {max({p.x, q.x, r.x}), max({p.y, q.y, r.y}), max({p.z, q.z, r.z})}; c[i] = (lo[i] + hi[i]) * .5f; }
    nodes.reserve(2 * n); nodes.push_back({}); split(0, id, 0, n); vector<Tri> s(n); for (int i = 0; i < n; i++) s[i] = t[id[i]]; t.swap(s);
  }
  static float at(const V& v, int k) { return k == 0 ? v.x : k == 1 ? v.y : v.z; }
  static void grow(V& l, V& h, V a, V b) { l = {min(l.x, a.x), min(l.y, a.y), min(l.z, a.z)}; h = {max(h.x, b.x), max(h.y, b.y), max(h.z, b.z)}; }
  static float area(V l, V h) { V d = h - l; return d.x < 0 ? 0 : d.x * d.y + d.y * d.z + d.z * d.x; }
  void split(int me, vector<int>& id, int from, int to) {
    const float B = 1e30f; V l{B, B, B}, h{-B, -B, -B}, cl = l, ch = h; for (int i = from; i < to; i++) { grow(l, h, lo[id[i]], hi[id[i]]); grow(cl, ch, c[id[i]], c[id[i]]); }
    nodes[me].lo = l; nodes[me].hi = h; int n = to - from; float best = n * area(l, h); int axis = -1; float cut = 0;
    if (n > 3) for (int k = 0; k < 3; k++) { float a = at(cl, k), w = at(ch, k) - a; if (w < 1e-7f) continue; const int N = 16; int cnt[N] = {}; V bl[N], bh[N]; for (int i = 0; i < N; i++) { bl[i] = {B, B, B}; bh[i] = {-B, -B, -B}; }
        for (int i = from; i < to; i++) { int b = min(N - 1, int((at(c[id[i]], k) - a) / w * N)); cnt[b]++; grow(bl[b], bh[b], lo[id[i]], hi[id[i]]); }
        float ra[N]; int rc[N]; V rl{B, B, B}, rh{-B, -B, -B}; int q = 0; for (int i = N - 1; i > 0; i--) { q += cnt[i]; if (cnt[i]) grow(rl, rh, bl[i], bh[i]); ra[i] = area(rl, rh); rc[i] = q; }
        V ll{B, B, B}, lh{-B, -B, -B}; q = 0; for (int i = 0; i < N - 1; i++) { q += cnt[i]; if (cnt[i]) grow(ll, lh, bl[i], bh[i]); if (!q || !rc[i + 1]) continue; float cost = q * area(ll, lh) + rc[i + 1] * ra[i + 1] + area(l, h); if (cost < best) { best = cost; axis = k; cut = a + w * (i + 1) / N; } } }
    if (axis < 0) { if (n <= 12) { nodes[me].left = from; nodes[me].n = n; return; } axis = 0; float w = ch.x - cl.x; if (ch.y - cl.y > w) { axis = 1; w = ch.y - cl.y; } if (ch.z - cl.z > w) axis = 2; cut = (at(cl, axis) + at(ch, axis)) / 2; }
    int m = partition(id.begin() + from, id.begin() + to, [&](int i) { return at(c[i], axis) < cut; }) - id.begin(); if (m == from || m == to) m = (from + to) / 2;
    int left = nodes.size(); nodes.push_back({}); nodes.push_back({}); nodes[me].left = left; nodes[me].n = 0; split(left, id, from, m); split(left + 1, id, m, to);
  }
  /** distance to the first thing hit, or far */
  float hit(V o, V d, float far, bool& back) const {
    if (nodes.empty()) return far; V inv{1 / d.x, 1 / d.y, 1 / d.z}; int st[64], n = 0; st[n++] = 0;
    while (n) { const Node& q = nodes[st[--n]];
      float x0 = (q.lo.x - o.x) * inv.x, x1 = (q.hi.x - o.x) * inv.x, y0 = (q.lo.y - o.y) * inv.y, y1 = (q.hi.y - o.y) * inv.y, z0 = (q.lo.z - o.z) * inv.z, z1 = (q.hi.z - o.z) * inv.z;
      float a = max({min(x0, x1), min(y0, y1), min(z0, z1), 0.f}), b = min({max(x0, x1), max(y0, y1), max(z0, z1), far}); if (a > b) continue;
      if (q.n) { for (int i = q.left; i < q.left + q.n; i++) { const Tri& t_ = t[i]; V p = cross(d, t_.e2); float det = dot(t_.e1, p); if (fabsf(det) < 1e-12f) continue; float k = 1 / det; V s = o - t_.a; float u = dot(s, p) * k; if (u < 0 || u > 1) continue; V r = cross(s, t_.e1); float v = dot(d, r) * k; if (v < 0 || u + v > 1) continue; float w = dot(t_.e2, r) * k; if (w > 1e-4f && w < far) { far = w; back = det < 0; } } }
      else { st[n++] = q.left; st[n++] = q.left + 1; } }
    return far;
  }
};

template <class F> static void spread(size_t n, F f) { atomic<size_t> i{0}; vector<thread> w; for (unsigned k = 0; k < max(1u, thread::hardware_concurrency()); k++) w.emplace_back([&] { for (;;) { size_t a = i.fetch_add(64); if (a >= n) break; for (size_t j = a; j < min(n, a + 64); j++) f(j); } }); for (auto& t : w) t.join(); }
static float near(const Bvh& w, V p, float far, V& q, int& id) {              // closest point on the surface
  if (w.nodes.empty()) return far; int st[64], n = 0; st[n++] = 0; float best = far * far;
  auto box = [&](const Node& b) { float x = max({b.lo.x - p.x, 0.f, p.x - b.hi.x}), y = max({b.lo.y - p.y, 0.f, p.y - b.hi.y}), z = max({b.lo.z - p.z, 0.f, p.z - b.hi.z}); return x * x + y * y + z * z; };
  while (n) { const Node& b = w.nodes[st[--n]]; if (box(b) >= best) continue;
    if (b.n) for (int i = b.left; i < b.left + b.n; i++) { const Tri& t = w.t[i]; V ap = p - t.a; float d1 = dot(t.e1, ap), d2 = dot(t.e2, ap); V c = t.a;
        float e11 = dot(t.e1, t.e1), e12 = dot(t.e1, t.e2), e22 = dot(t.e2, t.e2), den = e11 * e22 - e12 * e12, u = 0, v = 0;
        if (den > 1e-18f) { u = (e22 * d1 - e12 * d2) / den; v = (e11 * d2 - e12 * d1) / den; }
        if (den <= 1e-18f || u < 0 || v < 0 || u + v > 1) { float bd = 1e30f; auto seg = [&](V o, V d) { float l = dot(d, d), k = l > 0 ? min(1.f, max(0.f, dot(p - o, d) / l)) : 0; V r = o + d * k; float g = dot(p - r, p - r); if (g < bd) { bd = g; c = r; } }; seg(t.a, t.e1); seg(t.a, t.e2); seg(t.a + t.e1, t.e2 - t.e1); }
        else c = t.a + t.e1 * u + t.e2 * v;
        float g = dot(p - c, p - c); if (g < best) { best = g; q = c; id = i; } }
    else { float l = box(w.nodes[b.left]), r = box(w.nodes[b.left + 1]); if (l < r) { st[n++] = b.left + 1; st[n++] = b.left; } else { st[n++] = b.left; st[n++] = b.left + 1; } } }
  return sqrtf(best);
}
static int crossings(const Bvh& w, V o, V d) {
  if (w.nodes.empty()) return 0; int c = 0, st[64], n = 0; st[n++] = 0; V inv{1 / d.x, 1 / d.y, 1 / d.z};
  while (n) { const Node& q = w.nodes[st[--n]]; float x0 = (q.lo.x - o.x) * inv.x, x1 = (q.hi.x - o.x) * inv.x, y0 = (q.lo.y - o.y) * inv.y, y1 = (q.hi.y - o.y) * inv.y, z0 = (q.lo.z - o.z) * inv.z, z1 = (q.hi.z - o.z) * inv.z;
    if (max({min(x0, x1), min(y0, y1), min(z0, z1), 0.f}) > min({max(x0, x1), max(y0, y1), max(z0, z1)})) continue;
    if (q.n) for (int i = q.left; i < q.left + q.n; i++) { const Tri& t = w.t[i]; V p = cross(d, t.e2); float det = dot(t.e1, p); if (fabsf(det) < 1e-14f) continue; float k = 1 / det; V s = o - t.a; float u = dot(s, p) * k; if (u < 0 || u > 1) continue; V r = cross(s, t.e1); float v = dot(d, r) * k; if (v < 0 || u + v > 1) continue; if (dot(t.e2, r) * k > 0) c++; }
    else { st[n++] = q.left; st[n++] = q.left + 1; } }
  return c;
}
static bool inside(const Bvh& w, V p) { static const V D[3] = {norm({.31f, .92f, .23f}), norm({-.83f, .21f, .52f}), norm({.12f, -.45f, -.88f})}; int k = 0; for (V d : D) k += crossings(w, p, d) & 1; return k >= 2; }
/** where the edges of a pass through the faces of b */
static void pierce(const Bvh& a, const Bvh& b, vector<V>& at) {
  for (const Tri& t : a.t) { V p[3] = {t.a, t.a + t.e1, t.a + t.e2}; for (int k = 0; k < 3; k++) { V o = p[k], e = p[(k + 1) % 3] - o; float l = len(e); if (l < 1e-6f) continue; bool back; V d = e * (1 / l); float f = b.hit(o, d, l, back); if (f < l) at.push_back(o + d * f); } }
}
struct Part { Bvh w; V lo, hi; float area, closed; vector<V> p, n; };
int main(int c, char** v) {
  FILE* f = fopen(v[1], "rb"); auto rd = [&](void* p, size_t n) { if (fread(p, 1, n, f) != n) exit(1); }; int N; rd(&N, 4); vector<Part> ps(N); Bvh all; mt19937 rnd(7); uniform_real_distribution<float> U(0, 1);
  for (Part& q : ps) { int n; rd(&n, 4); vector<V> t(n * 3); rd(t.data(), n * 36); q.lo = {1e9, 1e9, 1e9}; q.hi = {-1e9, -1e9, -1e9}; q.area = 0; vector<float> ar; map<array<int, 6>, int> E; vector<Tri> T;
    for (int i = 0; i < n; i++) { Tri r{t[3 * i], t[3 * i + 1] - t[3 * i], t[3 * i + 2] - t[3 * i]}; for (int k = 0; k < 3; k++) { Bvh::grow(q.lo, q.hi, t[3 * i + k], t[3 * i + k]); auto I = [](V a) { return array<int, 3>{(int)lrintf(a.x * 2e4f), (int)lrintf(a.y * 2e4f), (int)lrintf(a.z * 2e4f)}; }; auto a = I(t[3 * i + k]), b = I(t[3 * i + (k + 1) % 3]); if (a == b) continue; if (b < a) swap(a, b); E[{a[0], a[1], a[2], b[0], b[1], b[2]}]++; }
      T.push_back(r); q.area += len(cross(r.e1, r.e2)) / 2; ar.push_back(q.area); }
    int good = 0; for (auto& e : E) good += e.second == 2; q.closed = E.empty() ? 0 : float(good) / E.size(); int m = min(4000, max(150, int(q.area * 9000)));
    for (int i = 0; i < m; i++) { int k = lower_bound(ar.begin(), ar.end(), U(rnd) * q.area) - ar.begin(); k = min(k, n - 1); float a = U(rnd), b = U(rnd); if (a + b > 1) { a = 1 - a; b = 1 - b; } q.p.push_back(T[k].a + T[k].e1 * a + T[k].e2 * b); q.n.push_back(norm(cross(T[k].e1, T[k].e2))); }
    q.w.t = T; q.w.build(); all.t.insert(all.t.end(), T.begin(), T.end()); }
  all.build(); vector<V> cam; for (float y : {15.f, 45.f, 75.f}) for (float p : {10.f, 30.f, 55.f}) { float a = y * .0174533f, b = p * .0174533f; cam.push_back({sinf(a) * cosf(b), sinf(b), cosf(a) * cosf(b)}); }
  auto seen = [&](V p, V n) { V o = p + n * .0015f; for (V d : cam) { if (dot(d, n) < .05f) continue; bool b; if (all.hit(o, d, 30, b) >= 30) return true; } return false; };
  vector<array<int, 2>> todo; vector<int> id(N); for (int i = 0; i < N; i++) id[i] = i; sort(id.begin(), id.end(), [&](int a, int b) { return ps[a].lo.x < ps[b].lo.x; }); const float M = .004f;
  for (int i = 0; i < N; i++) for (int k = i + 1; k < N; k++) { const Part &a = ps[id[i]], &b = ps[id[k]]; if (b.lo.x > a.hi.x + M) break; if (a.lo.y > b.hi.y + M || b.lo.y > a.hi.y + M || a.lo.z > b.hi.z + M || b.lo.z > a.hi.z + M) continue; todo.push_back({min(id[i], id[k]), max(id[i], id[k])}); }
  vector<string> out(todo.size());
  spread(todo.size(), [&](size_t i) { const Part &a = ps[todo[i][0]], &b = ps[todo[i][1]]; vector<V> at; pierce(a.w, b.w, at); pierce(b.w, a.w, at); float da = 0, db = 0, gap = 1; int ia = 0, ib = 0, fl = 0; V fc{0, 0, 0}; float flat = 0;
    auto in = [&](const Part& x, const Part& y, float& d, int& n, bool first) { bool cl = y.closed > .95f; for (size_t k = 0; k < x.p.size(); k++) { V p = x.p[k]; if (p.x < y.lo.x - M || p.x > y.hi.x + M || p.y < y.lo.y - M || p.y > y.hi.y + M || p.z < y.lo.z - M || p.z > y.hi.z + M) continue; V q; int t = -1; float g = near(y.w, p, 1, q, t); if (t < 0) continue; gap = min(gap, g);
        if (cl && inside(y.w, p)) { n++; d = max(d, g); }
        if (g < .0012f) { V m = norm(cross(y.w.t[t].e1, y.w.t[t].e2)); if (dot(m, x.n[k]) > .985f && seen(p, x.n[k])) { flat += x.area / x.p.size(); if (first) { fc = fc + p; fl++; } } } } };
    in(a, b, da, ia, true); in(b, a, db, ib, false); if (at.empty() && !ia && !ib && flat <= 0 && gap > M) return;
    V m{0, 0, 0}, lo{1e9, 1e9, 1e9}, hi{-1e9, -1e9, -1e9}; int s = 0; for (V p : at) { m = m + p * (1.f / at.size()); Bvh::grow(lo, hi, p, p); V q; int t = -1; near(a.w, p, .01f, q, t); V n{0, 0, 0}; if (t >= 0) n = norm(cross(a.w.t[t].e1, a.w.t[t].e2)); t = -1; near(b.w, p, .01f, q, t); if (t >= 0) n = n + norm(cross(b.w.t[t].e1, b.w.t[t].e2)); s += seen(p + norm(n) * .002f, norm(n)); }
    if (at.empty()) { m = fl ? fc * (1.f / fl) : (a.lo + a.hi) * .5f; lo = hi = m; }
    char z[300]; snprintf(z, 300, "P %d %d %zu %.4f %.4f %.4f %.4f %.5f %.4f %.5f %.4f %.6f %.3f %.5f\n", todo[i][0], todo[i][1], at.size(), m.x, m.y, m.z, len(hi - lo), da, float(ia) / a.p.size(), db, float(ib) / b.p.size(), flat, at.empty() ? 0 : float(s) / at.size(), gap); out[i] = z; });
  FILE* o = fopen(v[2], "w"); for (int i = 0; i < N; i++) fprintf(o, "C %d %.3f %.5f\n", i, ps[i].closed, ps[i].area); for (auto& s : out) fputs(s.c_str(), o); fclose(o);
}
