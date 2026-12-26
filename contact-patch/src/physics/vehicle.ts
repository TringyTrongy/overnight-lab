// The car: a rigid body on four sprung wheels, each with its own vertical motion and spin. Equations and choices: docs/physics-vehicle.md
// Everything inside step() is worked out in BODY axes (X forward, Y up, Z right) and turned to the world at the end.
import { clamp, clamp01, DEG, G, integrateQuat, quat, rotate, v3, type Quat, type V3 } from '../core/math';
import { FL, makeControls, Surface, type Assists, type CarSetup, type CarSpec, type CarState, type DriverControls, type Environment, type GroundSample, type RacingLine, type WheelState } from '../core/types';
import { makeGroundSample, type TrackModel } from '../track/model';
import { applySetup, clampSetup, type PhysicalSetup } from '../cars/setup';
import { Aero, airDensity } from './aero';
import { aidLevel, DriverAids, wantedYaw } from './assists';
import { brakeFade, brakeHeat } from './brakes';
import { Drivetrain } from './drivetrain';
import { SteerHelp } from './steer-help';
import { Axle } from './suspension';
import { makeTyreInput, makeTyreOutput, peakSlipAngle, Tyre, understeerGradient, type TyreInput, type TyreOutput } from './tyre';

const CASTER = 6.5 * DEG, SCRUB = 0.012;            // rad, m
const SLOW = 10;                                    // heat, fuel and damage run every SLOW steps
const RACK_SPEED = 1100 * DEG;                      // fastest steering wheel speed the rack follows, rad/s
const FLOOR_MU = 0.35;
const PATCH = 0.07, TWIST = 0.06, SCUFF = 0.03;       // half the contact length m, twist where the patch slips round rad, arm of its friction m (power steering takes some)

const makeWheel = (): WheelState => ({ travel: 0, travelVel: 0, omega: 0, spin: 0, steer: 0, camber: 0, load: 0, fx: 0, fy: 0, mz: 0, slipRatio: 0, slipAngle: 0, slip: 0, slideSpeed: 0, tempIn: 20, tempMid: 20, tempOut: 20, tempCore: 20, pressure: 0, wear: 0, brakeTemp: 20, contact: false, surface: Surface.Asphalt, cx: 0, cy: 0, cz: 0 });
export const makeCarState = (): CarState => ({
  pos: v3(), quat: quat(), vel: v3(), angVel: v3(), wheels: [makeWheel(), makeWheel(), makeWheel(), makeWheel()],
  speed: 0, gLong: 0, gLat: 0, gVert: 1, rpm: 0, gear: 0, shifting: false, limiter: false, throttle: 0, brake: 0, clutch: 0, steer: 0, handbrake: 0,
  absActive: false, tcActive: false, scActive: false, fuel: 0, boost: 0, damage: { front: 0, rear: 0, left: 0, right: 0, aero: 0, engine: 0, suspension: 0 },
  steerTorque: 0, s: 0, lat: 0, downforce: 0, drag: 0, draft: 0,
});

export class Vehicle {
  readonly spec: CarSpec; readonly setup: CarSetup; readonly state: CarState; readonly controls: DriverControls; assists: Assists;
  /** The setup in physical units. */
  readonly phys: PhysicalSetup;
  readonly drivetrain: Drivetrain;
  readonly tyres: Tyre[] = [];
  /** Raw tyre outputs of the last step, wheel order. muX and muY are the grip available right now. */
  readonly tyreOut: TyreOutput[] = [makeTyreOutput(), makeTyreOutput(), makeTyreOutput(), makeTyreOutput()];
  // ── inputs the world may set before each step
  /** Slipstream multipliers for drag and downforce, 1 = clean air. */
  draftDrag = 1; draftFront = 1; draftRear = 1;
  /** Pit limiter: speed in m/s the engine will not push past, or null. */
  speedLimit: number | null = null;
  /** The line assists.steerHelp leans toward. Without one it follows the middle of the road. */
  guide: RacingLine | null = null;
  // ── outputs beyond CarState
  /** Total mass, kg, and height of the CG above flat ground at rest, m. */
  mass = 0; cgHeight = 0;
  /** Floor or body touching the ground this step: total force N, sliding speed m/s, impact speed m/s, and where (world). */
  readonly floor = { force: 0, slide: 0, impact: 0, x: 0, y: 0, z: 0 };
  /** Ride heights at the axles, m. */
  rideFront = 0; rideRear = 0;
  /** One-step flags. */
  shifted = false; shiftRefused = false;
  /** How often the solver had to recover from a non-finite state. Stays 0. */
  faults = 0;

  private readonly aids = new DriverAids(); private readonly aero: Aero;
  private readonly front = new Axle(); private readonly rear = new Axle();
  private readonly inp: TyreInput[] = [makeTyreInput(), makeTyreInput(), makeTyreInput(), makeTyreInput()];
  private readonly gs: GroundSample = makeGroundSample(); private readonly hint = new Int32Array(4).fill(-1); private bodyHint = -1; private readonly tc = { s: 0, lat: 0 };
  // Per wheel scratch and constants
  private readonly omega = new Float64Array(4); private readonly inv = new Float64Array(4); private readonly wt = new Float64Array(4); private readonly bt = new Float64Array(4);
  private readonly wx = new Float64Array(4); private readonly wy = new Float64Array(4); private readonly wz = new Float64Array(4); private readonly mu: Float64Array;
  private readonly kz: Float64Array; private readonly cz: Float64Array; private readonly rad: Float64Array; private readonly iw: Float64Array;
  private readonly up = new Float64Array(4); private readonly dw = new Float64Array(4);        // unsprung acceleration terms, spin acceleration
  private readonly gnx = new Float64Array(4); private readonly gny = new Float64Array(4); private readonly gnz = new Float64Array(4); private readonly gd = new Float64Array(4);
  private readonly brakeMax = new Float64Array(4); private readonly fade = new Float64Array(4).fill(1); private readonly bWork = new Float64Array(4); private readonly toe = new Float64Array(4); private readonly bent = new Float64Array(4);
  private readonly cam: Float64Array; private readonly gain: Float64Array;
  private sprung = 0; private lump = 0; private ix = 0; private iy = 0; private iz = 0; private hz = 0; private fuel0 = 0;
  /** Slip angle where the rear tyres grip best, rad. */
  private readonly peakRear: number; private readonly peakFront: number; private readonly under: number;
  private rack = 0; private tick = 0; private rho = 1.2; private readonly steerScale: number; private steerLp = 0; private air = 20;
  private readonly tankX: number; private readonly tankY: number; private readonly lastPos = v3(); private readonly tmp = v3();
  private readonly fx0: number; private readonly rx0: number;

