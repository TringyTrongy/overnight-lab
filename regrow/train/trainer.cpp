// Regrow trainer: 3D neural cellular automaton with hand-written backprop through time.
// Every cell holds C numbers. Each step a random half of the living cells look at their
// six face neighbours, run the same small MLP, and add its output to their own state.
//
// usage: trainer target.bin out.bin iters [init.bin] [seconds]
#include <cstdio>
#include <cstdlib>
#include <cstdint>
#include <cstring>
#include <cmath>
#include <vector>
#include <thread>
#include <atomic>
#include <algorithm>
#include <chrono>
#include <string>
using namespace std;
constexpr int C = 16, P = 5 * C, H = 96;
constexpr float ALIVE = 0.1f;
typedef float v16 __attribute__((vector_size(64), aligned(4)));
static inline v16 ld(const float* p) { v16 v; memcpy(&v, p, 64); return v; }
static inline void st(float* p, v16 v) { memcpy(p, &v, 64); }
#include <immintrin.h>
#ifndef __AVX512F__  // the few 512-bit operations used below, as pairs of 256-bit ones
struct V { __m256 a, b; };
using W512 = V;
static inline V w512_loadu_ps(const float* p) { return {_mm256_loadu_ps(p), _mm256_loadu_ps(p + 8)}; }
static inline void w512_storeu_ps(float* p, V v) { _mm256_storeu_ps(p, v.a); _mm256_storeu_ps(p + 8, v.b); }
static inline V w512_set1_ps(float x) { __m256 q = _mm256_set1_ps(x); return {q, q}; }
static inline V w512_setzero_ps() { return w512_set1_ps(0); }
static inline V w512_add_ps(V x, V y) { return {_mm256_add_ps(x.a, y.a), _mm256_add_ps(x.b, y.b)}; }
static inline V w512_mul_ps(V x, V y) { return {_mm256_mul_ps(x.a, y.a), _mm256_mul_ps(x.b, y.b)}; }
static inline V w512_max_ps(V x, V y) { return {_mm256_max_ps(x.a, y.a), _mm256_max_ps(x.b, y.b)}; }
static inline V w512_fmadd_ps(V x, V y, V z) { return {_mm256_fmadd_ps(x.a, y.a, z.a), _mm256_fmadd_ps(x.b, y.b, z.b)}; }
static inline float hsum256(__m256 v) { __m128 q = _mm_add_ps(_mm256_castps256_ps128(v), _mm256_extractf128_ps(v, 1)); q = _mm_add_ps(q, _mm_movehl_ps(q, q)); return _mm_cvtss_f32(_mm_add_ss(q, _mm_movehdup_ps(q))); }
#else
using W512 = __m512;
#define w512_loadu_ps _mm512_loadu_ps
#define w512_storeu_ps _mm512_storeu_ps
#define w512_set1_ps _mm512_set1_ps
#define w512_setzero_ps _mm512_setzero_ps
#define w512_add_ps _mm512_add_ps
#define w512_mul_ps _mm512_mul_ps
#define w512_max_ps _mm512_max_ps
#define w512_fmadd_ps _mm512_fmadd_ps
#endif
static inline float hsum(v16 v) {
#ifdef __AVX512F__
  return _mm512_reduce_add_ps((__m512)v);
#else
  float f[16]; memcpy(f, &v, 64); return hsum256(_mm256_add_ps(_mm256_loadu_ps(f), _mm256_loadu_ps(f + 8)));
#endif
}
static inline v16 bc(float x) { return x - (v16){}; }

struct Net {
  float w1[P][H], b1[H], w2[H][C];
  static constexpr int N = P * H + H + H * C;
  float* f() { return &w1[0][0]; }
};
struct Rng {
  uint64_t s;
  uint32_t u() { s ^= s << 13; s ^= s >> 7; s ^= s << 17; return uint32_t(s >> 32); }
  float f() { return (u() >> 8) * (1.f / 16777216.f); }
  float n() { return sqrtf(-2 * logf(f() + 1e-9f)) * cosf(6.2831853f * f()); }
};

