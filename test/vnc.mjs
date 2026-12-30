// A VNC server without password that shows one red screen, and writes down the mouse, the keys and the clipboard it receives.
import net from 'node:net';

export async function redVnc(w = 64, h = 48) {
  const got = { pointer: [], keys: [], clip: [] }, open = new Set();
  const server = net.createServer(s => {
    let step = 0, buf = Buffer.alloc(0), sent = false; open.add(s); s.on('error', () => {}); s.on('close', () => open.delete(s)); s.write('RFB 003.008\n');
    const need = n => buf.length >= n, take = n => { const b = buf.subarray(0, n); buf = buf.subarray(n); return b; };
    s.on('data', d => {
      buf = Buffer.concat([buf, d]);
      if (step === 0 && need(12)) { take(12); s.write(Buffer.from([1, 1])); step = 1; }
      if (step === 1 && need(1)) { take(1); s.write(Buffer.alloc(4)); step = 2; }
      if (step === 2 && need(1)) { take(1); const x = Buffer.alloc(24); x.writeUInt16BE(w, 0); x.writeUInt16BE(h, 2); x.set([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 0, 8, 16], 4); x.writeUInt32BE(3, 20); s.write(Buffer.concat([x, Buffer.from('red')])); step = 3; }
      while (step === 3 && buf.length) {
        const t = buf[0], size = { 0: 20, 2: need(4) ? 4 + 4 * buf.readUInt16BE(2) : 1e9, 3: 10, 4: 8, 5: 6, 6: need(8) ? 8 + Math.abs(buf.readInt32BE(4)) : 1e9 }[t];
        if (!size) { s.destroy(); return; }
        if (!need(size)) return;
        const m = take(size);
        if (t === 3 && !sent) { sent = true; const r = Buffer.alloc(16); r.writeUInt16BE(1, 2); r.writeUInt16BE(w, 8); r.writeUInt16BE(h, 10); s.write(Buffer.concat([r, Buffer.alloc(w * h * 4, Buffer.from([255, 0, 0, 0]))])); }
        if (t === 4) got.keys.push([m[1], m.readUInt32BE(4)]);
        if (t === 5) got.pointer.push([m[1], m.readUInt16BE(2), m.readUInt16BE(4)]);
        if (t === 6) got.clip.push(m.subarray(8).toString('latin1'));
      }
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { port: server.address().port, got, copy: t => { const b = Buffer.from(t, 'latin1'), x = Buffer.alloc(8); x[0] = 3; x.writeUInt32BE(b.length, 4); for (const s of open) s.write(Buffer.concat([x, b])); }, drop: () => { for (const s of open) s.destroy(); }, close: () => server.close() };
}