  constructor(spec: CarSpec, setup: CarSetup, assists: Assists) {
    this.spec = spec; this.setup = clampSetup(spec, setup); this.assists = assists; this.state = makeCarState(); this.controls = makeControls();
    const p = (this.phys = applySetup(spec, this.setup)), tf = spec.tyres.front, tr = spec.tyres.rear, S = spec.suspension;
    this.drivetrain = new Drivetrain(spec, p); this.aero = new Aero(spec); this.aero.cd = p.cd; this.aero.clF = p.clFront; this.aero.clR = p.clRear;
    this.kz = Float64Array.of(tf.verticalRate, tf.verticalRate, tr.verticalRate, tr.verticalRate); this.cz = Float64Array.of(tf.verticalDamping, tf.verticalDamping, tr.verticalDamping, tr.verticalDamping);
    this.rad = Float64Array.of(tf.radius, tf.radius, tr.radius, tr.radius); this.mu = Float64Array.of(tf.mass, tf.mass, tr.mass, tr.mass);
    // Half shafts, hubs and the gearbox's output side turn with the driven wheels
    const fd = spec.drive !== 'RWD' ? 1.08 : 1, rd = spec.drive !== 'FWD' ? 1.08 : 1; this.iw = Float64Array.of(tf.inertia * fd, tf.inertia * fd, tr.inertia * rd, tr.inertia * rd);
    this.cam = Float64Array.of(p.camberFront, p.camberFront, p.camberRear, p.camberRear); this.gain = Float64Array.of(S.front.camberGain, S.front.camberGain, S.rear.camberGain, S.rear.camberGain);
    this.front.set(S.front, p.springFront, p.bumpFront, p.reboundFront, p.arbFront, p.rideFront, spec.trackFront); this.rear.set(S.rear, p.springRear, p.bumpRear, p.reboundRear, p.arbRear, p.rideRear, spec.trackRear);
    this.fx0 = (1 - spec.frontWeight) * spec.wheelbase; this.rx0 = -spec.frontWeight * spec.wheelbase;
    this.tankX = this.rx0 * 0.12; this.tankY = -(spec.cgHeight - Math.min(spec.cgHeight, 0.32)); // the tank sits low, a little behind the middle
    this.toe.set([p.toeFront, p.toeFront, p.toeRear, p.toeRear]);
    for (let i = 0; i < 4; i++) this.tyres.push(new Tyre(i < 2 ? tf : tr, p.compound, i % 2 === 0 ? -1 : 1));
    this.setMass(p.fuel, true);
    // Anti-dive as jacking: the share of the longitudinal load transfer that goes through the links instead of the springs
    const hL = this.cgHeight / spec.wheelbase, bias = clamp(p.brakeBias, 0.35, 0.95);
    this.front.jackBrake = (-S.front.antiDive * hL) / bias; this.front.jackDrive = -S.front.antiDive * hL * 0.4; this.rear.jackBrake = S.rear.antiDive * hL; this.rear.jackDrive = S.rear.antiDive * hL;
    this.peakRear = peakSlipAngle(tr); this.peakFront = peakSlipAngle(tf); this.under = understeerGradient(spec); this.steerScale = steeringScale(spec, this.mass);
    this.reset();
  }

  /** Fresh tyres, full tank as in the setup, no damage. `tyreTemp` defaults to the state after a warm-up lap. */
  reset(tyreTemp?: number): void {
    const d = this.state.damage; d.front = d.rear = d.left = d.right = d.aero = d.engine = d.suspension = 0;
    this.setMass(this.phys.fuel, true); this.fitTyres(tyreTemp); for (const w of this.state.wheels) w.brakeTemp = this.spec.brakes.optimalTemp * 0.55; this.fade.fill(1); this.applyDamage();
  }
  /** New tyres of the current compound. */
  fitTyres(temp?: number): void {
    for (let i = 0; i < 4; i++) { const t = this.tyres[i]; t.reset(temp ?? t.optimalTemp - 6, i < 2 ? this.phys.pressureFront : this.phys.pressureRear); this.copyTyre(i); }
  }
  /** Pit stop: any of fuel (kg in the tank afterwards) and tyres (compound). Repairs are the world's business: change state.damage. Allocates, never call per step. */
  service(o: { fuel?: number; compound?: CarSetup['compound'] }): void {
    if (o.fuel !== undefined) this.setMass(clamp(o.fuel, 0, this.spec.fuelCapacity), false);
    if (o.compound && this.spec.tyres.compounds.includes(o.compound)) {
      this.setup.compound = this.phys.compound = o.compound; for (let i = 0; i < 4; i++) this.tyres[i] = new Tyre(i < 2 ? this.spec.tyres.front : this.spec.tyres.rear, o.compound, i % 2 === 0 ? -1 : 1);
      this.fitTyres();
    }
  }

