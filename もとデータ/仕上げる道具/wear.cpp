// The geometry half of wear.py: cuts hard props into flat charts, packs them into one small picture and measures for every point of it
// red: how near an outer edge is (where hands and corners rub), green: how deep in a corner or seam it lies, blue: handled place or the part's own tint.
// Plain binary in, plain binary out.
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

static vector<V> up;                                                          // directions above a surface, evenly spread
static void frame(V n, V& t, V& u) { float s = n.z >= 0 ? 1.f : -1.f, a = -1 / (s + n.z), b = n.x * n.y * a; t = {1 + s * n.x * n.x * a, s * b, -s * n.x}; u = {b, s + n.y * n.y * a, -n.y}; }
struct PartI { int substance; float axis[3]; float tint; float size; float dens; };          // substance < 0: leave alone. size: longest side
struct Touch { float p[3], r, k; int part0, part1; };                          // handled places: centre, reach, strength, for parts part0..part1
struct Chart { int part; V n, u, v; float x0, y0, w, h, d; int px, py, pw, ph; bool dot; };
int main(int c, char** v) {
  FILE* f = fopen(v[1], "rb"); auto rd = [&](void* p, size_t n) { if (n && fread(p, 1, n, f) != n) { fprintf(stderr, "short\\n"); exit(1); } };
  int H[8]; rd(H, 32); const int SIZE = H[0], NT = H[1], NP = H[2], NA = H[3], NH = H[4], ROW = H[5], NV = H[6];
  vector<V> P(NV), N(NV); rd(P.data(), NV * 12); rd(N.data(), NV * 12); vector<int> T(NT * 3), PT(NT); rd(T.data(), NT * 12); rd(PT.data(), NT * 4); vector<V> grain(NT); rd(grain.data(), NT * 12); vector<PartI> part(NP); rd(part.data(), NP * sizeof(PartI));
  vector<Touch> touch(NH); rd(touch.data(), NH * sizeof(Touch)); Bvh all; all.t.resize(NA); for (auto& t : all.t) { V p[3]; rd(p, 36); t = {p[0], p[1] - p[0], p[2] - p[0]}; } all.build(); fclose(f);
  for (auto& n : N) n = norm(n);
  // every part by itself: rays that go in at a grazing angle and come out again soon have found an edge
  vector<Bvh> own(NP); vector<V> FN(NT); vector<float> FA(NT); for (int i = 0; i < NT; i++) { V a = P[T[3 * i]], b = P[T[3 * i + 1]], d = P[T[3 * i + 2]], n = cross(b - a, d - a); FA[i] = len(n) / 2; FN[i] = norm(n); own[PT[i]].t.push_back({a, b - a, d - a}); }
  spread(NP, [&](size_t i) { own[i].build(); }); vector<float> thick(NP, .05f), flat(NP, 1.f);
  vector<vector<int>> of(NP); for (int i = 0; i < NT; i++) of[PT[i]].push_back(i);
  spread(NP, [&](size_t p) { if (part[p].substance < 0) return; auto& L = of[p]; vector<pair<float, float>> d; float sum = 0; int step = max<int>(1, L.size() / 400); for (size_t k = 0; k < L.size(); k += step) { int i = L[k]; V m = (P[T[3 * i]] + P[T[3 * i + 1]] + P[T[3 * i + 2]]) * (1 / 3.f); bool b; float h = own[p].hit(m - FN[i] * .0008f, FN[i] * -1.f, 2, b); if (h < 2) { d.push_back({h, FA[i]}); sum += FA[i]; } }
    sort(d.begin(), d.end()); { map<array<int, 3>, float> k; float all_ = 0; for (int i : L) { V n = FN[i]; k[{(int)lrintf(n.x * 6), (int)lrintf(n.y * 6), (int)lrintf(n.z * 6)}] += FA[i]; all_ += FA[i]; } vector<float> z; for (auto& [a, b] : k) z.push_back(b); sort(z.rbegin(), z.rend()); float t = 0; for (size_t i = 0; i < min<size_t>(6, z.size()); i++) t += z[i]; flat[p] = all_ > 0 ? t / all_ : 1; }
    float s = 0; for (auto& q : d) { s += q.second; if (s > sum / 2) { thick[p] = q.first; break; } } });
  // ---- charts: neighbouring faces that look the same way, laid flat along the part's grain
  vector<int> CH(NT, -1); vector<Chart> ch; vector<V> cam; for (float y : {5.f, 30.f, 60.f, 85.f}) for (float p : {6.f, 30.f, 58.f}) { float a = y * .0174533f, b = p * .0174533f; cam.push_back({sinf(a) * cosf(b), sinf(b), cosf(a) * cosf(b)}); }
  for (int i = 0; i < 24; i++) { float q = (i + .5f) / 24, a = i * 2.39996323f, z = sqrtf(1 - q), r = sqrtf(q); up.push_back({r * cosf(a), r * sinf(a), z}); }
  for (int p = 0; p < NP; p++) { if (part[p].substance < 0) continue; auto& L = of[p]; V ax{part[p].axis[0], part[p].axis[1], part[p].axis[2]};
    int hid = -1, rim = -1; if (part[p].size < .05f || thick[p] < .0125f) { V lo{1e9, 1e9, 1e9}; Chart q{}; q.part = p; q.dot = true; q.n = {0, 1, 0}; q.u = {1, 0, 0}; q.v = {0, 0, 1}; ch.push_back(q); for (int i : L) CH[i] = ch.size() - 1; continue; }
    map<array<int, 3>, int> id; auto key = [&](int x) { V a = P[x]; return id.emplace(array<int, 3>{(int)lrintf(a.x * 2e4f), (int)lrintf(a.y * 2e4f), (int)lrintf(a.z * 2e4f)}, id.size()).first->second; };
    unordered_map<uint64_t, vector<int>> E; vector<array<uint64_t, 3>> ek(L.size()); for (size_t k = 0; k < L.size(); k++) { int w[3]; for (int j = 0; j < 3; j++) w[j] = key(T[3 * L[k] + j]); for (int j = 0; j < 3; j++) { uint64_t a = min(w[j], w[(j + 1) % 3]), b = max(w[j], w[(j + 1) % 3]); ek[k][j] = a << 32 | b; E[ek[k][j]].push_back(k); } }
    vector<int> ord(L.size()); for (size_t k = 0; k < ord.size(); k++) ord[k] = k; sort(ord.begin(), ord.end(), [&](int a, int b) { return FA[L[a]] > FA[L[b]]; });
    for (int s : ord) { if (CH[L[s]] >= 0) continue; for (float reach = 1.3f; ; reach *= .5f) { int me = ch.size(); V sum = FN[L[s]] * max(FA[L[s]], 1e-9f); vector<int> st{s}, mem; CH[L[s]] = me;
      for (size_t k = 0; k < st.size(); k++) { int a = st[k]; mem.push_back(a); V m = norm(sum); for (auto e : ek[a]) for (int b : E[e]) if (CH[L[b]] < 0 && (dot(FN[L[b]], m) > .62f || FA[L[b]] < 1e-9f) && dot(FN[L[b]], FN[L[s]]) > .5f && len(P[T[3 * L[b]]] - P[T[3 * L[s]]]) < reach) { CH[L[b]] = me; sum = sum + FN[L[b]] * FA[L[b]]; st.push_back(b); } }
      Chart q{}; q.part = p; q.n = norm(sum); V gr = len(grain[L[s]]) > .5f ? grain[L[s]] : ax, u = gr - q.n * dot(gr, q.n); if (len(u) < .3f) { V y{0, 1, 0}; u = y - q.n * dot(y, q.n); if (len(u) < .3f) { y = {1, 0, 0}; u = y - q.n * dot(y, q.n); } } q.u = norm(u); q.v = cross(q.n, q.u);
      float a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (int k : mem) for (int j = 0; j < 3; j++) { V x = P[T[3 * L[k] + j]]; float a = dot(x, q.u), b = dot(x, q.v); a0 = min(a0, a); a1 = max(a1, a); b0 = min(b0, b); b1 = max(b1, b); } q.x0 = a0; q.y0 = b0; q.w = a1 - a0; q.h = b1 - b0;
      float fa = 0; for (int k : mem) fa += FA[L[k]]; if (reach > .2f && max(q.w, q.h) > .35f && fa < .45f * q.w * q.h) { for (int k : mem) CH[L[k]] = -1; continue; }     // a bow or a ring: cut it into shorter pieces
      // does anybody ever see it?
      int step = max<int>(1, mem.size() / 40), seen = 0, open = 0; for (size_t k = 0; k < mem.size() && !seen; k += step) { int i = L[mem[k]]; for (int j = 0; j < 4; j++) { V m = j == 3 ? (P[T[3 * i]] + P[T[3 * i + 1]] + P[T[3 * i + 2]]) * (1 / 3.f) : P[T[3 * i + j]] * .8f + (P[T[3 * i]] + P[T[3 * i + 1]] + P[T[3 * i + 2]]) * (.2f / 3); V o = m + FN[i] * .002f; bool b; for (V d : cam) if (dot(d, FN[i]) > .03f && all.hit(o, d, 30, b) >= 30) { seen = 1; break; } if (seen) break; V t, w; frame(FN[i], t, w); for (int r = 0; r < 24; r += 3) if (all.hit(o, t * up[r].x + w * up[r].y + FN[i] * up[r].z, .5f, b) >= .5f) open = 1; } }
      if (!seen) { if (hid < 0) { Chart z = q; z.dot = true; hid = ch.size(); ch.push_back(z); } for (int k : mem) CH[L[k]] = hid; break; }
      if (min(q.w, q.h) < .013f * (part[p].size < .6f ? .6f : 1.f)) { if (rim < 0) { Chart z = q; z.dot = true; rim = ch.size(); ch.push_back(z); } for (int k : mem) CH[L[k]] = rim; break; }     // narrow sides share one dot
      q.d = part[p].dens * (thick[p] < .02f ? .85f : part[p].size < .5f ? 1.5f : part[p].size < .9f ? 1.2f : 1.f) * (max(q.w, q.h) > .35f && fa < .3f * q.w * q.h ? .4f : 1.f); ch.push_back(q); break; } } }
  // ---- packing: one band of rows per substance, so that a point's height in the picture tells what it is made of
  int M = ch.size(); vector<int> o(M); for (int i = 0; i < M; i++) o[i] = i; const int PAD = 2; float D = 60; vector<int> rowOf; int ns = 0; for (auto& p : part) ns = max(ns, p.substance + 1); vector<array<int, 2>> band(ns);
  auto pack = [&](float d) { for (auto& q : ch) { if (q.dot) { q.pw = q.ph = 4; continue; } q.pw = max(2, (int)ceilf(q.w * d * q.d) + 1) + 2 * PAD; q.ph = max(2, (int)ceilf(q.h * d * q.d) + 1) + 2 * PAD; if (q.pw > SIZE) return false; }
    sort(o.begin(), o.end(), [&](int a, int b) { int x = part[ch[a].part].substance, y = part[ch[b].part].substance; return x != y ? x < y : ch[a].ph != ch[b].ph ? ch[a].ph > ch[b].ph : ch[a].pw > ch[b].pw; });
    int y = 0, at = 0; for (int s = 0; s < ns; s++) { int y0 = y; vector<int> sky(SIZE, y); // skyline
        while (at < M && part[ch[o[at]].part].substance == s) { Chart& q = ch[o[at++]]; int best = 1 << 30, bx = 0; for (int x = 0; x + q.pw <= SIZE; x++) { int m = 0; for (int k = x; k < x + q.pw; k++) { if (sky[k] > m) m = sky[k]; if (m >= best) { x = k; break; } } if (m < best) { best = m; bx = x; } } q.px = bx; q.py = best; if (best + q.ph > SIZE) return false; for (int k = bx; k < bx + q.pw; k++) sky[k] = best + q.ph; }
        y = *max_element(sky.begin(), sky.end()); y = (y + ROW - 1) / ROW * ROW; band[s] = {y0, y}; if (y > SIZE) return false; } return true; };
  float lo = 5, hi = 400; for (int k = 0; k < 11; k++) { D = (lo + hi) / 2; if (pack(D)) lo = D; else hi = D; } D = lo; if (!pack(D)) { fprintf(stderr, "does not fit\\n"); return 1; }
  // ---- which face lies under each point of the picture (and round its rim)
  vector<int> who(SIZE * SIZE, -1); vector<float> dist(SIZE * SIZE, 1e9f); vector<array<float, 2>> bar(SIZE * SIZE); vector<float> UV(NT * 6, 0.f);
  for (int i = 0; i < NT; i++) { if (CH[i] < 0) continue; Chart& q = ch[CH[i]]; float x[3], y[3]; for (int j = 0; j < 3; j++) { V p = P[T[3 * i + j]]; if (q.dot) { x[j] = q.px + 2; y[j] = q.py + 2; } else { x[j] = q.px + PAD + .5f + (dot(p, q.u) - q.x0) * D * q.d; y[j] = q.py + PAD + .5f + (dot(p, q.v) - q.y0) * D * q.d; } UV[6 * i + 2 * j] = x[j] / SIZE; UV[6 * i + 2 * j + 1] = y[j] / SIZE; }
    if (q.dot) continue; int X0 = max(q.px, (int)floorf(min({x[0], x[1], x[2]}) - 2.5f)), X1 = min(q.px + q.pw - 1, (int)ceilf(max({x[0], x[1], x[2]}) + 2.5f)), Y0 = max(q.py, (int)floorf(min({y[0], y[1], y[2]}) - 2.5f)), Y1 = min(q.py + q.ph - 1, (int)ceilf(max({y[0], y[1], y[2]}) + 2.5f));
    float ar = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]); for (int Y = Y0; Y <= Y1; Y++) for (int X = X0; X <= X1; X++) { float a = X + .5f, b = Y + .5f, u = 0, w = 0, d = 1e9; bool in = false;
        if (fabsf(ar) > 1e-9f) { u = ((a - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (b - y[0])) / ar; w = ((x[1] - x[0]) * (b - y[0]) - (a - x[0]) * (y[1] - y[0])) / ar; in = u >= 0 && w >= 0 && u + w <= 1; }
        if (in) d = 0; else { float cu = 0, cw = 0; auto seg = [&](int s, int t) { float dx = x[t] - x[s], dy = y[t] - y[s], l = dx * dx + dy * dy, k = l > 0 ? min(1.f, max(0.f, ((a - x[s]) * dx + (b - y[s]) * dy) / l)) : 0, ex = x[s] + dx * k - a, ey = y[s] + dy * k - b, g = sqrtf(ex * ex + ey * ey); if (g < d) { d = g; float z[3] = {0, 0, 0}; z[s] += 1 - k; z[t] += k; cu = z[1]; cw = z[2]; } }; seg(0, 1); seg(1, 2); seg(2, 0); u = cu; w = cw; }
        int at = Y * SIZE + X; if (d < dist[at]) { dist[at] = d; who[at] = i; bar[at] = {u, w}; } } }
  // ---- measuring
  vector<unsigned char> img(SIZE * SIZE * 4, 0); const float EL = 24 * .0174533f;
  auto measure = [&](V p, V n, V sn, int pt, float* out) { float R = min(.05f, max(flat[pt] > .62f ? .018f : .008f, thick[pt] * (flat[pt] > .62f ? 1.2f : .38f)));      // on a rod or a ball only the ends are edges, not the round itself
     V t, u; frame(n, t, u); V o = p - n * .0011f; float best = 0, sum = 0; int hits = 0; const int A = 20;
    for (int k = 0; k < A; k++) { float a = (k + .5f) / A * 6.2831853f; V d = (t * cosf(a) + u * sinf(a)) * cosf(EL) - n * sinf(EL); bool b = false; float h = own[pt].hit(o, d, R / cosf(EL), b) * cosf(EL); if (h < R) { bool in = false; float g = all.hit(o + d * (h / cosf(EL) + .0015f), d, .5f, in); if (g < .5f && (in || g < .006f)) continue;      // that edge is buried in, or pressed against, something else
        float w = 1 - h / R; best = max(best, w); sum += w; hits++; } }
    float round_ = min(1.f, max(0.f, (float(hits) / A - .7f) / .2f)); float edge = (.6f * best + .4f * min(1.f, sum / A * 3.2f)) * (1 - .62f * round_);
    float shut = 0, tight = 0; frame(sn, t, u); V q = p + n * .0015f; for (V r : up) { V d = t * r.x + u * r.y + sn * r.z; if (dot(d, n) < .02f) d = norm(d + n * .1f); bool b; float h = all.hit(q, d, .11f, b); shut += max(0.f, 1 - h / .11f); tight += max(0.f, 1 - h / .03f); }
    shut /= up.size(); tight /= up.size(); out[0] = edge * (1 - min(1.f, tight * 1.6f)); out[1] = min(1.f, shut * 1.15f + tight * .35f);
    float b = part[pt].tint; if (b < 0) { b = 0; for (auto& h : touch) if (pt >= h.part0 && pt < h.part1) { V z = p - V{h.p[0], h.p[1], h.p[2]}; float k = max(0.f, 1 - len(z) / h.r); b = max(b, h.k * k * k * (3 - 2 * k)); } } out[2] = b; };
  auto put = [&](int at, float* m) { for (int k = 0; k < 3; k++) img[at * 4 + k] = (unsigned char)lrintf(255 * min(1.f, max(0.f, m[k]))); img[at * 4 + 3] = 255; };
  spread(SIZE * SIZE, [&](size_t at) { int i = who[at]; if (i < 0) return; float u = bar[at][0], w = bar[at][1]; V a = P[T[3 * i]], b = P[T[3 * i + 1]], d = P[T[3 * i + 2]]; V p = a * (1 - u - w) + b * u + d * w, g = (a + b + d) * (1 / 3.f); p = p + (g - p) * .004f; V sn = norm(N[T[3 * i]] * (1 - u - w) + N[T[3 * i + 1]] * u + N[T[3 * i + 2]] * w); if (dot(sn, FN[i]) < .2f) sn = FN[i]; float m[3]; measure(p, FN[i], sn, PT[i], m); put(at, m); });
  for (size_t k = 0; k < ch.size(); k++) if (ch[k].dot) { vector<int> L; for (int i : of[ch[k].part]) if (CH[i] == (int)k) L.push_back(i); if (L.empty()) continue; float s[3] = {0, 0, 0}; int n = 0, step = max<int>(1, L.size() / 12); for (size_t j = 0; j < L.size(); j += step) { int i = L[j]; float m[3]; V g = (P[T[3 * i]] + P[T[3 * i + 1]] + P[T[3 * i + 2]]) * (1 / 3.f); measure(g, FN[i], FN[i], PT[i], m); for (int z = 0; z < 3; z++) s[z] += m[z]; n++; } for (float& z : s) z /= max(1, n); for (int Y = ch[k].py; Y < ch[k].py + 4; Y++) for (int X = ch[k].px; X < ch[k].px + 4; X++) put(Y * SIZE + X, s); }
  FILE* g = fopen(v[2], "wb"); int out[2] = {M, ns}; fwrite(out, 4, 2, g); fwrite(&D, 4, 1, g); fwrite(CH.data(), 4, NT, g); fwrite(UV.data(), 4, NT * 6, g); fwrite(band.data(), 8, ns, g); fwrite(img.data(), 1, img.size(), g); fclose(g);
  if (getenv("WEAR_STAT")) { map<int, array<double, 3>> z; for (auto& q : ch) { auto& a = z[q.part]; a[0]++; a[1] += q.pw * q.ph; a[2] += q.dot; } for (auto& [p, a] : z) printf("STAT %d %d %.0f %.0f %.0f %.4f\n", p, part[p].substance, a[0], a[1], a[2], thick[p]); }
  size_t used = 0; for (int i : who) used += i >= 0; printf("charts %d, %.0f points per unit, %.0f %% of the picture used\n", M, D, 100. * used / who.size());
}
