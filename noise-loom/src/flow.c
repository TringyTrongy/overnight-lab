// A small flow-matching model, trained and sampled in WebAssembly SIMD.
// State: x, y, r, g, b. The network sees a half-noisy state and the time, and answers with a velocity towards the drawing.
#include <stdint.h>
#define D 5
#define F 36
#define H 96
#define EXPORT(n) __attribute__((export_name(#n)))
#define MAXD 24000
#define MAXS 4000
#define STEPS 32
__attribute__((no_builtin)) void* memset(void* d, int v, unsigned long n) { uint8_t* p = d; while (n--) *p++ = v; return d; }
__attribute__((no_builtin)) void* memcpy(void* d, const void* s, unsigned long n) { uint8_t* p = d; const uint8_t* q = s; while (n--) *p++ = *q++; return d; }

typedef struct { float w1[F][H], b1[H], w2[H][H], b2[H], w3[H][H], b3[H], w4[H][D], b4[D]; } Net;
#define NP (sizeof(Net) / 4)
static Net net, ema, g, m, v;
static float data[MAXD * D], paths[MAXS * (STEPS + 1) * D];
static int nd, it; static float b1t, b2t;
static uint32_t rs = 88172645u;
static inline uint32_t u32(void) { rs ^= rs << 13; rs ^= rs >> 17; rs ^= rs << 5; return rs; }
static inline float uf(void) { return (u32() >> 8) * (1.f / 16777216.f); }
static float gauss(void) { float s = 0; for (int i = 0; i < 6; i++) s += uf(); return (s - 3) * 1.41421356f; }  // close enough to normal
static inline float sine(float x) { x *= 0.15915494f; x -= __builtin_floorf(x + .5f); float y = x * (8 - 16 * __builtin_fabsf(x)); return y * (.775f + .225f * __builtin_fabsf(y)); }