  /** Mass, CG and inertia for a fuel load. The first call also sets the spring preload, so the car stands level with its starting fuel. */
  private setMass(fuel: number, level: boolean): void {
    const s = this.spec, ev = s.engine.kind === 'electric', mf = ev ? s.fuelCapacity : fuel, M = s.mass + mf, dx = (mf * this.tankX) / M, dy = (mf * this.tankY) / M; // a battery weighs the same full or empty
    this.state.fuel = fuel; this.fuel0 = fuel; this.mass = M; this.hz = 0;
    const mr = (s.mass * mf) / M, tx = this.tankX, ty = this.tankY, m = this.mu, X = this.wx, Z = this.wz;
    X[0] = X[1] = this.fx0 - dx; X[2] = X[3] = this.rx0 - dx; Z[0] = -s.trackFront / 2; Z[1] = s.trackFront / 2; Z[2] = -s.trackRear / 2; Z[3] = s.trackRear / 2;
    this.sprung = M - 2 * (m[0] + m[2]);
    this.lump = 2 * (m[0] * X[0] + m[2] * X[2]);
    // Total inertia with fuel, less the wheels' vertical share, which has its own equations
    let ux = 0, uz = 0; for (let i = 0; i < 4; i++) { ux += m[i] * Z[i] * Z[i]; uz += m[i] * X[i] * X[i]; }
    const Ix = s.inertia.x + mr * ty * ty, Iy = s.inertia.y + mr * tx * tx, Iz = s.inertia.z + mr * (tx * tx + ty * ty);
    this.ix = Math.max(0.45 * Ix, Ix - ux); this.iy = Iy; this.iz = Math.max(0.45 * Iz, Iz - uz);
    if (!level) return;
    const L = s.wheelbase, share = -X[2] / L, p = this.phys, h = s.cgHeight + dy; // CG height at the reference ride height
    const Nf = (M * G * share) / 2, Nr = (M * G * (1 - share)) / 2; this.front.preload = Nf - m[0] * G; this.rear.preload = Nr - m[2] * G;
    // Hub heights in the body with the wheels at static travel; rake from different ride heights is part of them
    this.wy[0] = this.wy[1] = -(h + p.rideFront) + this.rad[0] - Nf / this.kz[0]; this.wy[2] = this.wy[3] = -(h + p.rideRear) + this.rad[2] - Nr / this.kz[2];
    this.cgHeight = h + p.rideFront * share + p.rideRear * (1 - share); this.defl0[0] = Nf / this.kz[0]; this.defl0[1] = Nr / this.kz[2];
  }
  private readonly defl0 = [0, 0];

  /** Puts the car on the ground at `pos` facing along `quat`, settled on its springs. With speed (m/s) it is already rolling in the right gear. */
  place(track: TrackModel, pos: V3, q: Quat, speed = 0): void {
    const s = this.state, h = this.cgHeight, t = this.tmp; s.quat.x = q.x; s.quat.y = q.y; s.quat.z = q.z; s.quat.w = q.w;
    rotate(q, set(t, 0, 1, 0), t); s.pos.x = pos.x + t.x * h; s.pos.y = pos.y + t.y * h; s.pos.z = pos.z + t.z * h;
    set(s.vel, 0, 0, 0); set(s.angVel, 0, 0, 0); this.hint.fill(-1); this.bodyHint = -1; this.aids.reset(); this.help.reset(); this.rack = 0; this.steerLp = 0; this.rack0 = this.twist = 0;
    for (let i = 0; i < 4; i++) { const w = s.wheels[i]; w.travel = 0; w.travelVel = 0; w.omega = this.omega[i] = 0; w.spin = 0; this.dw[i] = this.bWork[i] = 0; this.tyres[i].settle(); Object.assign(this.tyreOut[i], makeTyreOutput()); } // nothing of the drive before is left
    this.drivetrain.reset(1, 0); s.downforce = s.drag = 0; s.absActive = s.tcActive = s.scActive = false; this.rideFront = this.rideRear = 0;
    // Let the springs find the real ground: only heave, roll and pitch may move, heavily damped
    this.settling = true; for (let k = 0; k < 400; k++) this.step(1 / 500, track, STILL); this.settling = false;
    s.gLong = s.gLat = 0; s.gVert = 1; this.tick = 0;
    for (let i = 0; i < 4; i++) { s.wheels[i].travelVel = 0; this.tyres[i].settle(); }
    set(s.angVel, 0, 0, 0); rotate(s.quat, set(t, speed, 0, 0), t); set(s.vel, t.x, t.y, t.z); s.speed = speed;
    let g = 1; if (speed > 0) { const D = this.drivetrain, n = this.spec.gearbox.ratios.length; while (g < n && (speed / this.rad[2]) * D.ratio(g) * (30 / Math.PI) > D.shiftUpRpm[g - 1] * 0.92) g++; } else if (speed < 0) g = -1;
    for (let i = 0; i < 4; i++) { this.omega[i] = s.wheels[i].omega = speed / this.rad[i]; } this.drivetrain.reset(g, speed / this.rad[2]); s.gear = g; s.rpm = this.drivetrain.rpm;
    s.throttle = s.brake = s.steer = s.clutch = s.handbrake = 0; s.boost = 0; s.steerTorque = 0;
  }
  private settling = false; private rack0 = 0; private twist = 0;

