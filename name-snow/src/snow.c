// Snow crystal growth after Gravner and Griffeath (2008): vapour spreads over a hexagonal grid, freezes onto the edge, melts back a little.
// A snowflake is the same twelve times over, so only one twelfth is worked out. Neighbours across the fold read their mirror image.
// d: vapour, b: water on the edge that has not settled, c: ice, a: 1 where the crystal is.
#include <stdint.h>
#define RM 252
#define MAXC 18000
#define S 512
#ifdef __wasm__
#define EXPORT(n) __attribute__((export_name(#n)))
#else
#define EXPORT(n)
#endif
__attribute__((no_builtin)) void* memset(void* d, int v, unsigned long n) { uint8_t* p = d; while (n--) *p++ = v; return d; }
__attribute__((no_builtin)) void* memcpy(void* d, const void* s, unsigned long n) { uint8_t* p = d; const uint8_t* q = s; while (n--) *p++ = *q++; return d; }
static float a[MAXC], b[MAXC], c[MAXC], d[MAXC], e[MAXC]; static uint8_t near[MAXC], fresh[MAXC]; static uint16_t nb[MAXC][6], ring[RM + 3], norm[MAXC]; static int cells, R, steps, ready;
static uint16_t tx[S * S][3]; static float tw[S * S][3], out[S * S * 2];
// cells are numbered ring by ring; ring r holds j = 0 .. r/2
static int at(int i, int j) { while (i < 0 || j < 0) { const int t = -j; j = i + j; i = t; } if (j > i) { const int t = i; i = j; j = t; } const int r = i + j; return r > RM + 1 ? MAXC - 1 : ring[r] + j; }
static void prepare(void) {
  int k = 0; for (int r = 0; r <= RM + 1; r++) { ring[r] = k; k += r / 2 + 1; } ring[RM + 2] = k; cells = ring[RM + 1];
  for (int r = 0; r <= RM + 1; r++) for (int j = 0; j <= r / 2; j++) { const int i = r - j, q = ring[r] + j; norm[q] = r; const int D[6][2] = { { 1, 0 }, { -1, 0 }, { 0, 1 }, { 0, -1 }, { 1, -1 }, { -1, 1 } }; for (int n = 0; n < 6; n++) nb[q][n] = at(i + D[n][0], j + D[n][1]); }
  // every pixel of the picture lies in a triangle of three cells
  for (int y = 0; y < S; y++) for (int x = 0; x < S; x++) { const float X = (x + .5f - S / 2) * (2.f * RM / S), Y = (y + .5f - S / 2) * (2.f * RM / S), j = Y * 1.15470054f, i = X - j * .5f; const int fi = (int)__builtin_floorf(i), fj = (int)__builtin_floorf(j); const float u = i - fi, v = j - fj; const int q = y * S + x; if (u + v < 1) { tx[q][0] = at(fi, fj); tx[q][1] = at(fi + 1, fj); tx[q][2] = at(fi, fj + 1); tw[q][0] = 1 - u - v; tw[q][1] = u; tw[q][2] = v; } else { tx[q][0] = at(fi + 1, fj + 1); tx[q][1] = at(fi + 1, fj); tx[q][2] = at(fi, fj + 1); tw[q][0] = u + v - 1; tw[q][1] = 1 - v; tw[q][2] = 1 - u; } }
  ready = 1;
}
EXPORT(outPtr) float* outPtr(void) { return out; }
EXPORT(radius) int radius(void) { return R; }
EXPORT(limit) int limit(void) { return RM; }
EXPORT(freeze) void freeze(int i) { a[i] = 1; near[i] = 0; d[i] = 0; for (int n = 0; n < 6; n++) near[nb[i][n]] = 1; if (norm[i] > R) R = norm[i]; }
EXPORT(seed) void seed(float vapour) { if (!ready) prepare(); for (int i = 0; i < MAXC; i++) { a[i] = b[i] = c[i] = 0; near[i] = 0; d[i] = vapour; } R = steps = 0; c[0] = 1; freeze(0); }
// grow until the crystal reaches radius `to`, or n steps have passed
EXPORT(grow) int grow(int n, int to, float beta, float alpha, float theta, float kappa, float mu, float gamma, float air) {
  int s = 0; for (; s < n && R < to; s++) {
    const int q = R + 70 < RM ? R + 70 : RM, m = ring[q + 1]; for (int i = m; i < ring[q + 2 > RM + 2 ? RM + 2 : q + 2]; i++) d[i] = air; d[MAXC - 1] = air; steps++;
    for (int i = 0; i < m; i++) { if (a[i]) { e[i] = 0; continue; } const uint16_t* k = nb[i]; const float o = d[i]; float v = d[k[0]] + d[k[1]] + d[k[2]] + d[k[3]] + d[k[4]] + d[k[5]]; if (near[i]) v += (a[k[0]] + a[k[1]] + a[k[2]] + a[k[3]] + a[k[4]] + a[k[5]]) * o; e[i] = (o + v) * (1.f / 7); }  // ice sends vapour back
    for (int i = 0; i < m; i++) { fresh[i] = 0; if (a[i]) continue; if (!near[i]) { d[i] = e[i]; continue; } const uint16_t* k = nb[i]; const float touch = a[k[0]] + a[k[1]] + a[k[2]] + a[k[3]] + a[k[4]] + a[k[5]]; b[i] += (1 - kappa) * e[i]; c[i] += kappa * e[i]; const float round = e[i] + e[k[0]] + e[k[1]] + e[k[2]] + e[k[3]] + e[k[4]] + e[k[5]];
      if (touch < 2.5f ? b[i] >= beta : touch < 3.5f ? b[i] >= 1 || (round < theta && b[i] >= alpha) : 1) { fresh[i] = 1; c[i] += b[i]; b[i] = 0; d[i] = 0; } else { d[i] = mu * b[i] + gamma * c[i]; b[i] *= 1 - mu; c[i] *= 1 - gamma; } }
    for (int i = 0; i < m; i++) if (fresh[i]) freeze(i);
  } return s;
}
EXPORT(show) void show(void) { for (int q = 0; q < S * S; q++) { float h = 0, k = 0; for (int t = 0; t < 3; t++) { const int i = tx[q][t]; const float u = tw[q][t] * a[i]; k += u; h += u * c[i]; } out[q * 2] = h; out[q * 2 + 1] = k; } }