int X, Y, Z, NC, OFF[6];
vector<float> target;
vector<uint8_t> inner;  // one-cell border stays empty so neighbour lookups never wrap
int seedCell;

// Only an undo log is kept per step (old values of cells that changed). The backward pass rewinds the
// state with it and recomputes activations, which is far cheaper than hauling them through memory.
struct Step { vector<int> idx, kidx; vector<float> old, kold; vector<uint8_t> mask; };
struct Worker { vector<Step> steps; vector<float> g; vector<uint8_t> a, pre, dirty; Net grad; };
constexpr int HB = H / 16;

static inline void sense(const float* c, float* in) {
  v16 q = ld(c), xm = ld(c + OFF[0] * C), xp = ld(c + OFF[1] * C), ym = ld(c + OFF[2] * C),
      yp = ld(c + OFF[3] * C), zm = ld(c + OFF[4] * C), zp = ld(c + OFF[5] * C);
  st(in, q); st(in + C, (xp - xm) * 0.5f); st(in + 2 * C, (yp - ym) * 0.5f); st(in + 3 * C, (zp - zm) * 0.5f);
  st(in + 4 * C, (xm + xp + ym + yp + zm + zp) * (1.f / 6) - q);
}
static inline void hidden(const Net& n, const float* in, float* h) {
  W512 a0 = w512_loadu_ps(n.b1), a1 = w512_loadu_ps(n.b1 + 16), a2 = w512_loadu_ps(n.b1 + 32), a3 = w512_loadu_ps(n.b1 + 48), a4 = w512_loadu_ps(n.b1 + 64), a5 = w512_loadu_ps(n.b1 + 80), z = w512_setzero_ps();
  for (int i = 0; i < P; i++) { W512 x = w512_set1_ps(in[i]); const float* w = n.w1[i];
    a0 = w512_fmadd_ps(x, w512_loadu_ps(w), a0); a1 = w512_fmadd_ps(x, w512_loadu_ps(w + 16), a1); a2 = w512_fmadd_ps(x, w512_loadu_ps(w + 32), a2);
    a3 = w512_fmadd_ps(x, w512_loadu_ps(w + 48), a3); a4 = w512_fmadd_ps(x, w512_loadu_ps(w + 64), a4); a5 = w512_fmadd_ps(x, w512_loadu_ps(w + 80), a5); }
  w512_storeu_ps(h, w512_max_ps(a0, z)); w512_storeu_ps(h + 16, w512_max_ps(a1, z)); w512_storeu_ps(h + 32, w512_max_ps(a2, z));
  w512_storeu_ps(h + 48, w512_max_ps(a3, z)); w512_storeu_ps(h + 64, w512_max_ps(a4, z)); w512_storeu_ps(h + 80, w512_max_ps(a5, z));
}

// a[] caches "is this cell alive"; working on bytes keeps the empty space nearly free
static void dilate(const uint8_t* __restrict a, uint8_t* __restrict m) {
  int sx = 1, sy = X, sz = X * Y; const uint8_t* __restrict in = inner.data();
  for (int i = sz; i < NC - sz; i++)
    m[i] = in[i] & (a[i] | a[i - sx] | a[i + sx] | a[i - sy] | a[i + sy] | a[i - sz] | a[i + sz]);
}
template <class F> static inline void each(const uint8_t* m, F f) {  // visit set bytes, skipping empty words
  for (int i = 0; i < NC; i += 8) { uint64_t w; memcpy(&w, m + i, 8); while (w) { int b = __builtin_ctzll(w) >> 3; f(i + b); w &= ~(0xffull << (b * 8)); } }
}