  /** Adds an impulse (N s, world) at a world point. */
  applyImpulse(px: number, py: number, pz: number, jx: number, jy: number, jz: number): void {
    const s = this.state, im = 1 / this.mass; if (!(Math.abs(jx) + Math.abs(jy) + Math.abs(jz) < 1e7)) return;
    s.vel.x += jx * im; s.vel.y += jy * im; s.vel.z += jz * im;
    const rx = px - s.pos.x, ry = py - s.pos.y, rz = pz - s.pos.z, q = s.quat, t = set(this.tmp, ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx);
    unrot(q, t); t.x /= this.ix; t.y /= this.iy; t.z /= this.iz; rotate(q, t, t); s.angVel.x += t.x; s.angVel.y += t.y; s.angVel.z += t.z;
  }
  /** 1 / effective mass at a world point along a unit direction: 1/m + n . (I^-1 (r x n)) x r. For collision impulses. */
  invMassAt(px: number, py: number, pz: number, nx: number, ny: number, nz: number): number {
    const s = this.state, rx = px - s.pos.x, ry = py - s.pos.y, rz = pz - s.pos.z, t = unrot(s.quat, set(this.tmp, ry * nz - rz * ny, rz * nx - rx * nz, rx * ny - ry * nx));
    return 1 / this.mass + (t.x * t.x) / this.ix + (t.y * t.y) / this.iy + (t.z * t.z) / this.iz;
  }
  /** Velocity of a world point fixed to the body. */
  pointVelocity(px: number, py: number, pz: number, o: V3): V3 {
    const s = this.state, a = s.angVel, rx = px - s.pos.x, ry = py - s.pos.y, rz = pz - s.pos.z;
    return set(o, s.vel.x + a.y * rz - a.z * ry, s.vel.y + a.z * rx - a.x * rz, s.vel.z + a.x * ry - a.y * rx);
  }