EXPORT(dataPtr) float* dataPtr(void) { return data; }
EXPORT(pathPtr) float* pathPtr(void) { return paths; }
EXPORT(emaPtr) float* emaPtr(void) { return (float*)&ema; }
EXPORT(netSize) int netSize(void) { return NP; }
EXPORT(setData) void setData(int n) { nd = n; }
EXPORT(init) void init(uint32_t seed) {
  rs = seed | 1; float* p = (float*)&net; memset(&net, 0, sizeof net); memset(&m, 0, sizeof m); memset(&v, 0, sizeof v);
  for (int i = 0; i < F * H; i++) net.w1[0][i] = gauss() * .237f;
  for (int i = 0; i < H * H; i++) { net.w2[0][i] = gauss() * .145f; net.w3[0][i] = gauss() * .145f; }
  for (unsigned i = 0; i < NP; i++) ((float*)&ema)[i] = p[i]; it = 0; b1t = b2t = 1;
}
static void feats(const float* s, float t, float* f) {
  for (int i = 0; i < D; i++) f[i] = s[i]; f[5] = t * 2 - 1; const float x = s[0], y = s[1]; int k = 6;
  float q = 1.2f;
  for (int j = 0; j < 6; j++, q *= 1.9f) { const float w = q > 6 ? t * t : 1; f[k++] = w * sine(x * q); f[k++] = w * sine(x * q + 1.5708f); f[k++] = w * sine(y * q); f[k++] = w * sine(y * q + 1.5708f); }  // fine ripples fade in as the noise clears
 
  const float u = __builtin_sqrtf(1.0004f - t); f[k++] = sine(u * 3.14159f); f[k++] = sine(u * 6.28318f); f[k++] = sine((x + y) * 2.2f); f[k++] = sine((x - y) * 2.2f); f[k++] = sine((x + y) * 2.2f + 1.5708f); f[k++] = sine((x - y) * 2.2f + 1.5708f);
}
// smooth activation shaped like SiLU, built from a square root so it vectorises
static inline void act(const float* a, float* h, float* d) { for (int i = 0; i < H; i++) { float r = 1 / __builtin_sqrtf(1 + a[i] * a[i]), s = .5f + .5f * a[i] * r; h[i] = a[i] * s; if (d) d[i] = s + .5f * a[i] * r * r * r; } }
static inline void fwd(int n, const float* in, const float (*w)[H], const float* b, float* a) {
  float acc[H]; for (int j = 0; j < H; j++) acc[j] = b[j];
  for (int i = 0; i < n; i++) { const float x = in[i]; for (int j = 0; j < H; j++) acc[j] += x * w[i][j]; } for (int j = 0; j < H; j++) a[j] = acc[j];
}
static void velocity(const Net* q, const float* s, float t, float* o) {
  float f[F], a[H], h1[H], h2[H], h3[H]; feats(s, t, f); fwd(F, f, q->w1, q->b1, a); act(a, h1, 0); fwd(H, h1, q->w2, q->b2, a); act(a, h2, 0); fwd(H, h2, q->w3, q->b3, a); for (int j = 0; j < H; j++) a[j] += h1[j]; act(a, h3, 0);
  for (int c = 0; c < D; c++) o[c] = q->b4[c]; for (int i = 0; i < H; i++) for (int c = 0; c < D; c++) o[c] += h3[i] * q->w4[i][c];
}
static inline void bwd(int n, const float* in, const float (*w)[H], float (*gw)[H], float* gb, const float* ga, float* gin) {
  for (int j = 0; j < H; j++) gb[j] += ga[j];
  for (int i = 0; i < n; i++) { const float x = in[i]; float s = 0; if (gin) for (int j = 0; j < H; j++) s += ga[j] * w[i][j]; for (int j = 0; j < H; j++) gw[i][j] += x * ga[j]; if (gin) gin[i] = s; }
}
EXPORT(train) float train(int batch, float lr) {
  memset(&g, 0, sizeof g); float L = 0;
  for (int b = 0; b < batch; b++) {
    const float* x1 = data + (u32() % nd) * D; float t = uf(), s[D], tv[D], f[F], a1[H], h1[H], d1[H], a2[H], h2[H], d2[H], a3[H], h3[H], d3[H], o[D], ga[H], gh[H], gs[H];
    if (b & 3) t = 1 - t * t * .8f;  // spend more effort near the end, where the detail is
    for (int c = 0; c < D; c++) { float n = gauss(); s[c] = (1 - t) * n + t * x1[c]; tv[c] = x1[c] - n; }
    feats(s, t, f); fwd(F, f, net.w1, net.b1, a1); act(a1, h1, d1); fwd(H, h1, net.w2, net.b2, a2); act(a2, h2, d2); fwd(H, h2, net.w3, net.b3, a3); for (int j = 0; j < H; j++) a3[j] += h1[j]; act(a3, h3, d3);
    for (int c = 0; c < D; c++) o[c] = net.b4[c]; for (int i = 0; i < H; i++) for (int c = 0; c < D; c++) o[c] += h3[i] * net.w4[i][c];
    float e[D]; for (int c = 0; c < D; c++) { float w = c < 2 ? 1 : .35f; e[c] = o[c] - tv[c]; L += w * e[c] * e[c]; e[c] *= 2 * w / batch; g.b4[c] += e[c]; }
    for (int i = 0; i < H; i++) { float q = 0; for (int c = 0; c < D; c++) { q += e[c] * net.w4[i][c]; g.w4[i][c] += e[c] * h3[i]; } ga[i] = q * d3[i]; }
    bwd(H, h2, net.w3, g.w3, g.b3, ga, gh); for (int j = 0; j < H; j++) { gs[j] = ga[j]; ga[j] = gh[j] * d2[j]; }
    bwd(H, h1, net.w2, g.w2, g.b2, ga, gh); for (int j = 0; j < H; j++) ga[j] = (gh[j] + gs[j]) * d1[j];
    bwd(F, f, net.w1, g.w1, g.b1, ga, 0);
  }
  it++; b1t *= .9f; b2t *= .99f; const float c1 = 1 / (1 - b1t), c2 = 1 / (1 - b2t), k = it < 60 ? .8f : .985f; float *p = (float*)&net, *G = (float*)&g, *M = (float*)&m, *V = (float*)&v, *E = (float*)&ema;
  for (unsigned i = 0; i < NP; i++) { M[i] = .9f * M[i] + .1f * G[i]; V[i] = .99f * V[i] + .01f * G[i] * G[i]; p[i] -= lr * M[i] * c1 / (__builtin_sqrtf(V[i] * c2) + 1e-7f); E[i] = E[i] * k + p[i] * (1 - k); }
  return L / batch;
}
// n particles from fixed noise (same seed each time, so every thread keeps its identity) through STEPS midpoint steps
EXPORT(sample) void sample(int from, int to, uint32_t seed) {
  for (int k = from; k < to; k++) { uint32_t keep = rs; rs = (seed + k * 2654435761u) | 1; for (int i = 0; i < 4; i++) u32(); float* p = paths + k * (STEPS + 1) * D, s[D]; for (int c = 0; c < D; c++) p[c] = s[c] = gauss(); rs = keep;
    for (int i = 0; i < STEPS; i++) { float z0 = 1 - (float)i / STEPS, z1 = 1 - (float)(i + 1) / STEPS, a[D], q[D], t = 1 - z0 * __builtin_sqrtf(z0), h = 1 - z1 * __builtin_sqrtf(z1) - t;  // shorter steps near the end
      velocity(&ema, s, t, a); for (int c = 0; c < D; c++) q[c] = s[c] + a[c] * h * .5f; velocity(&ema, q, t + h * .5f, a); for (int c = 0; c < D; c++) s[c] += a[c] * h; for (int c = 0; c < D; c++) p[(i + 1) * D + c] = s[c]; } }
}