static void forward(const Net& n, float* s, Step& st_, Worker& w, Rng& r) {
  dilate(w.a.data(), w.pre.data());
  auto& idx = st_.idx; idx.clear();
  uint32_t bits = 0; int nb = 0;
  each(w.pre.data(), [&](int i) {
    if (!nb) { bits = r.u(); nb = 32; }
    if (bits & 1) idx.push_back(i);
    bits >>= 1; nb--;
  });
  size_t m = idx.size(); st_.old.resize(m * C);
  static thread_local vector<float> next; next.resize(m * C);
  for (size_t k = 0; k < m; k++) {
    float in[P], h[H]; const float* c = s + idx[k] * C; sense(c, in); hidden(n, in, h);
    v16 a[4] = {};
    for (int i = 0; i < H; i += 4) for (int j = 0; j < 4; j++) a[j] += bc(h[i + j]) * ld(n.w2[i + j]);
    st(&st_.old[k * C], ld(c)); st(&next[k * C], ld(c) + a[0] + a[1] + a[2] + a[3]);
  }
  for (size_t k = 0; k < m; k++) { float* c = s + idx[k] * C; st(c, ld(&next[k * C])); w.a[idx[k]] = c[3] > ALIVE; }
  st_.kidx.clear(); st_.kold.clear();
  dilate(w.a.data(), st_.mask.data());
  each(w.pre.data(), [&](int i) { if (!st_.mask[i]) { st_.kidx.push_back(i); st_.kold.insert(st_.kold.end(), s + i * C, s + i * C + C); memset(s + i * C, 0, C * 4); w.a[i] = 0; } });
  for (int i = 0; i < NC; i++) st_.mask[i] &= w.pre[i];
}