  step(dt: number, track: TrackModel, env: Environment): void {
    const s = this.state, c = this.controls, W = s.wheels, spec = this.spec, A = this.assists, D = this.drivetrain, still = this.settling;
    if (this.tick++ % SLOW === 0 && !still) this.slow(dt * SLOW, env);

    // ── body axes in the world (rows of R^T), velocities and gravity in the body
    const q = s.quat, qx = q.x, qy = q.y, qz = q.z, qw = q.w, xx = 1 - 2 * (qy * qy + qz * qz), xy = 2 * (qx * qy + qw * qz), xz = 2 * (qx * qz - qw * qy), yx = 2 * (qx * qy - qw * qz), yy = 1 - 2 * (qx * qx + qz * qz), yz = 2 * (qy * qz + qw * qx), zx = 2 * (qx * qz + qw * qy), zy = 2 * (qy * qz - qw * qx), zz = 1 - 2 * (qx * qx + qy * qy);
    const V = s.vel, O = s.angVel, vx = V.x * xx + V.y * xy + V.z * xz, vy = V.x * yx + V.y * yy + V.z * yz, vz = V.x * zx + V.y * zy + V.z * zz;
    const ox = O.x * xx + O.y * xy + O.z * xz, oy = O.x * yx + O.y * yy + O.z * yz, oz = O.x * zx + O.y * zy + O.z * zz, gx = -G * xy, gy = -G * yy, gz = -G * zy;
    const px = s.pos.x, py = s.pos.y, pz = s.pos.z, speed = Math.sqrt(vx * vx + vz * vz);

    // ── driver and aids → actuators
    const lock = spec.steerLock, hand = clamp(c.steer, -1, 1), want = A.steerHelp > 0 && !still ? this.helped(hand, vx, vz, oy, track, dt) : hand, rate = (RACK_SPEED / (spec.steerRatio * lock)) * dt, ds = want - this.rack; this.rack += ds > rate ? rate : ds < -rate ? -rate : ds === ds ? ds : 0;
    let thr = unit(c.throttle); const brk = unit(c.brake), hb = unit(c.handbrake), ped = unit(c.clutch);
    if (this.speedLimit !== null) thr = Math.min(thr, clamp01((this.speedLimit - vx) * 0.7 + 0.12));
    const delta = this.rack * lock, aids = this.aids, first = spec.drive === 'RWD' ? 2 : 0, last = spec.drive === 'FWD' ? 1 : 3;
    const bt = this.bt, bm = this.brakeMax, fd = this.fade, hbT = hb * 0.45 * this.phys.brakeTorque; for (let i = 0; i < 4; i++) bt[i] = brk * bm[i] * fd[i];
    aids.abs(aidLevel(A.abs, spec.assistsBuiltIn.abs), speed, bt, W, this.tyreOut, this.rad[0], this.rad[2], dt, this.peakFront, this.peakRear); aids.tc(aidLevel(A.tc, spec.assistsBuiltIn.tc), first, last, W, this.tyreOut, this.rad[0], this.rad[2], dt); if (!A.stability) aids.cut = 1;
    if (A.stability || aids.scActive) { let hold = 0, down = 1; for (let i = 0; i < 4; i++) { hold += this.tyreOut[i].muY * W[i].load; down += W[i].load; } aids.stability(A.stability, vx, wantedYaw(spec, delta, vx, this.under * Math.sqrt(Math.min(1.5, (this.mass * G) / down))), (0.95 * hold) / (this.mass * Math.max(5, speed)), -oy, speed > 3 ? Math.atan2(vz - oy * this.wx[2], Math.abs(vx)) : 0, this.peakRear, dt); }
    for (let i = 0; i < 4; i++) { let b = brk * aids.valve[i]; if (A.stability) b = Math.min(1, b + aids.esc[i]); b = b * bm[i] * fd[i]; if (i > 1) b += hbT * 0.5 * fd[i]; bt[i] = b; this.bWork[i] += b * Math.abs(this.omega[i]) * dt; }

    // ── air
    let Fx = 0, Fy = 0, Fz = 0, Tx = 0, Ty = 0, Tz = 0; const X = this.wx, Z = this.wz;
    if (!still) {
      const ax = env.windX, az = env.windZ, a = this.aero, dm = s.damage;
      a.vx = vx - (ax * xx + az * xz); a.vz = vz - (ax * zx + az * zz); a.rho = this.rho; a.hF = this.rideFront; a.hR = this.rideRear; a.dDrag = this.draftDrag; a.dFront = this.draftFront; a.dRear = this.draftRear; a.dmgFront = dm.front; a.dmgRear = dm.rear; a.dmg = dm.aero; a.step();
      Fx = a.fx; Fz = a.fz; Fy = -a.front - a.rear; Tz = -a.front * X[0] - a.rear * X[2]; Ty = -a.fz * (X[2] * 0.18); s.downforce = a.front + a.rear; s.drag = a.drag;
    }

    // ── wheels: ground, tyre, suspension
    const wet = env.wetness, rub = 1 + 0.05 * (env.rubber - 0.6), om = this.omega, inv = this.inv, wt = this.wt, up = this.up, g = this.gs, L = spec.wheelbase, front = this.front, rear = this.rear;
    const tan = Math.tan(delta), half = spec.trackFront / 2, ack = spec.ackermann; let col = 0, gyx = 0, spinT = 0, rideF = 0, rideR = 0;
    for (let i = 0; i < 4; i++) {
      const w = W[i], left = (i & 1) === 0, isF = i < 2, ax = isF ? front : rear, side = left ? -1 : 1, R = this.rad[i];
      // Wheel plane. a = axle direction, to the right. Steering tilts it through the caster angle
      let st = -(this.toe[i] + this.bent[i]) * side, lean = side * (this.cam[i] - this.gain[i] * w.travel); // lean > 0: top to the right
      if (isF) { let d = delta; if (tan !== 0) d += ack * (Math.atan((L * tan) / (L - side * half * tan)) - delta); st += d; lean += CASTER * d; }
      const cs = isF || st > 0.03 || st < -0.03 ? Math.cos(st) : 1 - 0.5 * st * st, sn = isF ? Math.sin(st) : st, cl = 1 - 0.5 * lean * lean, sl = lean, aX = -sn * cl, aY = -sl, aZ = cs * cl;
      const hx = X[i], hy = this.wy[i] + w.travel, hzz = Z[i];
      const wxp = px + xx * hx + yx * hy + zx * hzz, wyp = py + xy * hx + yy * hy + zy * hzz, wzp = pz + xz * hx + yz * hy + zz * hzz;
      this.hint[i] = track.sample(wxp, wzp, this.hint[i], g); w.surface = g.surface;
      const nX = g.nx * xx + g.ny * xy + g.nz * xz, nY = g.nx * yx + g.ny * yy + g.nz * yz, nZ = g.nx * zx + g.ny * zy + g.nz * zz, dist = (wyp - g.height) * g.ny; // height of the hub over the plane of the ground
      this.gnx[i] = nX; this.gny[i] = nY; this.gnz[i] = nZ; this.gd[i] = dist;
      const an = aX * nX + aY * nY + aZ * nZ, cg = Math.sqrt(Math.max(0.01, 1 - an * an)), reach = dist / cg, def = R - reach, tI = this.inp[i], tO = this.tyreOut[i];
      const ride = spec.aero.refRideHeight + (isF ? this.phys.rideFront : this.phys.rideRear) - w.travel - (def > -0.05 ? def : -0.05) + this.defl0[isF ? 0 : 1]; if (isF) rideF += ride; else rideR += ride;
      const other = W[left ? i + 1 : i - 1].travel; let sus = ax.force(w.travel, w.travelVel, other); if (still) sus += 1500 * w.travelVel;
      let load = 0; w.camber = side * -Math.asin(clamp(an, -1, 1)); wt[i] = 0; inv[i] = 1 / this.iw[i];
      if (def > 0 && nY > 0.25 && dist > -0.5) {
        // Contact point: from the hub down the wheel plane
        const ig = -1 / cg, rX = hx + reach * (nX - an * aX) * ig, rY = hy + reach * (nY - an * aY) * ig, rZ = hzz + reach * (nZ - an * aZ) * ig;
        const ux = vx + oy * rZ - oz * rY, uy = vy + oz * rX - ox * rZ + w.travelVel, uz = vz + ox * rY - oy * rX, un = ux * nX + uy * nY + uz * nZ;
        load = this.kz[i] * def * (1 + (def > 0.045 ? (def - 0.045) * 60 : 0)) - this.cz[i] * un; if (load < 0) load = 0; else if (load > 80000) load = 80000;
        // Directions in the contact plane: forward = n x a, right = forward x n
        let fX = nY * aZ - nZ * aY, fY = nZ * aX - nX * aZ, fZ = nX * aY - nY * aX; const il = 1 / Math.sqrt(fX * fX + fY * fY + fZ * fZ); fX *= il; fY *= il; fZ *= il;
        const sX = fY * nZ - fZ * nY, sY = fZ * nX - fX * nZ, sZ = fX * nY - fY * nX;
        tI.load = load; tI.vx = ux * fX + uy * fY + uz * fZ; tI.vy = ux * sX + uy * sY + uz * sZ; tI.omega = om[i]; tI.camber = side * w.camber; tI.surface = g.surface; tI.wetness = wet;
        tI.grip = g.surface === Surface.Asphalt || g.surface === Surface.Paint || g.surface === Surface.Concrete ? g.grip * rub : g.grip;
        if (still) { tO.fx = tO.fy = tO.mz = tO.rollingResistance = tO.dFxdOmega = 0; } else this.tyres[i].step(tI, tO, dt);
        let lon = tO.fx, lat = tO.fy; const soft = g.drag - 0.012;
        if (soft > 0) { const sp = Math.sqrt(tI.vx * tI.vx + tI.vy * tI.vy), k = (soft * load) / Math.max(0.6, sp); lon -= k * tI.vx; lat -= k * tI.vy; } // ploughing through soft ground
        // Contact force in body axes. Along the body's up axis it lifts the wheel, the rest goes straight into the body
        const cX = nX * load + fX * lon + sX * lat, cY = nY * load + fY * lon + sY * lat, cZ = nZ * load + fZ * lon + sZ * lat, jack = clamp(-side * ax.jackLat * cZ + (cX < 0 ? ax.jackBrake : ax.jackDrive) * cX, -0.7 * load, 0.7 * load), S = sus + jack;
        Fx += cX; Fz += cZ; Fy += S; Tx += rY * cZ - rZ * S; Ty += rZ * cX - rX * cZ; Tz += rX * S - rY * cX;
        Tx += nX * tO.mz; Ty += nY * tO.mz; Tz += nZ * tO.mz; up[i] = (cY - S) / this.mu[i] + gy;
        wt[i] = -tO.fx * R; inv[i] = 1 / (this.iw[i] + dt * R * tO.dFxdOmega); bt[i] += tO.rollingResistance;
        if (isF) col += tO.mz + R * CASTER * tO.fy + side * SCRUB * tO.fx + load * 0.004 * st;
        w.cx = px + xx * rX + yx * rY + zx * rZ; w.cy = py + xy * rX + yy * rY + zy * rZ; w.cz = pz + xz * rX + yz * rY + zz * rZ;
      } else {
        tI.load = 0; tI.vx = vx; tI.vy = 0; tI.omega = om[i]; if (!still) this.tyres[i].step(tI, tO, dt);
        const rZ = hzz, rX = hx; Fy += sus; Tx -= rZ * sus; Tz += rX * sus; up[i] = -sus / this.mu[i] + gy; bt[i] += 0.6; w.cx = wxp; w.cy = wyp - R; w.cz = wzp;
      }
      w.contact = load > 0; w.load = load; w.fx = tO.fx; w.fy = tO.fy; w.mz = tO.mz; w.slipRatio = tO.slipRatio; w.slipAngle = tO.slipAngle; w.slip = tO.slip; w.slideSpeed = tO.slideSpeed; w.steer = st;
      gyx += this.iw[i] * om[i]; spinT += this.iw[i] * this.dw[i];
    }
    this.rideFront = rideF * 0.5; this.rideRear = rideR * 0.5;
    // Turning the wheels on the spot twists the two contact patches until they slip round; rolling a patch length lets the twist go
    const tw = (this.twist + delta - this.rack0) / (1 + (speed * dt) / PATCH); this.rack0 = delta; this.twist = tw > TWIST ? TWIST : tw < -TWIST ? -TWIST : tw; col += (this.twist / TWIST) * SCUFF * (W[0].load * this.tyreOut[0].muY + W[1].load * this.tyreOut[1].muY);

    // ── body touching the ground: four floor corners, and the roof when the car is over
    const K = this.kin; K[0] = vx; K[1] = vy; K[2] = vz; K[3] = ox; K[4] = oy; K[5] = oz; K[6] = yy; this.bodyContact(); const B = this.bc; Fx += B[0]; Fy += B[1]; Fz += B[2]; Tx += B[3]; Ty += B[4]; Tz += B[5];

    // ── accelerations. Along the body's up axis only the sprung mass moves: each wheel has its own equation there
    Tz += (this.lump * Fy) / this.sprung; // the sprung mass alone balances a little off the CG of the whole car
    let ax = Fx / this.mass + gx, ay = Fy / this.sprung + gy, az = Fz / this.mass + gz;
    const Ix = this.ix, Iy = this.iy, Iz = this.iz, hx = Ix * ox, hy = Iy * oy, hz = Iz * oz - gyx; // spinning wheels carry angular momentum about -Z
    let bx = (Tx - (oy * hz - oz * hy)) / Ix, by = (Ty - (oz * hx - ox * hz)) / Iy, bz = (Tz + spinT - (ox * hy - oy * hx)) / Iz;
    if (still) { ax = 0; az = 0; by = 0; ay -= 8 * vy; bx -= 8 * ox; bz -= 8 * oz; }
    const o2 = ox * ox + oy * oy + oz * oz;
    for (let i = 0; i < 4; i++) {
      const w = W[i], rX = X[i], rY = this.wy[i] + w.travel, rZ = Z[i], ap = ay + bz * rX - bx * rZ + oy * (ox * rX + oy * rY + oz * rZ) - rY * o2, ax2 = i < 2 ? front : rear;
      w.travelVel += (up[i] - ap) * dt; let x = w.travel + w.travelVel * dt; const hi = ax2.up + 0.07, lo = -ax2.down - 0.05;
      if (x > hi) { x = hi; if (w.travelVel > 0) w.travelVel = 0; } else if (x < lo) { x = lo; if (w.travelVel < 0) w.travelVel = 0; } w.travel = x;
    }

    // ── spin of engine and wheels
    if (!still) {
      const o0 = om[0], o1 = om[1], oo2 = om[2], o3 = om[3];
      D.step(dt, om, inv, wt, bt, thr, ped, c.shiftUp, c.shiftDown, c.gearSelect, A.autoGears, A.autoClutch, brk, vx, aids.cut, aids.torque, s.fuel > 0, hb); c.shiftUp = false; c.shiftDown = false;
      this.dw[0] = (om[0] - o0) / dt; this.dw[1] = (om[1] - o1) / dt; this.dw[2] = (om[2] - oo2) / dt; this.dw[3] = (om[3] - o3) / dt;
      for (let i = 0; i < 4; i++) { let o = om[i]; if (o > 700) o = om[i] = 700; else if (o < -300) o = om[i] = -300; const w = W[i]; w.omega = o; w.spin += o * dt; if (w.spin > 1e5) w.spin -= 100000 - (100000 % (2 * Math.PI)); }
      if (A.fuelUse > 0 && D.burn !== 0) { s.fuel -= D.burn * A.fuelUse; if (s.fuel < 0) s.fuel = 0; }
      if (A.damage && D.overRev > 0) s.damage.engine = clamp01(s.damage.engine + D.overRev * dt * 0.6);
    }

    // ── integrate: velocities first, then positions
    const vX = ax * dt, vY = ay * dt, vZ = az * dt; V.x += xx * vX + yx * vY + zx * vZ; V.y += xy * vX + yy * vY + zy * vZ; V.z += xz * vX + yz * vY + zz * vZ;
    bx = ox + bx * dt; by = oy + by * dt; bz = oz + bz * dt; O.x = xx * bx + yx * by + zx * bz; O.y = xy * bx + yy * by + zy * bz; O.z = xz * bx + yz * by + zz * bz;
    if (still) { V.x = 0; V.z = 0; }
    const v2 = V.x * V.x + V.y * V.y + V.z * V.z, w2 = O.x * O.x + O.y * O.y + O.z * O.z;
    if (!(v2 < 22500 && w2 < 625)) this.limit(v2, w2);
    s.pos.x += V.x * dt; s.pos.y += V.y * dt; s.pos.z += V.z * dt; integrateQuat(s.quat, O, dt);

    // ── what others read
    const k = dt / 0.016; s.gLong += ((ax - gx) / G - s.gLong) * k; s.gLat += ((az - gz) / G - s.gLat) * k; s.gVert += ((ay - gy) / G - s.gVert) * k;
    s.speed = vx; s.rpm = D.rpm; s.gear = D.gear; s.shifting = D.shifting; s.limiter = D.limiter; s.boost = D.boost; this.shifted = D.justShifted; this.shiftRefused = D.refused;
    s.throttle = D.stalled ? 0 : Math.min(thr, D.opened); s.brake = brk; s.clutch = 1 - D.engagement; s.steer = this.rack; s.handbrake = hb; s.absActive = aids.absActive; s.tcActive = D.held; s.scActive = aids.scActive;
    this.steerLp += (-col * this.steerScale - this.steerLp) * Math.min(1, dt / 0.006); s.steerTorque = this.steerLp;
    this.bodyHint = track.project(s.pos.x, s.pos.z, this.bodyHint, this.tc); s.s = this.tc.s; s.lat = this.tc.lat;
  }

