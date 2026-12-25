// A small language model, trained and sampled in WebAssembly SIMD.
// It sees the last N letters and gives a chance to every letter that could come next.
#include <stdint.h>
#ifndef N
#define N 20
#endif
#ifndef E
#define E 16
#endif
#ifndef H
#define H 192
#endif
#define V 96
#define IN (N * E)
#ifdef __wasm__
#define EXPORT(n) __attribute__((export_name(#n)))
#else
#define EXPORT(n)
#endif
#define MAXT 1300000
__attribute__((no_builtin)) void* memset(void* d, int v, unsigned long n) { uint8_t* p = d; while (n--) *p++ = v; return d; }
__attribute__((no_builtin)) void* memcpy(void* d, const void* s, unsigned long n) { uint8_t* p = d; const uint8_t* q = s; while (n--) *p++ = *q++; return d; }

typedef struct { float e[V][E], w1[IN][H], b1[H], w2[H][H], b2[H], w3[H][V], b3[V]; } Net;
#define NP (sizeof(Net) / 4)
static Net net, ema, g, m1, m2;
static uint8_t text[MAXT]; static float out[V]; static int nt, nv = V, it; static float b1t, b2t;
static uint32_t rs = 88172645u;
static inline uint32_t u32(void) { rs ^= rs << 13; rs ^= rs >> 17; rs ^= rs << 5; return rs; }
static inline float uf(void) { return (u32() >> 8) * (1.f / 16777216.f); }
static float gauss(void) { float s = 0; for (int i = 0; i < 6; i++) s += uf(); return (s - 3) * 1.41421356f; }
static inline float ex(float x) { if (x < -80) return 0; x *= 1.44269504f; float f = __builtin_floorf(x); x -= f; float p = 1 + x * (.69314718f + x * (.24022651f + x * (.05550411f + x * (.00961813f + x * .00133336f)))); union { int32_t i; float f; } u = { ((int32_t)f + 127) << 23 }; return p * u.f; }
static float ln(float x) { union { float f; int32_t i; } u = { x }; int e = (u.i >> 23) - 127; u.i = (u.i & 0x7fffff) | 0x3f800000; float y = (u.f - 1) / (u.f + 1), z = y * y; return e * .69314718f + 2 * y * (1 + z * (.33333333f + z * (.2f + z * (.14285714f + z * .11111111f)))); }

