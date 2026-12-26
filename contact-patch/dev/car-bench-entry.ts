import { SAMPLES } from './car-samples'; import { CARS } from '../src/cars'; import { buildBody, carStats, dims } from '../src/render/cars';
export function run(ids: string[]) {
  const all = [...SAMPLES, ...CARS], list = ids.length ? all.filter(s => ids.includes(s.id) || ids.includes(s.body.style)) : all;
  for (const s of list) for (const l of [0, 1, 2] as const) { const T = (process as any).threadCpuUsage ?? process.cpuUsage, t = T.call(process), b = buildBody(dims(s, l)), u = T.call(process, t), ms = (u.user + u.system) / 1000, q = carStats(s, l); console.log(s.id.padEnd(12), 'lod', l, `${ms | 0} ms`, 'total', q.tris, 'draws', q.draws, '| paint', b.paint.tris, 'trim', b.trim.tris, 'inner', b.inner.tris, 'glass', b.glass.tris, 'head', b.head.tris); }
}
