import type { Doc } from '../shared/types.ts';

export const HIDDEN = '[oculto]';
const WORD = '(?:passw(?:or)?d|passphrase|pwd|contrase(?:ñ|n)a|clave|secret|token|api[_-]?key|access[_-]?key|account[_-]?key|private[_-]?key|credential|sas[_-]?key)';
const VALUE = String.raw`(?:"(?:[^"\\\r\n]|\\.){1,4000}"|'[^'\r\n]{1,4000}'|[^\s"',;&<>]{1,4000})`;

/** Each rule keeps what goes before the secret, so the text still makes sense. */
const RULES: [RegExp, string][] = [
  // A key cut at the end of the screen still hides up to there.
  [/-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----|$)/g, ''],
  [/PuTTY-User-Key-File-\d[\s\S]*?(?:Private-MAC:[^\r\n]*|$)/g, ''],
  [/\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[a-z]-[\w-]{10,}|AIza[\w-]{30,}|(?:AKIA|ASIA)[A-Z0-9]{16}|npm_\w{30,}|hvs\.[\w-]{20,}|dop_v1_\w{30,}|[rs]k_live_\w{16,})/g, ''],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?/g, ''],
  // Password hashes, as in /etc/shadow.
  [/\$(?:1|2[abxy]|5|6|7|y|gy|argon2\w{0,2}|apr1)\$[./\w$=,+-]{12,}/g, ''],
  [/\b((?:Proxy-)?Authorization["']?\s*[:=]\s*["']?(?:Bearer|Basic|Digest|Negotiate|NTLM|token)\s+)[^\s"']+/gi, '$1'],
  [/\b(Bearer\s+)[\w.~+/=-]{16,}/g, '$1'],
  [/(\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@]{0,200}:)[^\s/@]{1,400}(?=@)/gi, '$1'],
  [new RegExp(String.raw`((?:^|[^\w])(?:-{1,2}|/)${WORD}[\w-]{0,20}(?:\s+|=|:))${VALUE}`, 'gim'), '$1'],
  [new RegExp(String.raw`([\w.-]{0,40}${WORD}[\w-]{0,40}["']?\]?\s{0,8}(?:=>|:=|==?|:)\s{0,8})(?!\[oculto\])${VALUE}`, 'gi'), '$1'],
  [new RegExp(String.raw`(\b(?:sshpass|mysql|mysqldump|mysqladmin|mariadb)\b[^\r\n|;]{0,300}?\s-p\s?)(?!\[oculto\])${VALUE}`, 'gi'), '$1'],
  [new RegExp(String.raw`(\bcurl\b[^\r\n|;]{0,300}?\s(?:-u|--user)[\s=]?["']?[^\s:"']{1,200}:)[^\s"']{1,400}`, 'gi'), '$1'],
  [new RegExp(String.raw`(\bConvertTo-SecureString\s+(?:-String\s+)?)${VALUE}`, 'gi'), '$1'],
  [new RegExp(String.raw`(\bnet\s+user\s+[^\s/]{1,100}\s+)(?!/|\[oculto\])${VALUE}`, 'gi'), '$1'],
  [/(\bIDENTIFIED\s+BY\s+)(?:'[^'\r\n]*'|"[^"\r\n]*")/gi, '$1'],
  [/(<(?:password|clave|secret|token)\b[^>]{0,200}>)[^<]{1,4000}/gi, '$1'],
];

/** Every secret of the vault that could show up in a text. Very short ones are left out: they would hide ordinary words. */
export function vaultSecrets(d: Doc): string[] {
  const l = [...d.items.map(i => i.password), ...d.credentials.flatMap(c => [c.password, c.passphrase]), ...Object.values(d.ai.keys)];
  return [...new Set(l.filter((x): x is string => !!x && x.trim().length >= 6))].sort((a, b) => b.length - a.length);
}

/** Hides what looks like a key or password, and any password of the vault. No filter catches everything, so the person also sees the text. */
export function mask(text: string, secrets: string[] = []): { text: string; count: number } {
  let count = 0, t = text;
  for (const s of secrets) { const p = t.split(s); if (p.length > 1) { count += p.length - 1; t = p.join(HIDDEN); } }
  for (const [re, keep] of RULES) t = t.replace(re, (m: string, a: unknown) => {
    const next = (keep && typeof a === 'string' ? a : '') + HIDDEN;
    if (next !== m) count++;
    return next;
  });
  return { text: t, count };
}