// RGBA error against the target, plus a leash on runaway hidden values. Cells just outside the shape are pushed
// clearly below zero, not merely to zero: anything hovering near the "alive" threshold would let growth leak out.
static float OUT = .1f, OW = 3, TW = 0;  // TW: the same push at every step of the rollout, so growth never leaks out on the way
static vector<uint8_t> outside; static vector<float> detail;  // detail: how much each voxel's colour matters
static void backward(const Net& n, float* x0, Step& s, Worker& w, float push) {
  float* g = w.g.data();
  each(w.dirty.data(), [&](int i) { if (!s.mask[i]) { memset(g + i * C, 0, C * 4); w.dirty[i] = 0; } });
  if (push > 0) {
    each(s.mask.data(), [&](int i) { float al = x0[i * C + 3], e = outside[i] ? max(0.f, al + OUT) : min(0.f, al - 1); if (e != 0) { w.g[i * C + 3] += push * e; w.dirty[i] = 1; } });
    // a cell that has just died inside the shape gets a push too; otherwise death would be a dead end for learning
    for (size_t k = 0; k < s.kidx.size(); k++) { int i = s.kidx[k]; if (!outside[i]) { w.g[i * C + 3] += push * 4 * (s.kold[k * C + 3] - 1); w.dirty[i] = 1; } }
  }
  for (size_t k = 0; k < s.kidx.size(); k++) memcpy(x0 + s.kidx[k] * C, &s.kold[k * C], C * 4);
  for (size_t k = 0; k < s.idx.size(); k++) memcpy(x0 + s.idx[k] * C, &s.old[k * C], C * 4);
  size_t m = s.idx.size(); constexpr int K = 4;  // cells per block
  static thread_local vector<float> gin; gin.resize(m * P);
  for (size_t k0 = 0; k0 < m; k0 += K) {
    int nk = min<size_t>(K, m - k0); float in[K][P], h[K][H], gh[K][H];
    for (int k = 0; k < nk; k++) { sense(x0 + s.idx[k0 + k] * C, in[k]); hidden(n, in[k], h[k]); }
    for (int k = nk; k < K; k++) { memset(in[k], 0, sizeof in[k]); memset(h[k], 0, sizeof h[k]); }
    static const float none[C] = {}; const float* gp[K]; for (int k = 0; k < K; k++) gp[k] = k < nk ? g + s.idx[k0 + k] * C : none;
    W512 d0 = w512_loadu_ps(gp[0]), d1 = w512_loadu_ps(gp[1]), d2 = w512_loadu_ps(gp[2]), d3 = w512_loadu_ps(gp[3]);
#ifdef __AVX512F__
    auto fold = [](__m512 a, __m512 b, __m512 c, __m512 d) {  // four horizontal sums at once
      __m512 ab = _mm512_add_ps(_mm512_unpacklo_ps(a, b), _mm512_unpackhi_ps(a, b)), cd = _mm512_add_ps(_mm512_unpacklo_ps(c, d), _mm512_unpackhi_ps(c, d));
      __m512 q = _mm512_add_ps(_mm512_shuffle_ps(ab, cd, 0x44), _mm512_shuffle_ps(ab, cd, 0xEE));
      __m256 y = _mm256_add_ps(_mm512_castps512_ps256(q), _mm512_extractf32x8_ps(q, 1)); return _mm_add_ps(_mm256_castps256_ps128(y), _mm256_extractf128_ps(y, 1)); };
#else
    auto fold = [](V a, V b, V c, V d) { return _mm_setr_ps(hsum256(_mm256_add_ps(a.a, a.b)), hsum256(_mm256_add_ps(b.a, b.b)), hsum256(_mm256_add_ps(c.a, c.b)), hsum256(_mm256_add_ps(d.a, d.b))); };
#endif
    for (int i = 0; i < H; i++) {
      W512 w2 = w512_loadu_ps(n.w2[i]), t = w512_fmadd_ps(w512_set1_ps(h[1][i]), d1, w512_mul_ps(w512_set1_ps(h[0][i]), d0)), u = w512_fmadd_ps(w512_set1_ps(h[3][i]), d3, w512_mul_ps(w512_set1_ps(h[2][i]), d2));
      w512_storeu_ps(w.grad.w2[i], w512_add_ps(w512_loadu_ps(w.grad.w2[i]), w512_add_ps(t, u)));
      float q[4]; _mm_storeu_ps(q, fold(w512_mul_ps(w2, d0), w512_mul_ps(w2, d1), w512_mul_ps(w2, d2), w512_mul_ps(w2, d3)));
      for (int k = 0; k < K; k++) gh[k][i] = h[k][i] > 0 ? q[k] : 0;
    }
    for (int j = 0; j < H; j++) w.grad.b1[j] += gh[0][j] + gh[1][j] + gh[2][j] + gh[3][j];
    for (int i = 0; i < P; i++) {
      W512 x0 = w512_set1_ps(in[0][i]), x1 = w512_set1_ps(in[1][i]), x2 = w512_set1_ps(in[2][i]), x3 = w512_set1_ps(in[3][i]);
      W512 b0 = w512_setzero_ps(), b1 = b0, b2 = b0, b3 = b0; const float* w1 = n.w1[i]; float* gw = w.grad.w1[i];
#pragma unroll
      for (int j = 0; j < H; j += 16) {
        W512 a0 = w512_loadu_ps(gh[0] + j), a1 = w512_loadu_ps(gh[1] + j), a2 = w512_loadu_ps(gh[2] + j), a3 = w512_loadu_ps(gh[3] + j), v = w512_loadu_ps(w1 + j);
        b0 = w512_fmadd_ps(a0, v, b0); b1 = w512_fmadd_ps(a1, v, b1); b2 = w512_fmadd_ps(a2, v, b2); b3 = w512_fmadd_ps(a3, v, b3);
        W512 t = w512_fmadd_ps(x0, a0, w512_loadu_ps(gw + j)); t = w512_fmadd_ps(x1, a1, t); t = w512_fmadd_ps(x2, a2, t); w512_storeu_ps(gw + j, w512_fmadd_ps(x3, a3, t));
      }
      float q[4]; _mm_storeu_ps(q, fold(b0, b1, b2, b3)); for (int k = 0; k < nk; k++) gin[(k0 + k) * P + i] = q[k];
    }
  }
  for (size_t k = 0; k < m; k++) {
    float *c = g + s.idx[k] * C, *gi = &gin[k * P];
    v16 q = ld(gi), gx = ld(gi + C) * 0.5f, gy = ld(gi + 2 * C) * 0.5f, gz = ld(gi + 3 * C) * 0.5f, l = ld(gi + 4 * C), l6 = l * (1.f / 6);
    auto add = [&](int o, v16 v) { float* p = c + o * C; st(p, ld(p) + v); w.dirty[s.idx[k] + o] = 1; };
    add(0, q - l); add(OFF[0], l6 - gx); add(OFF[1], l6 + gx); add(OFF[2], l6 - gy); add(OFF[3], l6 + gy); add(OFF[4], l6 - gz); add(OFF[5], l6 + gz);
  }
}