EXPORT(textPtr) uint8_t* textPtr(void) { return text; }
EXPORT(emaPtr) float* emaPtr(void) { return (float*)&ema; }
EXPORT(outPtr) float* outPtr(void) { return out; }
EXPORT(netSize) int netSize(void) { return V * E + IN * H + H + H * H + H + H * nv + nv; }  // weights in use
EXPORT(allSize) int allSize(void) { return NP; }
EXPORT(setText) void setText(int n, int v) { nt = n; nv = v; }
EXPORT(init) void init(uint32_t seed) {
  rs = seed | 1; memset(&net, 0, sizeof net); memset(&m1, 0, sizeof m1); memset(&m2, 0, sizeof m2); const float s = 1.42f;
  for (int i = 0; i < V * E; i++) net.e[0][i] = gauss() * .6f; for (int i = 0; i < IN * H; i++) net.w1[0][i] = gauss() * s / __builtin_sqrtf(IN); for (int i = 0; i < H * H; i++) net.w2[0][i] = gauss() * s / __builtin_sqrtf(H); for (int i = 0; i < H * V; i++) net.w3[0][i] = gauss() * .1f / __builtin_sqrtf(H);
  memcpy(&ema, &net, sizeof net); it = 0; b1t = b2t = 1;
}
static inline void act(const float* a, float* h, float* d) { for (int i = 0; i < H; i++) { float r = 1 / __builtin_sqrtf(1 + a[i] * a[i]), s = .5f + .5f * a[i] * r; h[i] = a[i] * s; if (d) d[i] = s + .5f * a[i] * r * r * r; } }
// four inputs at a time keeps the running sums in registers
#define MUL(NAME, W) static void NAME(int n, const float* x, const float (*w)[W], const float* b, float* a) { for (int j = 0; j < W; j++) a[j] = b[j]; int i = 0; for (; i + 4 <= n; i += 4) { const float p = x[i], q = x[i + 1], r = x[i + 2], s = x[i + 3]; const float *A = w[i], *B = w[i + 1], *C = w[i + 2], *D = w[i + 3]; for (int j = 0; j < W; j++) a[j] += p * A[j] + q * B[j] + r * C[j] + s * D[j]; } for (; i < n; i++) for (int j = 0; j < W; j++) a[j] += x[i] * w[i][j]; }
MUL(mulH, H) MUL(mulV, V)
static float soft(float* o) { float mx = -1e9f, s = 0; for (int c = 0; c < nv; c++) if (o[c] > mx) mx = o[c]; for (int c = 0; c < nv; c++) s += o[c] = ex(o[c] - mx); s = 1 / s; for (int c = 0; c < nv; c++) o[c] *= s; for (int c = nv; c < V; c++) o[c] = 0; return s; }
static void fwd(const Net* q, const uint8_t* s, float* x, float* a1, float* h1, float* d1, float* a2, float* h2, float* d2, float* o) {
  for (int i = 0; i < N; i++) for (int c = 0; c < E; c++) x[i * E + c] = q->e[s[i]][c];
  mulH(IN, x, q->w1, q->b1, a1); act(a1, h1, d1); mulH(H, h1, q->w2, q->b2, a2); for (int j = 0; j < H; j++) a2[j] += a1[j]; act(a2, h2, d2); mulV(H, h2, q->w3, q->b3, o); soft(o);
}
#ifndef B
#define B 64
#endif
static float X[B][IN], A1[B][H], H1[B][H], D1[B][H], A2[B][H], H2[B][H], D2[B][H], O[B][V], G2[B][H], G1[B][H];
// gradient of a weight matrix, four examples at a time
#define ACC(NAME, W) static void NAME(int n, float x[][n], float ga[][W], float (*gw)[W]) { for (int i = 0; i < n; i++) for (int b = 0; b < B; b += 4) { const float p = x[b][i], q = x[b + 1][i], r = x[b + 2][i], s = x[b + 3][i]; const float *P = ga[b], *Q = ga[b + 1], *R = ga[b + 2], *S = ga[b + 3]; float* o = gw[i]; for (int j = 0; j < W; j++) o[j] += p * P[j] + q * Q[j] + r * R[j] + s * S[j]; } }
ACC(accH, H) ACC(accV, V)
static int right;
EXPORT(rightPtr) int* rightPtr(void) { return &right; }
EXPORT(train) float train(float lr) {
  static int at[B]; float L = 0; memset(&g, 0, sizeof g); right = 0;
  for (int b = 0; b < B; b++) { const int p = u32() % (nt - N); at[b] = p; fwd(&net, text + p, X[b], A1[b], H1[b], D1[b], A2[b], H2[b], D2[b], O[b]); const int y = text[p + N]; L -= ln(O[b][y] + 1e-9f); int k = 0; for (int c = 1; c < nv; c++) if (O[b][c] > O[b][k]) k = c; right += k == y; O[b][y] -= 1; for (int c = 0; c < nv; c++) { O[b][c] *= 1.f / B; g.b3[c] += O[b][c]; }
    for (int i = 0; i < H; i++) { float s = 0; for (int c = 0; c < V; c++) s += O[b][c] * net.w3[i][c]; G2[b][i] = s * D2[b][i]; g.b2[i] += G2[b][i]; }
    for (int i = 0; i < H; i++) { float s = 0; for (int j = 0; j < H; j++) s += G2[b][j] * net.w2[i][j]; G1[b][i] = s * D1[b][i] + G2[b][i]; g.b1[i] += G1[b][i]; }
    for (int i = 0; i < N; i++) for (int c = 0; c < E; c++) { float s = 0; const float* w = net.w1[i * E + c]; for (int j = 0; j < H; j++) s += G1[b][j] * w[j]; g.e[text[p + i]][c] += s; } }
  accV(H, H2, O, g.w3); accH(H, H1, G2, g.w2); accH(IN, X, G1, g.w1);
  it++; b1t *= .9f; b2t *= .99f; const float c1 = 1 / (1 - b1t), c2 = 1 / (1 - b2t), k = it < 100 ? .8f : .99f, wd = 1 - lr * .01f; float *p = (float*)&net, *G = (float*)&g, *M = (float*)&m1, *S = (float*)&m2, *Q = (float*)&ema;
  for (unsigned i = 0; i < NP; i++) { M[i] = .9f * M[i] + .1f * G[i]; S[i] = .99f * S[i] + .01f * G[i] * G[i]; p[i] = p[i] * wd - lr * M[i] * c1 / (__builtin_sqrtf(S[i] * c2) + 1e-8f); Q[i] = Q[i] * k + p[i] * (1 - k); }
  return L / B;
}
// chances for the next letter after the N letters at the start of the text buffer's tail
static uint8_t ctx[N];
EXPORT(ctxPtr) uint8_t* ctxPtr(void) { return ctx; }
EXPORT(next) void next(void) { static float x[IN], a1[H], h1[H], a2[H], h2[H]; fwd(&ema, ctx, x, a1, h1, 0, a2, h2, 0, out); }
// how often its first guess is right on letters it was never shown: from, count
EXPORT(quiz) float quiz(int from, int n, int every) { int ok = 0; for (int i = 0; i < n; i++) { memcpy(ctx, text + from + i * every, N); next(); int k = 0; for (int c = 1; c < nv; c++) if (out[c] > out[k]) k = c; ok += k == text[from + i * every + N]; } return (float)ok / n; }
#ifdef CHECK
float* gradPtr(void) { return (float*)&g; } float* netPtr(void) { return (float*)&net; }
#endif
