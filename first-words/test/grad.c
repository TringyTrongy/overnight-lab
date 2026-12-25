// Compares the hand-written gradients with finite differences. clang -O2 test/grad.c -lm -o /tmp/grad && /tmp/grad
#define CHECK
#include "../src/lm.c"
#include <stdio.h>
#include <math.h>
int main(void) {
  for (int i = 0; i < 5000; i++) text[i] = (i * 7 + i / 11 + (i % 13) * 3) % 30; setText(5000, 30); init(5); for (int i = 0; i < 20; i++) train(1e-3f); static float G[NP]; const uint32_t keep = rs; train(0); memcpy(G, &g, sizeof G); float* p = netPtr(); double top = 0, sum = 0; int n = 0;
  for (unsigned k = 1; k < NP; k += NP / 60) { const float w = p[k]; if (fabsf(G[k]) < 2e-4f) continue; p[k] = w + 1e-2f; rs = keep; const double a = train(0); p[k] = w - 1e-2f; rs = keep; const double b = train(0); p[k] = w; const double f = (a - b) / 2e-2, e = fabs(f - G[k]) / (fabs(f) + fabs(G[k])); if (e > top) top = e; sum += e; n++; }
  printf("%d gradients checked, off by %.3f%% on average, %.2f%% at worst\n", n, 100 * sum / n, 100 * top); return !(n > 12 && sum / n < .02);
}
