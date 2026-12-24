// Runs the trained cell network in WebAssembly SIMD. Mirrors train/trainer.cpp's forward pass exactly:
// a random half of the living neighbourhood senses its six neighbours, runs an 80-96-16 network, updates itself.
#include <wasm_simd128.h>
#include <stdint.h>
__attribute__((no_builtin)) void* memset(void* d, int v, unsigned long n) { uint8_t* p = d; while (n--) *p++ = v; return d; }
#define C 16
#define P 80
#define H 96
#define MAXN 60000
#define ALIVE 0.1f
#define V4(p) wasm_v128_load(p)
#define EXPORT(n) __attribute__((export_name(#n)))

static float net[P * H + H + H * C] __attribute__((aligned(16)));
static float s[MAXN * C] __attribute__((aligned(16))), nx[MAXN * C] __attribute__((aligned(16)));
static uint8_t a[MAXN], pre[MAXN], post[MAXN], inner[MAXN], heat[MAXN];
static int idx[MAXN], X, Y, Z, N;
static uint32_t rs = 2463534242u;
static uint32_t rnd(void) { rs ^= rs << 13; rs ^= rs >> 17; rs ^= rs << 5; return rs; }

EXPORT(netPtr) float* netPtr(void) { return net; }
EXPORT(statePtr) float* statePtr(void) { return s; }
EXPORT(heatPtr) uint8_t* heatPtr(void) { return heat; }
EXPORT(init) void init(int x, int y, int z, uint32_t seed) {
  X = x; Y = y; Z = z; N = x * y * z; rs = seed | 1;
  for (int i = 0; i < N; i++) { int cx = i % X, cy = i / X % Y, cz = i / (X * Y); inner[i] = cx && cy && cz && cx < X - 1 && cy < Y - 1 && cz < Z - 1; a[i] = heat[i] = 0; }
  for (int i = 0; i < N * C; i++) s[i] = 0;
}
EXPORT(seed) void seed(int i) { for (int c = 3; c < C; c++) s[i * C + c] = 1; a[i] = 1; }
EXPORT(kill) void kill(int i) { for (int c = 0; c < C; c++) s[i * C + c] = 0; a[i] = 0; heat[i] = 0; }

static void dilate(const uint8_t* in, uint8_t* out) {
  int sy = X, sz = X * Y;
  for (int i = sz; i < N - sz; i++) out[i] = inner[i] & (in[i] | in[i - 1] | in[i + 1] | in[i - sy] | in[i + sy] | in[i - sz] | in[i + sz]);
}

