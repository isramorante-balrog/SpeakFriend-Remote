export interface AiCall { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> & { model?: string; system?: string; store?: boolean; messages?: { role: string; content: unknown }[]; input?: { role: string; content: unknown }[]; contents?: { role: string; parts: { text?: string }[] }[]; systemInstruction?: { parts: { text: string }[] } } }
export type AiBlock = { type: string; name?: string; toolset_name?: string; input?: object; text?: string; thinking?: string };
export function use(name: string, input?: object): AiBlock;
export function own(name: string, input?: object): AiBlock;
export function aiServer(): Promise<{ url: string; seen: AiCall[]; say: { text: string; chunks: number; delay: number; status: number; stop: string; turns: AiBlock[][] }; close(): void }>;