  private readonly help = new SteerHelp();
  /** The player's steering plus what the steering help adds. */
  private helped(hand: number, vx: number, vz: number, oy: number, track: TrackModel, dt: number): number {
    if (this.tick % 5 === 0) {
      const s = this.state, V = s.vel, v = Math.sqrt(V.x * V.x + V.z * V.z), W = s.wheels, O = this.tyreOut; let g = 0, down = 1; for (let i = 0; i < 4; i++) { g += O[i].muY * W[i].load; down += W[i].load; }
      if (vx > 1) this.help.update(clamp01(this.assists.steerHelp), hand, track, this.guide, this.bodyHint, s.s, s.lat, V.x / v, V.z / v, v, this.spec.wheelbase, this.spec.steerLock, this.peakFront, (0.9 * g) / this.mass, this.under * Math.sqrt(Math.min(1.5, (this.mass * G) / down)), Math.abs(Math.atan2(vz - oy * this.wx[2], vx)) / this.peakRear, dt * 5); else this.help.reset();
    }
    return clamp(hand + this.help.add, -1, 1);
  }

  private readonly bc = new Float64Array(6);
  /** Body-axes velocity, turn rate and how upright the car is, handed to bodyContact without boxing numbers. */
  private readonly kin = new Float64Array(7);
  private bodyContact(): void {
    const B = this.bc, K = this.kin, vx = K[0], vy = K[1], vz = K[2], ox = K[3], oy = K[4], oz = K[5], yy = K[6], h = this.spec.halfExtents, b = this.spec.boxCentre, fl = this.floor; B[0] = B[1] = B[2] = B[3] = B[4] = B[5] = 0; fl.force = 0; fl.slide = 0; fl.impact = 0;
    const roof = yy < 0.75 ? 8 : 4, low = b.y - h.y - (this.cgHeight - this.spec.cgHeight), m = this.sprung; let best = 0;
    for (let k = 0; k < roof; k++) {
      const i = k & 3, nX = this.gnx[i], nY = this.gny[i], nZ = this.gnz[i], top = k > 3, shrink = top ? 0.6 : 1; // the cabin is narrower than the floor
      const rX = b.x + (i < 2 ? h.x : -h.x) * shrink, rY = top ? b.y + h.y : low, rZ = (i & 1 ? h.z : -h.z) * shrink;
      const depth = -(nX * (rX - this.wx[i]) + nY * (rY - this.wy[i] - this.state.wheels[i].travel) + nZ * (rZ - this.wz[i]) + this.gd[i]); if (!(depth > 0)) continue;
      const ux = vx + oy * rZ - oz * rY, uy = vy + oz * rX - ox * rZ, uz = vz + ox * rY - oy * rX, un = ux * nX + uy * nY + uz * nZ;
      let N = m * (260 * Math.min(depth, 0.25) - 9 * un); if (N <= 0) continue; if (N > 60 * m) N = 60 * m;
      const tx = ux - un * nX, ty = uy - un * nY, tz = uz - un * nZ, sp = Math.sqrt(tx * tx + ty * ty + tz * tz), f = (-FLOOR_MU * N) / Math.max(0.5, sp), cX = nX * N + tx * f, cY = nY * N + ty * f, cZ = nZ * N + tz * f;
      B[0] += cX; B[1] += cY; B[2] += cZ; B[3] += rY * cZ - rZ * cY; B[4] += rZ * cX - rX * cZ; B[5] += rX * cY - rY * cX;
      fl.force += N; if (N > best) { best = N; fl.slide = sp; fl.impact = Math.max(0, -un); const p = set(this.tmp, rX, rY, rZ), s = this.state; rotate(s.quat, p, p); fl.x = s.pos.x + p.x; fl.y = s.pos.y + p.y; fl.z = s.pos.z + p.z; }
    }
  }

