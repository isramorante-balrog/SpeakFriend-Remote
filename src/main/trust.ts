import { createHash, X509Certificate } from 'node:crypto';
import type { Duplex } from 'node:stream';
import tls from 'node:tls';
import { checkTrust, type Ctx, type Peer } from './context.ts';
import { Cancelled } from './ssh.ts';

export const tlsFingerprint = (der: Buffer): string => 'SHA256:' + createHash('sha256').update(der).digest('hex').toUpperCase().match(/../g)!.join(':');

/** TLS over an open connection. A certificate that no authority backs is shown to the person before anything secret is sent. */
export async function trustTls(ctx: Ctx, peer: Peer, socket: Duplex, host: string, port: number, what = ''): Promise<tls.TLSSocket> {
  const s = await new Promise<tls.TLSSocket>((ok, no) => {
    // Identity is checked right below.
    const t = tls.connect({ socket, servername: /^[\d.]+$|:/.test(host) ? undefined : host, rejectUnauthorized: false, ALPNProtocols: ['http/1.1'], minVersion: 'TLSv1.2' }, () => { t.off('error', no); ok(t); });
    t.once('error', no);
  });
  if (!s.authorized) {
    const raw = s.getPeerCertificate().raw, x = new X509Certificate(raw);
    if (!await checkTrust(ctx, peer, 'tls', host, port, tlsFingerprint(raw), `${what}${x.subject?.replace(/\n/g, ', ') ?? ''} · ${x.validTo}`)) { s.destroy(); throw new Cancelled(); }
  }
  return s;
}
