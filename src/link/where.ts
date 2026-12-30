import os from 'node:os';
import path from 'node:path';
import type { DriveCall } from '../shared/types.ts';

/** One line of JSON each way, over a local socket or named pipe that only this user can reach. */
export interface LinkFile { on: true; at?: string; token?: string }
export interface LinkAsk { token: string; do: 'list' | 'read' | 'suggest' | 'control' | 'act' | 'finish'; who: string; session?: string; text?: string; calls?: DriveCall[] }
export interface LinkAnswer { text: string; error?: boolean; image?: { data: string; type: string } }

export const LINK_FILE = 'ai-link.json';
/** The profile folder of the app. The extension runs apart from it, so it has to work it out. */
export function profile(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform, home = os.homedir()): string {
  if (env.RMP_DATA_DIR) return env.RMP_DATA_DIR;
  const base = platform === 'win32' ? env.APPDATA || path.join(home, 'AppData', 'Roaming') : platform === 'darwin' ? path.join(home, 'Library', 'Application Support') : env.XDG_CONFIG_HOME || path.join(home, '.config');
  return path.join(base, 'RDP Manager Pro');
}
