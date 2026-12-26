// Lets plain Node run the TypeScript sources headless: node --import ./tools/drive-ts.mjs script.mjs
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
registerHooks({
  resolve(spec, ctx, next) {
    if (/^\.{1,2}\//.test(spec) && !/\.(ts|js|mjs|mts|json)$/.test(spec) && ctx.parentURL) {
      for (const tail of ['.ts', '/index.ts']) { const u = new URL(spec + tail, ctx.parentURL); if (existsSync(fileURLToPath(u))) return next(u.href, ctx); }
    }
    return next(spec, ctx);
  },
});
