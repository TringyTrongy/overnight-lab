import type { Built, Dim } from './common';
import { hatch } from './styles/hatch';
import { coupe } from './styles/coupe';
import { mid } from './styles/mid';
import { ev } from './styles/ev';
import { muscle } from './styles/muscle';
import { roadster } from './styles/roadster';
import { proto } from './styles/proto';
import { formula } from './styles/formula';
/** Turns dimensions into finished surfaces and parts for one level of detail. */
export function buildBody(d: Dim): Built {
  const s = d.spec, m = s.frontWeight < 0.47; // engine behind the driver?
  switch (s.body.style) { case 'hatch': return hatch(d); case 'ev': return ev(d); case 'roadster': return roadster(d); case 'coupe': return s.year < 1985 ? muscle(d) : m ? mid(d) : coupe(d); case 'gt': return m ? mid(d, true) : coupe(d, true); case 'proto': return proto(d); case 'formula': return formula(d); default: return hatch(d); }
}
