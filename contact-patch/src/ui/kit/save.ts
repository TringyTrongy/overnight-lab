// Saving a file from a page. Inside another page the browser may refuse downloads without a word, so the player gets one.
interface Host { use?(n: string): Promise<{ save(o: { filename: string; data: Blob }): Promise<unknown> } | null> }
const framed = (): boolean => { try { return window.parent !== window; } catch { return true; } };
/** Resolves to a sentence for the player when nobody can tell whether the file arrived, else null. */
export async function saveFile(filename: string, data: Blob): Promise<string | null> {
  // As a claude.ai page the browser refuses downloads by link, and the page offers its own way
  const host = (window as unknown as { claude?: Host }).claude;
  if (host?.use) { let d: Awaited<ReturnType<NonNullable<Host['use']>>> = null; try { d = await host.use('downloads'); } catch { /* not offered here */ } if (d) { try { await d.save({ filename, data }); } catch { return 'The file was not saved.'; } return null; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return framed() ? 'If nothing was saved, this page does not allow downloads.' : null;
}
