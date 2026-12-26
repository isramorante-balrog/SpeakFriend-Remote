import type { FileEntry } from '../shared/types.ts';

export const MAX_EDIT = 5 << 20;

export interface Job { signal: AbortSignal; progress(bytes: number): void }

export interface Remote {
  home(): Promise<string>;
  list(p: string): Promise<{ path: string; entries: FileEntry[] }>;
  mkdir(p: string): Promise<void>;
  rename(a: string, b: string): Promise<void>;
  unlink(p: string): Promise<void>;
  rmdir(p: string): Promise<void>;
  chmod(p: string, mode: number): Promise<void>;
  read(p: string): Promise<Buffer>;
  write(p: string, b: Buffer): Promise<void>;
  get(remote: string, local: string, size: number, j: Job): Promise<void>;
  put(local: string, remote: string, size: number, j: Job): Promise<void>;
  /** Keeps an idle session open. Without it, asking for the home folder does. */
  ping?(): Promise<void>;
  close(): void;
  parallel: number;
}