static double loss(const float* s, float* g, float scale) {
  double L = 0;
  for (int i = 0; i < NC; i++) {
    const float *q = s + i * C, *t = &target[i * 4]; bool in = t[3] > .5f; float* d = g ? g + i * C : nullptr;
    if (!in && q[3] == 0 && q[0] == 0) { if (g) memset(d, 0, C * 4); continue; }
    for (int c = 0; c < 4; c++) { float e = q[c] - t[c], w = 1, wg = c < 3 && in ? detail[i] : 1; if (!in && c == 3) { e = max(0.f, q[3] + OUT); w = wg = OW; } L += w * e * e; if (g) d[c] = 2 * wg * e * scale; }
    if (g) for (int c = 4; c < C; c++) { float v = q[c]; d[c] = v > 2 ? scale * .2f : v < -2 ? -scale * .2f : 0; }
  }
  return L;
}

static void damage(float* s, Rng& r) {
  float cx = r.f() * X, cy = r.f() * Y, cz = r.f() * Z;
  // aim at a living cell so the wound always lands
  for (int t = 0; t < 4000; t++) { int i = r.u() % NC; if (s[i * C + 3] > ALIVE) { cx = i % X; cy = i / X % Y; cz = i / (X * Y); break; } }
  int kind = r.u() % 2; float R = 3 + r.f() * 6, nx = r.n(), ny = r.n(), nz = r.n(), l = sqrtf(nx * nx + ny * ny + nz * nz) + 1e-6f;
  for (int i = 0; i < NC; i++) {
    float x = i % X - cx, y = i / X % Y - cy, z = i / (X * Y) - cz;
    bool cut = kind ? x * x + y * y + z * z < R * R : (x * nx + y * ny + z * nz) / l > 1;
    if (cut) memset(s + i * C, 0, C * 4);
  }
}

static bool save(const string& p, Net& n) { string t = p + ".tmp"; FILE* f = fopen(t.c_str(), "wb"); if (!f) return false; fwrite(n.f(), 4, Net::N, f); fclose(f); return !rename(t.c_str(), p.c_str()); }

