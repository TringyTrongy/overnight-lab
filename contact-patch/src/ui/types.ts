import type { AppApi } from '../app/api';
import type { RaceConfig } from '../core/types';
export type UiAction = 'up' | 'down' | 'left' | 'right' | 'select' | 'back' | 'nextTab' | 'prevTab';
export type ScreenId = 'title' | 'firstrun' | 'race' | 'timetrial' | 'garage' | 'career' | 'loading' | 'hud' | 'pause' | 'results' | 'settings' | 'telemetry' | 'editor' | 'laps';
export type Params = Record<string, unknown>;
/** Where the running session came from: decides what the pause and results screens offer. */
export interface SessionInfo { config: RaceConfig; source: 'race' | 'timetrial' | 'career' | 'editor' }
export interface Hint { action: 'uiSelect' | 'uiBack' | 'uiNextTab' | 'uiPrevTab' | 'pause'; label: string; run?: () => void }
export interface Screen {
  el: HTMLElement;
  /** Called every frame. */
  update?(dt: number): void;
  /** Return true when the action was used; otherwise the frame moves focus, presses the focused control or goes back. */
  handle?(a: UiAction): boolean;
  dispose?(): void;
}
/** What a screen may ask of the frame around it. */
export interface Ui {
  readonly app: AppApi; readonly params: Params;
  session: SessionInfo | null;
  go(s: ScreenId, p?: Params): void; back(): void;
  /** Opens a screen straight above the title, forgetting the way that led here. */
  home(s: ScreenId, p?: Params): void;
  /** Goes to the loading screen and starts the session. */
  race(s: SessionInfo): void;
  toast(text: string, bad?: boolean): void;
  /** Runs f, shows its error as a notice. Returns whether it worked. */
  attempt(f: () => unknown, ok?: string): boolean;
  confirm(o: { title: string; body: string; yes: string; no?: string }): Promise<boolean>;
  openLayer(el: HTMLElement, onBack: () => void): () => void;
}
