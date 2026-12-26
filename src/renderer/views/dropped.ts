import type { ClipFile } from '../../shared/types.ts';

export interface Offer { file: ClipFile; blob?: File }
const once = <T,>(f: (ok: (v: T) => void, no: (e: unknown) => void) => void): Promise<T | null> => new Promise(ok => f(ok, () => ok(null)));

/** Files dropped on a remote desktop, with everything inside the folders. The list of items only lives during the event. */
export async function dropped(d: DataTransfer): Promise<Offer[]> {
  const roots = [...d.items].filter(i => i.kind === 'file').map(i => ({ entry: i.webkitGetAsEntry(), file: i.getAsFile() })), out: Offer[] = [];
  const one = (blob: File, path?: string) => { out.push({ file: { name: blob.name.normalize('NFC'), path, size: blob.size, lastModified: blob.lastModified }, blob }); };
  const walk = async (e: FileSystemEntry, path?: string): Promise<void> => {
    if (out.length >= 20000) return;
    if (e.isFile) { const f = await once<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no)); if (f) one(f, path); return; }
    out.push({ file: { name: e.name.normalize('NFC'), path, size: 0, lastModified: 0, isDirectory: true } });
    const r = (e as FileSystemDirectoryEntry).createReader();
    // The browser gives the content in groups of a hundred.
    for (;;) { const l = await once<FileSystemEntry[]>((ok, no) => r.readEntries(ok, no)); if (!l?.length) break; for (const x of l) await walk(x, (path ? `${path}\\${e.name}` : e.name).normalize('NFC')); }
  };
  for (const { entry, file } of roots) if (entry?.isDirectory) await walk(entry); else if (file) one(file);
  return out;
}
