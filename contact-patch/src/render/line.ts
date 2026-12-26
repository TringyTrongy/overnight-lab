import * as THREE from 'three';
import { clamp01, mod, type V3 } from '../core/math';
import type { TrackModel } from '../track/model';
import { Snap } from '../core/types';
import type { FrameInput, RenderContext, ScenePart } from './types';

const STEP = 2.5, N = 150, W = 0.34;
/** The racing line, painted on the road ahead of the car: cold blue = accelerate, green = hold, yellow to red = brake, by how fast the car is really going. */
export function createLine(track: TrackModel): ScenePart {
  const group = new THREE.Group(); group.name = 'line'; const pos = new Float32Array(N * 6), col = new Float32Array(N * 8), uv = new Float32Array(N * 4), idx = new Uint16Array((N - 1) * 6), g = new THREE.BufferGeometry();
  for (let i = 0; i + 1 < N; i++) idx.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2], i * 6);
  const P = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage), C = new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage), U = new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', P); g.setAttribute('aCol', C); g.setAttribute('aUv', U); g.setIndex(new THREE.BufferAttribute(idx, 1));
  const uf = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uK: { value: 1 } };
  const m = new THREE.ShaderMaterial({ name: 'cp-line', transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, uniforms: uf, vertexShader: '#include <common>\n#include <fog_pars_vertex>\nattribute vec4 aCol; attribute vec2 aUv; varying vec4 vC; varying vec2 vU;\nvoid main() { vC = aCol; vU = aUv; vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 ); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
    fragmentShader: '#include <common>\n#include <fog_pars_fragment>\nuniform float uK; varying vec4 vC; varying vec2 vU;\nvoid main() { float e = 1.0 - smoothstep( 0.62, 1.0, abs( vU.x ) ), f = fract( vU.y ), w = fwidth( vU.y ), a = smoothstep( 0.0, 0.08 + w, f - 0.12 * abs( vU.x ) ) * ( 1.0 - smoothstep( 0.60, 0.68 + w, f - 0.12 * abs( vU.x ) ) ); a = mix( a, 0.6, smoothstep( 0.25, 0.8, w ) ); gl_FragColor = vec4( vC.rgb * uK, vC.a * e * a );\n#include <fog_fragment>\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.visible = false; group.add(mesh);
  const p: V3 = { x: 0, y: 0, z: 0 }, S = [0x2f7fd6, 0x35b56a, 0xf0c23a, 0xe0382b].map(h => new THREE.Color().setHex(h, THREE.SRGBColorSpace)), c = new THREE.Color();
  return {
    group,
    update(f: FrameInput, ctx: RenderContext) {
      const L = f.line, at = f.focus * Snap.SIZE; if (!L || !L.lat.length || f.focus >= f.carCount || f.camera === 'tv') { mesh.visible = false; return; }
      const s0 = f.snaps[at + Snap.S], v0 = Math.hypot(f.snaps[at + Snap.VX], f.snaps[at + Snap.VZ]), n = L.lat.length, get = (a: Float32Array, s: number) => { const q = mod(s, n * L.ds) / L.ds, i = Math.floor(q) % n; return a[i] + (a[(i + 1) % n] - a[i]) * (q - Math.floor(q)); }, start = Math.ceil((s0 + 4) / STEP) * STEP; let any = false;
      for (let i = 0; i < N; i++) {
        const s = start + i * STEP, l = get(L.lat, s), dist = s - s0; 
        for (let k = 0; k < 2; k++) { const e = k ? W : -W, o = (i * 2 + k) * 3; track.pointAt(s, l + e, p); pos[o] = p.x; pos[o + 1] = p.y + 0.018; pos[o + 2] = p.z; uv[(i * 2 + k) * 2] = k ? 1 : -1; uv[(i * 2 + k) * 2 + 1] = s / STEP; }
        // Braking need: the deceleration that would be required to reach the line's speed by then
        const v = get(L.speed, s), need = Math.max(0, (v0 * v0 - v * v) / (2 * Math.max(6, dist))), slope = (get(L.speed, s + 6) - get(L.speed, s - 6)) / 12, brake = Math.max(clamp01(need / 9), slope < -0.03 && v0 > v * 0.93 ? clamp01(-slope * v / 11) * 0.8 : 0), q = brake > 0.04 ? 1 + brake * 2 : clamp01(1 - slope * v * 0.16), j = Math.min(2, Math.floor(q)); c.copy(S[j]).lerp(S[j + 1], q - j);
        const show = L.mode === 'full' ? 1 : Math.max(clamp01(brake * 4), Math.abs(track.interp(track.curvature, s)) > 0.004 ? 1 : 0), a = 0.62 * show * clamp01((dist - 3) / 8) * clamp01((N * STEP - dist) / 90); if (a > 0.01) any = true; for (let k = 0; k < 2; k++) { const o = (i * 2 + k) * 4; col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b; col[o + 3] = a; }
      }
      mesh.visible = any; P.needsUpdate = C.needsUpdate = U.needsUpdate = true; uf.uK.value = 0.9 / Math.max(0.6, (ctx as any).exposure ?? 1);
    },
    dispose() { g.dispose(); m.dispose(); group.removeFromParent(); },
  };
}
