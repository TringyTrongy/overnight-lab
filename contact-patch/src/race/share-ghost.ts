// Ghost share codes: text you can paste in a chat or a link. CPG1.<base64url of the packed ghost and its checksum>
import { CodecError, unwrapCode, wrapCode } from './codec';
import { decodeGhost, encodeGhost, type Ghost } from './ghost';
export { CodecError };
/** Longest code accepted, in characters. A 15 minute lap fits. */
export const GHOST_CODE_MAX = 700_000;
export const ghostToCode = (g: Ghost): string => wrapCode('CPG1', encodeGhost(g));
/** Throws CodecError with a sentence for the player when the code is not usable. */
export function codeToGhost(code: string): Ghost {
  const b = unwrapCode('CPG1', 'CPG', 'ghost', code, GHOST_CODE_MAX);
  try { return decodeGhost(b); } catch (e) { throw e instanceof CodecError ? e : new CodecError('The ghost is damaged'); }
}
export const looksLikeGhostCode = (t: string) => /^\s*CPG\d+\./.test(t);
