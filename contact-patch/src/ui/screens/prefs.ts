// Small things only the menus care about, kept beside the remembered forms.
import type { AppApi } from '../../app/api';
import { clamp } from '../../core/math';
import { keep, recall } from './forms';

export const TEXT_SIZES: { value: number; label: string }[] = [{ value: 1, label: 'Normal' }, { value: 1.12, label: 'Large' }, { value: 1.25, label: 'Largest' }];
export const textSize = (): number => clamp(recall('look', { text: 1 }).text, 1, 1.25);
/** Every size in the menus is in rem, so one factor on the root scales them all. */
export const applyTextSize = (v = textSize()): void => { document.documentElement.style.setProperty('--cp-text', String(v)); };
export const setTextSize = (v: number): void => { keep('look', { text: v }); applyTextSize(v); };

/** Nobody has said who is driving yet: no name, or the placeholder that fresh settings come with. */
export const isNewPlayer = (app: AppApi): boolean => { const n = app.settings.value.player.name.trim(); return !n || (n === 'Driver' && !recall('welcome', { done: false }).done); };
export const welcomed = (): void => keep('welcome', { done: true });