  /** Keeps a wrecked car inside sane bounds and recovers from anything non-finite. */
  private limit(v2: number, w2: number): void {
    const s = this.state, V = s.vel, O = s.angVel;
    if (!(v2 < 1e12) || !(w2 < 1e12)) { this.faults++; set(V, 0, 0, 0); set(O, 0, 0, 0); s.pos.x = this.lastPos.x; s.pos.y = this.lastPos.y + 0.05; s.pos.z = this.lastPos.z; for (let i = 0; i < 4; i++) { const w = s.wheels[i]; w.travel = 0; w.travelVel = 0; this.omega[i] = 0; this.dw[i] = 0; this.tyres[i].settle(); } if (!(Math.abs(s.quat.w) <= 1.1)) { s.quat.x = s.quat.y = s.quat.z = 0; s.quat.w = 1; } this.drivetrain.reset(1, 0); return; }
    if (v2 > 22500) { const k = 150 / Math.sqrt(v2); V.x *= k; V.y *= k; V.z *= k; } if (w2 > 625) { const k = 25 / Math.sqrt(w2); O.x *= k; O.y *= k; O.z *= k; }
  }

  /** The slow half: heat, wear, fuel mass, damage. */
  private slow(dt: number, env: Environment): void {
    const s = this.state, W = s.wheels, A = this.assists; this.air = env.airTemp; this.rho = airDensity(env.airTemp); const v = s.speed;
    for (let i = 0; i < 4; i++) {
      const t = this.tyres[i], w = W[i]; t.heat(this.inp[i], this.tyreOut[i], env.airTemp, env.trackTemp, A.tyreWear, dt); this.copyTyre(i);
      w.brakeTemp = brakeHeat(w.brakeTemp, this.bWork[i] / dt, this.spec.brakes.discMass, v, env.airTemp, dt); this.bWork[i] = 0; this.fade[i] = brakeFade(w.brakeTemp, this.spec.brakes.optimalTemp);
    }
    if (Math.abs(s.fuel - this.fuel0) > 0.05) this.setMass(s.fuel, false);
    this.applyDamage(); if (Number.isFinite(s.pos.x + s.pos.y + s.pos.z)) set(this.lastPos, s.pos.x, s.pos.y, s.pos.z);
  }
  private copyTyre(i: number): void { const t = this.tyres[i], w = this.state.wheels[i]; w.tempIn = t.tempIn; w.tempMid = t.tempMid; w.tempOut = t.tempOut; w.tempCore = t.tempCore; w.pressure = t.pressure; w.wear = t.wear; }
  private applyDamage(): void {
    const d = this.state.damage, b = this.phys.brakeTorque, f = this.phys.brakeBias, m = this.brakeMax, k = d.suspension * 1.6 * DEG; m[0] = m[1] = (b * f) / 2; m[2] = m[3] = (b * (1 - f)) / 2;
    this.drivetrain.power = 1 - 0.65 * d.engine;
    // Bent arms toe out, on the side that was hit
    const L = d.left / Math.max(0.2, d.left + d.right), R = d.right / Math.max(0.2, d.left + d.right); this.bent[0] = -k * (0.25 + L); this.bent[1] = -k * (0.25 + R); this.bent[2] = -0.5 * k * L; this.bent[3] = -0.5 * k * R;
    if (d.suspension === 0) this.bent.fill(0);
  }
}

