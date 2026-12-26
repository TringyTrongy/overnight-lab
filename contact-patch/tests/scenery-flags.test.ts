import { expect, test } from 'vitest';
import type * as THREE from 'three';
import { Snap, type SimEvent } from '../src/core/types';
import { TrackModel } from '../src/track/model';
import { planScenery } from '../src/render/scenery/plan';
import { createFlags } from '../src/render/scenery/extras';
import { makeUniforms } from '../src/render/scenery/materials';
import { testOval } from './fixtures';

test('marshal posts answer flag events in their own sector and put the flag away again', () => {
  const plan = planScenery(new TrackModel(testOval())), flags = createFlags(plan, makeUniforms()), B = ((flags.object as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).getAttribute('iB'), posts = plan.flags.map((f, i) => ({ f, i })).filter(q => q.f.marshal);
  const shown = () => posts.filter(q => B.getX(q.i) > 0).map(q => q.i), at = (time: number, events: SimEvent[] = []) => flags.update({ time, events, snaps: new Float32Array(Snap.SIZE), carCount: 1 } as any);
  at(0); expect(shown()).toEqual([]);
  const sec = posts[0].f.sector; at(1, [{ type: 'flag', flag: 'yellow', car: null, sector: sec }]); expect(shown()).toEqual(posts.filter(q => q.f.sector === sec).map(q => q.i));
  at(2, [{ type: 'flag', flag: 'green', car: null, sector: sec }]); expect(shown().length).toBeGreaterThan(0); at(7); expect(shown()).toEqual([]);
  at(8, [{ type: 'flag', flag: 'blue', car: 0, sector: null }]); expect(shown().length).toBeGreaterThan(0); expect(shown().length).toBeLessThan(posts.length); at(20); expect(shown()).toEqual([]);
  flags.dispose();
});
