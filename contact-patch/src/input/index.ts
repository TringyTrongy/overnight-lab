// Input and force feedback. The names below are the contract with the UI and the app; InputManager is the real thing.
import type { DriverControls } from '../core/types';
export type ActionId = 'steerLeft' | 'steerRight' | 'steer' | 'throttle' | 'brake' | 'clutch' | 'handbrake' | 'shiftUp' | 'shiftDown' | 'gear1' | 'gear2' | 'gear3' | 'gear4' | 'gear5' | 'gear6' | 'gear7' | 'gearR' | 'camera' | 'lookBack' | 'lookLeft' | 'lookRight' | 'pause' | 'reset' | 'pit' | 'pitLimiter' | 'headlights' | 'wipers' | 'biasUp' | 'biasDown' | 'tcUp' | 'tcDown' | 'absUp' | 'absDown' | 'recenterVr' | 'uiUp' | 'uiDown' | 'uiLeft' | 'uiRight' | 'uiSelect' | 'uiBack' | 'uiNextTab' | 'uiPrevTab';
export interface InputDevice { id: string; name: string; kind: 'keyboard' | 'gamepad' | 'wheel' | 'pedals' | 'shifter' | 'unknown'; index: number; axes: number[]; buttons: number[]; ffb: 'none' | 'rumble' | 'force'; connected: boolean }
export interface FfbInput { steerTorque: number; speed: number; roadShake: number; kerb: number; slipFront: number; impact: number; engineRpm: number; paused: boolean }
export interface InputApi {
  readonly devices: InputDevice[];
  /** Polls devices. Call once per rendered frame, before stepping physics. */
  poll(dt: number, speed: number): void;
  /** Fills the driving controls for the player's car. Edge-triggered shifts are set once. */
  writeControls(c: DriverControls): void;
  /** True once per press. */
  pressed(a: ActionId): boolean; held(a: ActionId): boolean; value(a: ActionId): number;
  look(): { yaw: number; pitch: number; back: boolean };
  /** Which kind of device drove last, so the UI can show the right hints. */
  readonly lastUsed: 'keyboard' | 'gamepad' | 'wheel';
  labelFor(a: ActionId): string;
  bindingsFor(a: ActionId): { device: string; label: string }[]; startCapture(a: ActionId): Promise<{ device: string; label: string } | null>; cancelCapture(): void; clearBinding(a: ActionId): void; resetBindings(): void;
  calibrate: { start(deviceId: string): void; readonly step: string | null; next(): void; cancel(): void };
  options: { steeringRange: number; steerLinearity: number; steerDeadzone: number; pedalDeadzone: number; brakeGamma: number; keyboardAssist: number; ffbEnabled: boolean; ffbGain: number; ffbMinForce: number; ffbDamping: number; ffbRoad: number; rumble: number };
  setOptions(p: Partial<InputApi['options']>): void;
  ffb: { update(f: FfbInput, dt: number): void; stop(): void; readonly status: 'off' | 'rumble' | 'connecting' | 'force' | 'unsupported' | 'error'; readonly message: string; connectWheel(): Promise<boolean>; test(): void };
  load(data: unknown): void; save(): unknown; dispose(): void;
}

export { InputManager, browserEnv, DEFAULT_OPTIONS, type InputEnv, type InputOptions } from './manager';
export { ACTIONS, actionInfo, type ActionInfo } from './actions';