const STILL: Environment = { timeOfDay: 12, airTemp: 20, trackTemp: 20, wetness: 0, rain: 0, cloud: 0, windX: 0, windZ: 0, rubber: 0.6 };
/** 0..1, and 0 for anything that is not a number. */
const unit = (x: number) => (x > 0 ? (x < 1 ? x : 1) : 0);
function set(o: V3, x: number, y: number, z: number): V3 { o.x = x; o.y = y; o.z = z; return o; }
/** World to body, in place. */
function unrot(q: Quat, v: V3): V3 {
  const x = -q.x, y = -q.y, z = -q.z, w = q.w, vx = v.x, vy = v.y, vz = v.z, tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return set(v, vx + w * tx + y * tz - z * ty, vy + w * ty + z * tx - x * tz, vz + w * tz + x * ty - y * tx);
}
/** Column torque → steering wheel torque. Power steering is chosen per car so that hard cornering at 180 km/h asks for about 8 N m at the rim. */
function steeringScale(spec: CarSpec, mass: number): number {
  const t = spec.tyres.front, q = 0.5 * 1.2 * 50 * 50 * spec.aero.area, N = mass * G * spec.frontWeight + q * Math.max(0, spec.aero.clFront), Fy = 0.9 * t.pDy1 * N;
  return 8 / (Fy * (t.radius * CASTER + 0.45 * t.trail));
}