// Compares the hand-written backward pass with finite differences (same random stream both times).
static void gradcheck(Net& n, const vector<float>& s0, Worker& w) {
  const int L = 12; Rng r{99}; auto run = [&](Net& q, bool back) {
    vector<float> s = s0; Rng k{4242}; for (int i = 0; i < NC; i++) w.a[i] = s[i * C + 3] > ALIVE;
    for (int t = 0; t < L; t++) forward(q, s.data(), w.steps[t], w, k);
    double l = loss(s.data(), back ? w.g.data() : nullptr, 1);
    if (back) { memset(&w.grad, 0, sizeof(Net)); fill(w.dirty.begin(), w.dirty.begin() + NC, 1); for (int t = L; t--;) backward(q, s.data(), w.steps[t], w, 0); }
    return l; };
  for (int i = P * H + H; i < Net::N; i++) n.f()[i] = r.n() * .003f;
  run(n, true); static Net g; g = w.grad;
  double num = 0, den = 0, ana = 0;
  for (int k = 0; k < 12; k++) { static Net d, a, b; double dot = 0; const float e = 2e-4f;
    int part = k % 3, lo = part == 0 ? 0 : part == 1 ? P * H : P * H + H, hi = part == 0 ? P * H : part == 1 ? P * H + H : Net::N;
    for (int i = 0; i < Net::N; i++) { d.f()[i] = i >= lo && i < hi ? r.n() : 0; dot += double(d.f()[i]) * g.f()[i]; a.f()[i] = n.f()[i] + e * d.f()[i]; b.f()[i] = n.f()[i] - e * d.f()[i]; }
    double fd = (run(a, false) - run(b, false)) / (2 * e); printf("part %d  analytic %.5g  numeric %.5g\n", part, dot, fd); }
}