EXPORT(step) int step(void) {
  int sy = X * C, sz = X * Y * C, m = 0, nb = 0, alive = 0; uint32_t bits = 0;
  dilate(a, pre);
  for (int i = 0; i < N; i++) {
    heat[i] -= heat[i] >> 3;
    if (pre[i]) { if (!nb) { bits = rnd(); nb = 32; } if (bits & 1) idx[m++] = i; bits >>= 1; nb--; }
  }
  const v128_t half = wasm_f32x4_splat(.5f), sixth = wasm_f32x4_splat(1.f / 6), zero = wasm_f32x4_splat(0);
  const float *w1 = net, *b1 = net + P * H, *w2 = net + P * H + H;
  for (int k = 0; k < m; k++) {
    const float* c = s + idx[k] * C; float in[P] __attribute__((aligned(16))), h[H] __attribute__((aligned(16)));
    for (int j = 0; j < C; j += 4) {
      v128_t q = V4(c + j), xm = V4(c + j - C), xp = V4(c + j + C), ym = V4(c + j - sy), yp = V4(c + j + sy), zm = V4(c + j - sz), zp = V4(c + j + sz);
      wasm_v128_store(in + j, q);
      wasm_v128_store(in + C + j, wasm_f32x4_mul(wasm_f32x4_sub(xp, xm), half));
      wasm_v128_store(in + 2 * C + j, wasm_f32x4_mul(wasm_f32x4_sub(yp, ym), half));
      wasm_v128_store(in + 3 * C + j, wasm_f32x4_mul(wasm_f32x4_sub(zp, zm), half));
      v128_t sum = wasm_f32x4_add(wasm_f32x4_add(wasm_f32x4_add(xm, xp), wasm_f32x4_add(ym, yp)), wasm_f32x4_add(zm, zp));
      wasm_v128_store(in + 4 * C + j, wasm_f32x4_sub(wasm_f32x4_mul(sum, sixth), q));
    }
    for (int j = 0; j < H; j += 16) {  // sixteen hidden units at a time keeps the sums in registers
      v128_t a0 = V4(b1 + j), a1 = V4(b1 + j + 4), a2 = V4(b1 + j + 8), a3 = V4(b1 + j + 12); const float* w = w1 + j;
      for (int i = 0; i < P; i++, w += H) { v128_t x = wasm_f32x4_splat(in[i]);
        a0 = wasm_f32x4_add(a0, wasm_f32x4_mul(x, V4(w))); a1 = wasm_f32x4_add(a1, wasm_f32x4_mul(x, V4(w + 4)));
        a2 = wasm_f32x4_add(a2, wasm_f32x4_mul(x, V4(w + 8))); a3 = wasm_f32x4_add(a3, wasm_f32x4_mul(x, V4(w + 12))); }
      wasm_v128_store(h + j, wasm_f32x4_pmax(zero, a0)); wasm_v128_store(h + j + 4, wasm_f32x4_pmax(zero, a1));
      wasm_v128_store(h + j + 8, wasm_f32x4_pmax(zero, a2)); wasm_v128_store(h + j + 12, wasm_f32x4_pmax(zero, a3));
    }
    v128_t d0 = zero, d1 = zero, d2 = zero, d3 = zero;
    for (int i = 0; i < H; i++) if (h[i] > 0) { v128_t x = wasm_f32x4_splat(h[i]); const float* w = w2 + i * C;
      d0 = wasm_f32x4_add(d0, wasm_f32x4_mul(x, V4(w))); d1 = wasm_f32x4_add(d1, wasm_f32x4_mul(x, V4(w + 4)));
      d2 = wasm_f32x4_add(d2, wasm_f32x4_mul(x, V4(w + 8))); d3 = wasm_f32x4_add(d3, wasm_f32x4_mul(x, V4(w + 12))); }
    float* o = nx + k * C;
    wasm_v128_store(o, wasm_f32x4_add(V4(c), d0)); wasm_v128_store(o + 4, wasm_f32x4_add(V4(c + 4), d1));
    wasm_v128_store(o + 8, wasm_f32x4_add(V4(c + 8), d2)); wasm_v128_store(o + 12, wasm_f32x4_add(V4(c + 12), d3));
    v128_t e = wasm_f32x4_add(wasm_f32x4_add(wasm_f32x4_abs(d0), wasm_f32x4_abs(d1)), wasm_f32x4_add(wasm_f32x4_abs(d2), wasm_f32x4_abs(d3)));
    float act = (wasm_f32x4_extract_lane(e, 0) + wasm_f32x4_extract_lane(e, 1) + wasm_f32x4_extract_lane(e, 2) + wasm_f32x4_extract_lane(e, 3)) * 60;
    int q = act > 255 ? 255 : (int)act; if (q > heat[idx[k]]) heat[idx[k]] = q;
  }
  for (int k = 0; k < m; k++) {
    float *c = s + idx[k] * C, *o = nx + k * C; for (int j = 0; j < C; j += 4) wasm_v128_store(c + j, V4(o + j));
    a[idx[k]] = c[3] > ALIVE;
  }
  dilate(a, post);
  for (int i = 0; i < N; i++) if (pre[i]) { if (!post[i]) kill(i); else alive += a[i]; }
  return alive;
}
