// The auto itself, built from simple shapes. Nose towards +x, floor at y = 0, one unit is a metre.
import * as T from '../vendor/three.js';

const paint = (color, more) => new T.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.05, ...more });
export function rickshaw(board) {
  const car = new T.Group(), body = new T.Group(); car.add(body);
  const green = paint('#0f7a3e'), yellow = paint('#ffc61a', { roughness: 0.6 }), dark = paint('#16181c', { roughness: 0.8 }), black = paint('#0c0d0f', { roughness: 0.9 }), chrome = paint('#dfe4ea', { metalness: 0.9, roughness: 0.25 }), seat = paint('#8d1f2d', { roughness: 0.75 }), glass = new T.MeshStandardMaterial({ color: '#9fc4cf', roughness: 0.1, transparent: true, opacity: 0.28 });
  const add = (g, m, x, y, z, to = body) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; to.add(o); return o; }, box = (a, b, c) => new T.BoxGeometry(a, b, c);
  const slab = (pts, wide, m, z = 0) => { const s = new T.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); const g = new T.ExtrudeGeometry(s, { depth: wide - 0.08, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2 }); g.translate(0, 0, -(wide - 0.08) / 2); return add(g, m, 0, 0, z); };
  // tub: a rounded nose, a low floor to step in over, and a box behind for the engine
  slab([[1.28, 0.34], [1.36, 0.6], [1.28, 0.92], [1.1, 1.06], [0.98, 1.06], [0.86, 0.5], [0.78, 0.34]], 0.92, green); // nose
  add(box(2.1, 0.1, 1.18), dark, -0.05, 0.36, 0); slab([[-0.62, 0.34], [-0.62, 0.86], [-1.28, 0.86], [-1.34, 0.74], [-1.34, 0.34]], 1.3, green);
  for (const k of [-1, 1]) { add(box(0.9, 0.46, 0.05), green, -0.28, 0.6, k * 0.63).rotation.z = 0; add(box(1.5, 0.05, 0.06), yellow, -0.55, 0.88, k * 0.645); }
  add(box(0.5, 0.14, 1.1), seat, -0.62, 0.86, 0); add(box(0.12, 0.6, 1.1), seat, -0.95, 1.14, 0).rotation.z = 0.12; add(box(0.42, 0.14, 0.5), seat, 0.12, 0.78, 0);
  // hood: a soft yellow top on thin posts
  slab([[0.86, 1.72], [0.78, 1.8], [0.3, 1.88], [-0.7, 1.88], [-1.18, 1.78], [-1.3, 1.6], [-1.3, 0.92], [-1.24, 0.92], [-1.2, 1.56], [-1.1, 1.68], [0.8, 1.68]], 1.3, yellow);
  for (const k of [-1, 1]) { const p = add(new T.CylinderGeometry(0.025, 0.025, 0.78, 6), dark, 0.95, 1.36, k * 0.46); p.rotation.z = 0.2; add(new T.CylinderGeometry(0.025, 0.025, 0.86, 6), dark, -0.32, 1.28, k * 0.6); slab([[-0.6, 0.9], [-0.6, 1.0], [-0.86, 1.68], [-1.24, 1.66], [-1.28, 0.9]], 0.05 + 0.05, yellow, k * 0.6); }
  add(box(0.02, 0.62, 0.84), glass, 0.98, 1.38, 0).rotation.z = 0.2; add(box(0.06, 0.03, 0.92), dark, 1.04, 1.08, 0);
  // back panel, painted. The number on it is how many bends are behind you.
  const back = add(new T.PlaneGeometry(1.2, 0.78), new T.MeshStandardMaterial({ map: board, roughness: 0.6, emissive: '#ffffff', emissiveMap: board, emissiveIntensity: 0.12 }), -1.375, 1.3, 0); back.rotation.y = -Math.PI / 2; add(box(0.05, 0.9, 1.26), yellow, -1.33, 1.28, 0);
  const lamp = new T.MeshStandardMaterial({ color: '#ff2a1a', emissive: '#ff1a0a', emissiveIntensity: 0.7 }), blink = new T.MeshStandardMaterial({ color: '#ff9a1a', emissive: '#ff8a00', emissiveIntensity: 0.25 }), beam = new T.MeshStandardMaterial({ color: '#fff6d8', emissive: '#fff0b8', emissiveIntensity: 2 });
  for (const k of [-1, 1]) { add(box(0.04, 0.12, 0.16), lamp, -1.39, 0.66, k * 0.5); add(box(0.04, 0.08, 0.1), blink, -1.39, 0.52, k * 0.5); }
  add(box(0.03, 0.13, 0.42), paint('#ffd84a'), -1.39, 0.56, 0); add(box(0.1, 0.07, 1.2), chrome, -1.38, 0.38, 0); const eye = add(new T.SphereGeometry(0.12, 16, 12), beam, 1.35, 0.76, 0); eye.scale.x = 0.5; add(new T.TorusGeometry(0.13, 0.025, 8, 20), chrome, 1.38, 0.76, 0).rotation.y = Math.PI / 2;
  // people: the driver, and two passengers who lean the other way when it tips
  const skin = paint('#7a4a2b', { roughness: 0.8 }), hair = paint('#15100d', { roughness: 0.9 }), riders = [];
  for (const [x, z, y, shirt] of [[0.1, 0, 0.86, '#b58a45'], [-0.66, 0.29, 0.94, '#e23b7a'], [-0.66, -0.29, 0.94, '#3a6fd8']]) { const p = new T.Group(); p.position.set(x, y, z); body.add(p); const chest = add(new T.CylinderGeometry(0.13, 0.17, 0.44, 10), paint(shirt, { roughness: 0.85 }), 0, 0.24, 0, p); chest.scale.z = 1.25; add(new T.SphereGeometry(0.115, 14, 10), skin, 0.02, 0.59, 0, p); const h = add(new T.SphereGeometry(0.122, 14, 10), hair, -0.02, 0.625, 0, p); h.scale.y = 0.85; riders.push(p); }
  // wheels: the front one turns with the bars
  const tyre = new T.CylinderGeometry(0.23, 0.23, 0.13, 20).rotateX(Math.PI / 2), hub = new T.CylinderGeometry(0.12, 0.12, 0.14, 14).rotateX(Math.PI / 2), wheels = [], fork = new T.Group(); fork.position.set(1.0, 0.23, 0); car.add(fork);
  const wheel = (x, y, z, to) => { const w = new T.Group(); w.position.set(x, y, z); add(tyre, black, 0, 0, 0, w); add(hub, chrome, 0, 0, 0, w); add(box(0.05, 0.2, 0.145), dark, 0, 0, 0, w); to.add(w); wheels.push(w); return w; };
  wheel(0, 0, 0, fork); add(box(0.5, 0.05, 0.22), green, 0, 0.27, 0, fork); for (const k of [-1, 1]) wheel(-1.0, 0.23, k * 0.62, car);
  const bars = add(new T.CylinderGeometry(0.02, 0.02, 0.62, 8), dark, 0.62, 1.1, 0); bars.rotation.x = Math.PI / 2;
  return { car, body, wheels, fork, bars, riders, lamp, blink, eye };
}