int main(int ac, char** av) {
  FILE* f = fopen(av[1], "rb"); int hd[4]; if (!f || fread(hd, 4, 4, f) != 4) return 1;
  X = hd[0]; Y = hd[1]; Z = hd[2]; seedCell = hd[3]; NC = X * Y * Z; target.resize(NC * 4);
  if (fread(target.data(), 4, NC * 4, f) != size_t(NC * 4)) return 1; fclose(f);
  int O[6] = {-1, 1, -X, X, -X * Y, X * Y}; memcpy(OFF, O, sizeof O);
  inner.resize(NC); for (int i = 0; i < NC; i++) { int x = i % X, y = i / X % Y, z = i / (X * Y); inner[i] = x > 0 && y > 0 && z > 0 && x < X - 1 && y < Y - 1 && z < Z - 1; }
  int iters = atoi(av[3]); double limit = ac > 5 ? atof(av[5]) : 1e18;
  auto env = [](const char* k, float d) { const char* v = getenv(k); return v ? float(atof(v)) : d; };
  const int B = 8, POOL = env("POOLN", 512), L0 = env("L0", 60), LV = env("LV", 33), FK = env("FENCE", 99), DMG = env("DMG", 1200); const float DEC = env("DEC", .25f); int T = getenv("THREADS") ? atoi(getenv("THREADS")) : 4; float LR = getenv("LR") ? atof(getenv("LR")) : 1.5e-3f; int START = getenv("START") ? atoi(getenv("START")) : 0;
  Rng r{(uint64_t)time(0) * 7919 + 12345}; for (int i = 0; i < 20; i++) r.u();
  static Net net, m, v, G; memset(&net, 0, sizeof net); memset(&m, 0, sizeof m); memset(&v, 0, sizeof v);
  bool warm = ac > 4 && av[4][0] != '-';
  if (warm) { FILE* q = fopen(av[4], "rb"); if (!q || fread(net.f(), 4, Net::N, q) != Net::N) return 2; fclose(q); }
  else for (int i = 0; i < P; i++) for (int j = 0; j < H; j++) net.w1[i][j] = (r.f() * 2 - 1) * sqrtf(6.f / (P + H));
  // Early on, growth is wild and fills the whole box, which is slow and teaches nothing.
  // A fence that lets cells wander `k` steps from the target shape. It widens during training and is gone at the end.
  vector<uint8_t> full = inner; vector<int> dist(NC, 99); { vector<uint8_t> q(NC + 8, 0), t(NC + 8, 0); for (int i = 0; i < NC; i++) if ((q[i] = target[i * 4 + 3] > .5f)) dist[i] = 0; for (int k = 1; k < 60; k++) { dilate(q.data(), t.data()); q = t; for (int i = 0; i < NC; i++) if (q[i] && dist[i] == 99) dist[i] = k; } }
  int alive = 0; for (int i = 0; i < NC; i++) alive += target[i * 4 + 3] > .5f;
  OUT = env("OUT", .05f); OW = env("OW", 1); TW = env("TW", .03f); for (int i = 0; i < NC; i++) outside.push_back(dist[i] > 0);
  // Eyes, stripes and flowers are a handful of voxels, so plain error barely notices them. Weigh each voxel by how
  // much it stands out from its surroundings, and favour the surface over the hidden inside.
  detail.assign(NC, 1); { double sum = 0; float DT = env("DETAIL", 6), INNER = env("INNER", .35f); for (int i = 0; i < NC; i++) if (!outside[i]) { int x = i % X, y = i / X % Y, z = i / (X * Y), n = 0; float m[3] = {}; bool skin = false;
    for (int d = 0; d < 125; d++) { int a = x + d % 5 - 2, b = y + d / 5 % 5 - 2, c = z + d / 25 - 2; if (a < 0 || b < 0 || c < 0 || a >= X || b >= Y || c >= Z) continue; int j = a + X * (b + Y * c); if (outside[j]) { skin |= abs(a - x) + abs(b - y) + abs(c - z) == 1; continue; } n++; for (int k = 0; k < 3; k++) m[k] += target[j * 4 + k]; }
    float e = 0; for (int k = 0; k < 3; k++) e += fabsf(target[i * 4 + k] - m[k] / n); sum += detail[i] = (skin ? 1 : INNER) * (1 + DT * e); }
    for (auto& w : detail) w *= alive / sum; }
  vector<float> seed(NC * C, 0.f); for (int c = 3; c < C; c++) seed[seedCell * C + c] = 1;
  vector<vector<float>> pool(POOL, seed); vector<Worker> W(T);
  for (auto& w : W) { w.steps.resize(100); w.g.resize(NC * C); w.a.assign(NC + 8, 0); w.pre.assign(NC + 8, 0); w.dirty.assign(NC + 8, 0); for (auto& q : w.steps) q.mask.assign(NC + 8, 0); }
  if (getenv("EVAL")) { Worker& w = W[0]; for (int rep = 0; rep < 3; rep++) { auto s = seed; Rng q{(uint64_t)rep * 999 + 7}; for (int i = 0; i < 9; i++) q.u(); for (int i = 0; i < NC; i++) w.a[i] = s[i * C + 3] > ALIVE; for (int k = 1; k <= 150; k++) { forward(net, s.data(), w.steps[0], w, q); if (k % 30 == 0) printf("%d:%.4f ", k, loss(s.data(), nullptr, 0) / (alive * 4)); } puts(""); } return 0; }
  if (getenv("GRADCHECK")) { gradcheck(net, seed, W[0]); return 0; }
 int freed = 0; const float FREE = env("FREE", .03f); const int EVERY = env("EVERY", 50); auto t0 = chrono::steady_clock::now(); float ema = -1; int bad = 0;
  for (int it = START + 1; it <= iters; it++) {
    double el = chrono::duration<double>(chrono::steady_clock::now() - t0).count(); if (el > limit) break;
    float prog = max(float(it - START) / (iters - START), float(el / limit));
    { if (!freed && ema > 0 && ema < FREE) { freed = it; printf("fence starts to widen at %d\n", it); } int k = freed ? FK + (it - freed) / 25 : FK; for (int i = 0; i < NC; i++) inner[i] = full[i] && dist[i] <= k; }
    int id[B]; for (int b = 0; b < B; b++) { again: id[b] = r.u() % POOL; for (int c = 0; c < b; c++) if (id[c] == id[b]) goto again; }
    vector<vector<float>> S(B); vector<float> l0(B); for (int b = 0; b < B; b++) { S[b] = pool[id[b]]; l0[b] = loss(S[b].data(), nullptr, 0); if (l0[b] > alive * 4 * .6) { S[b] = seed; l0[b] = 0; } }  // hopeless overgrowth starts over
    S[max_element(l0.begin(), l0.end()) - l0.begin()] = seed;             // always practise growing from one cell
    if (it > DMG) { vector<int> o(B); for (int b = 0; b < B; b++) o[b] = b; sort(o.begin(), o.end(), [&](int a, int b) { return l0[a] < l0[b]; }); for (int k = 0; k < 4; k++) if (l0[o[k]] > 0 && l0[o[k]] < alive * 4 * .15) damage(S[o[k]].data(), r); }
    int len = L0 + r.u() % LV; vector<uint64_t> sd(B); for (auto& x : sd) x = (uint64_t(r.u()) << 32 | r.u()) | 1;
    vector<float> l1(B); atomic<int> nx{0}; vector<thread> th;
    for (int t = 0; t < T; t++) th.emplace_back([&, t] {
      Worker& w = W[t]; memset(&w.grad, 0, sizeof(Net));
      for (int b; (b = nx++) < B;) { Rng q{sd[b]}; for (int i = 0; i < NC; i++) w.a[i] = S[b][i * C + 3] > ALIVE; for (int k = 0; k < len; k++) forward(net, S[b].data(), w.steps[k], w, q);
        l1[b] = loss(S[b].data(), w.g.data(), 1.f / (alive * 4 * B)); fill(w.dirty.begin(), w.dirty.begin() + NC, 1); vector<float> end = S[b]; for (int k = len; k--;) backward(net, S[b].data(), w.steps[k], w, k + 1 < len ? 2 * TW * OW / (alive * 4 * B) : 0); S[b].swap(end); }
    });
    for (auto& t : th) t.join();
    float L = 0; for (float x : l1) L += x / (alive * 4 * B);
    if (!(L < 1e6f) || (ema > 0 && L > ema * 20 && it > 200)) { if (++bad > 50) return 3; for (int b = 0; b < B; b++) pool[id[b]] = seed; continue; }
    ema = ema < 0 ? L : ema * .98f + L * .02f;
    memset(&G, 0, sizeof G); for (auto& w : W) for (int i = 0; i < Net::N; i++) G.f()[i] += w.grad.f()[i];
    float lr = LR * min(1.f, .1f + (it - START) / 300.f) * (prog < DEC ? 1 : powf(.03f, (prog - DEC) / (1 - DEC)));
    int cuts[4] = {0, P * H, P * H + H, Net::N};
    for (int k = 0; k < 3; k++) {  // per-tensor gradient normalisation keeps long rollouts stable
      double q = 0; for (int i = cuts[k]; i < cuts[k + 1]; i++) q += double(G.f()[i]) * G.f()[i]; float nrm = 1 / (sqrt(q) + 1e-8);
      for (int i = cuts[k]; i < cuts[k + 1]; i++) { float g = G.f()[i] * nrm, &mm = m.f()[i], &vv = v.f()[i]; mm = .9f * mm + .1f * g; vv = .999f * vv + .001f * g * g;
        net.f()[i] -= lr * (mm / (1 - powf(.9f, min(it - START, 9999)))) / (sqrtf(vv / (1 - powf(.999f, min(it - START, 99999)))) + 1e-8f); } }
    for (int b = 0; b < B; b++) pool[id[b]] = S[b];
    if (it == 60 || it == 125 || it == 250 || it == 500 || it == 1000 || it == 2000) save(string(av[2]) + "." + to_string(it), net);  // snapshots for the page's 'schooling' slider
    if (it % EVERY == 0) { size_t q = 0; for (auto& x : W[0].steps) q += x.idx.size(); printf("%d %.0fs loss %.5f lr %.5f cells/step %zu\n", it, el, ema, lr, q / 100); fflush(stdout); save(av[2], net); }
  }
  save(av[2], net); printf("done %.5f\n", ema);
}
