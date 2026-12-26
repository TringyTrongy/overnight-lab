// Lets plain Node load the TypeScript sources, whose imports have no file extension.
import { registerHooks } from 'node:module';
registerHooks({ resolve(spec, ctx, next) { if (/^\.{1,2}\//.test(spec) && !/\.(ts|mjs|js|json)$/.test(spec)) { try { return next(spec + '.ts', ctx); } catch {} } return next(spec, ctx); } });
