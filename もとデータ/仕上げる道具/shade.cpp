// Soft darkness where things meet: how much of the sky each point of the room sees (ambient occlusion), measured with rays, and the
// surfaces cut finer where that changes quickly. Called by shade.py; reads and writes plain binary.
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
static vector<Bvh> world;                                                // groups of things; every surface says which of them it sees
static vector<V> rays; static float R1 = .30f, R2 = 2.2f, W1 = .48f;
struct Seen { float open, near_; bool in = false; };                     // in: the point sits inside another thing, nobody ever sees it
static Seen look(V p, V n, const vector<int>& sees) {
  float s = n.z >= 0 ? 1.f : -1.f, a = -1 / (s + n.z), b = n.x * n.y * a; V t{1 + s * n.x * n.x * a, s * b, -s * n.x}, u{b, s + n.y * n.y * a, -n.y};
  V o = p + n * .0022f; float shut = 0, inv = 0; size_t backs = 0;
  for (const V& r : rays) { V d = t * r.x + u * r.y + n * r.z; float far = R2; bool back = false; for (int w : sees) far = world[w].hit(o, d, far, back); backs += far < R2 && back;
    if (far < R2) shut += W1 * max(0.f, 1 - far / R1) + (1 - W1) * (1 - far / R2); inv += 1 / max(far, .004f); }
  return {1 - shut / rays.size(), rays.size() / inv, backs > rays.size() * .7f};
}
template <class F> static void spread(size_t n, F f) { atomic<size_t> i{0}; vector<thread> w; for (unsigned k = 0; k < max(1u, thread::hardware_concurrency()); k++) w.emplace_back([&] { for (;;) { size_t a = i.fetch_add(64); if (a >= n) break; for (size_t j = a; j < min(n, a + 64); j++) f(j); } }); for (auto& t : w) t.join(); }
template <class T> static vector<T> rd(FILE* f, size_t n) { vector<T> v(n); if (n && fread(v.data(), sizeof(T), n, f) != n) { fprintf(stderr, "short file\n"); exit(1); } return v; }
int main(int c, char** v) {
  FILE* f = fopen(v[1], "rb"); int N = atoi(v[3]); float err = atof(v[4]), fine = atof(v[5]), coarse = atof(v[6]);
  for (int i = 0; i < N; i++) { float q = (i + .5f) / N, a = i * 2.39996323f, z = powf(1 - q, .75f), r = sqrtf(1 - z * z); rays.push_back({r * cosf(a), r * sinf(a), z}); }     // a little more along the surface than daylight itself has: feet and edges stand firmer
  int groups = rd<int32_t>(f, 1)[0]; world.resize(groups); for (auto& w : world) { int n = rd<int32_t>(f, 1)[0]; auto p = rd<V>(f, n * 3); w.t.resize(n); for (int i = 0; i < n; i++) w.t[i] = {p[3 * i], p[3 * i + 1] - p[3 * i], p[3 * i + 2] - p[3 * i]}; w.build(); }
  int prims = rd<int32_t>(f, 1)[0]; FILE* o = fopen(v[2], "wb"); size_t all0 = 0, all1 = 0;
  for (int q = 0; q < prims; q++) {
    auto h = rd<int32_t>(f, 4); int nv = h[0], nt = h[1]; bool cutIt = h[3]; auto sees = rd<int32_t>(f, h[2]); auto P = rd<V>(f, nv), M = rd<V>(f, nv); auto T = rd<int32_t>(f, nt * 3); for (auto& m : M) m = norm(m);
    vector<Seen> S(nv);
    // a corner that lies exactly on another surface can't tell which side it is on: look from a hair inside its own face
    const float HAIR = .012f; vector<V> in_(nv, V{0, 0, 0}); vector<float> cnt(nv, 0.f); for (int i = 0; i < nt * 3; i += 3) { V m = (P[T[i]] + P[T[i + 1]] + P[T[i + 2]]) * (1 / 3.f); for (int k = 0; k < 3; k++) { V d = m - P[T[i + k]]; float l = len(d); if (l > 1e-6f) in_[T[i + k]] = in_[T[i + k]] + d * (min(1.f, .3f * l / HAIR) / l); cnt[T[i + k]]++; } }
    spread(nv, [&](size_t i) { V d = in_[i] * (1 / max(1.f, cnt[i])); d = d - M[i] * dot(d, M[i]); S[i] = look(len(d) > .35f ? P[i] + d * HAIR : P[i], M[i], sees); }); vector<int32_t> from; all0 += nv;
    for (int round = 0; cutIt && round < 9; round++) {
      // edges by their two corners; points that share a place share the decision, so that no cracks open
      struct E { int a, b; Seen s; bool cut; int mid; V in; int n; }; unordered_map<uint64_t, int> find; vector<E> edges; vector<int> te(T.size());
      for (size_t i = 0; i < T.size(); i += 3) for (int k = 0; k < 3; k++) { int a = T[i + k], b = T[i + (k + 1) % 3]; uint64_t key = (uint64_t)min(a, b) << 32 | (uint32_t)max(a, b); auto it = find.find(key); if (it == find.end()) { it = find.emplace(key, edges.size()).first; edges.push_back({a, b, {}, false, -1, {0, 0, 0}, 0}); } te[i + k] = it->second; E& e = edges[it->second]; V m = (P[a] + P[b]) * .5f, d = P[T[i + (k + 2) % 3]] - m, u = norm(P[b] - P[a]); d = d - u * dot(d, u); float l = len(d); if (l > 1e-6f) e.in = e.in + d * (min(1.f, .3f * l / HAIR) / l); e.n++; }
      spread(edges.size(), [&](size_t i) { E& e = edges[i]; float l = len(P[e.a] - P[e.b]); if (l < 1.5f * fine) return; V n = norm(M[e.a] + M[e.b]); e.s = look((P[e.a] + P[e.b]) * .5f + e.in * (e.n == 1 ? HAIR : 0), n, sees); float mean = (S[e.a].open + S[e.b].open) / 2, d = fabsf(e.s.open - mean), close_ = min({e.s.near_, S[e.a].near_, S[e.b].near_});
        int in = S[e.a].in + S[e.b].in; if (in == 2) { e.cut = !e.s.in || l > coarse; return; } if (in == 1) { e.cut = l > 2.2f * fine; return; }
        if (l > 4 * fine) { V o_ = P[e.a] + n * .004f, dir = (P[e.b] - P[e.a]) * (1 / l); bool back; float far = l; for (int w : sees) far = world[w].hit(o_, dir, far, back); if (far < l * .999f) { e.cut = true; return; } }      // something stands on this edge
        e.cut = l > coarse || d > err || (l > 3.2f * fine && l > 2.2f * close_ && min({e.s.open, S[e.a].open, S[e.b].open}) < .9f && max({e.s.open, S[e.a].open, S[e.b].open}) > .06f); });
      map<array<int, 6>, bool> place; auto spot = [&](E& e) { array<int, 3> a{(int)lrintf(P[e.a].x * 1e4f), (int)lrintf(P[e.a].y * 1e4f), (int)lrintf(P[e.a].z * 1e4f)}, b{(int)lrintf(P[e.b].x * 1e4f), (int)lrintf(P[e.b].y * 1e4f), (int)lrintf(P[e.b].z * 1e4f)}; if (b < a) swap(a, b); return array<int, 6>{a[0], a[1], a[2], b[0], b[1], b[2]}; };
      int cuts = 0; for (auto& e : edges) if (e.cut) place[spot(e)] = true;
      for (auto& e : edges) if (!e.cut && place.count(spot(e))) { e.cut = true; if (!e.s.near_) e.s = look((P[e.a] + P[e.b]) * .5f + e.in * (e.n == 1 ? HAIR : 0), norm(M[e.a] + M[e.b]), sees); }
      for (auto& e : edges) if (e.cut) { cuts++; e.mid = P.size(); P.push_back((P[e.a] + P[e.b]) * .5f); M.push_back(norm(M[e.a] + M[e.b])); S.push_back(e.s); from.push_back(e.a); from.push_back(e.b); }
      if (!cuts) break; vector<int32_t> U; U.reserve(T.size() * 2); auto put = [&](int a, int b, int c_) { U.push_back(a); U.push_back(b); U.push_back(c_); };
      for (size_t i = 0; i < T.size(); i += 3) { int p[3] = {T[i], T[i + 1], T[i + 2]}, m[3] = {edges[te[i]].mid, edges[te[i + 1]].mid, edges[te[i + 2]].mid}; int n = (m[0] >= 0) + (m[1] >= 0) + (m[2] >= 0);
        if (n == 0) put(p[0], p[1], p[2]); else if (n == 3) { put(p[0], m[0], m[2]); put(m[0], p[1], m[1]); put(m[2], m[1], p[2]); put(m[0], m[1], m[2]); }
        else if (n == 1) { int k = m[0] >= 0 ? 0 : m[1] >= 0 ? 1 : 2; put(p[k], m[k], p[(k + 2) % 3]); put(m[k], p[(k + 1) % 3], p[(k + 2) % 3]); }
        else { int k = m[0] < 0 ? 0 : m[1] < 0 ? 1 : 2, a = p[k], b = p[(k + 1) % 3], d = p[(k + 2) % 3], mb = m[(k + 1) % 3], md = m[(k + 2) % 3]; put(mb, d, md);          // a-b whole; b-d and d-a cut
          if (len(P[a] - P[mb]) < len(P[b] - P[md])) { put(a, b, mb); put(a, mb, md); } else { put(a, b, md); put(b, mb, md); } } }
      T.swap(U);
    }
    // a hidden point takes the tone of the seen points beside it, so that no dark notches show along the line where two things meet
    vector<char> known(P.size()); for (size_t i = 0; i < P.size(); i++) known[i] = !S[i].in;
    for (int round = 0; round < 6; round++) { vector<float> sum(P.size()), w(P.size()); for (size_t i = 0; i < T.size(); i++) { int a = T[i], b = T[i % 3 == 2 ? i - 2 : i + 1]; float k = 1 / (1e-6f + dot(P[a] - P[b], P[a] - P[b])); if (known[a] && !known[b]) { sum[b] += k * S[a].open; w[b] += k; } if (known[b] && !known[a]) { sum[a] += k * S[b].open; w[a] += k; } }
      bool any = false; for (size_t i = 0; i < P.size(); i++) if (!known[i] && w[i] > 0) { S[i].open = .9f * sum[i] / w[i]; known[i] = 1; any = true; } if (!any) break; }
    all1 += P.size(); int32_t out[2] = {(int32_t)P.size(), (int32_t)T.size() / 3}; fwrite(out, 4, 2, o); fwrite(from.data(), 4, from.size(), o); fwrite(T.data(), 4, T.size(), o); for (auto& s : S) fwrite(&s.open, 4, 1, o);
  }
  fclose(o); printf("points %zu -> %zu\n", all0, all1);
}
