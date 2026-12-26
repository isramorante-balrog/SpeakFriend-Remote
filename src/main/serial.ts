import type { Item } from '../shared/types.ts';

export async function serialPorts(): Promise<{ path: string; name: string }[]> {
  const { SerialPort } = await import('serialport');
  const l = await SerialPort.list();
  // Linux lists dozens of empty ports; the real ones have a device behind them.
  return l.filter(p => process.platform !== 'linux' || !!p.pnpId || !!p.vendorId || !/ttyS\d+$/.test(p.path))
    .map(p => ({ path: p.path, name: [(p as { friendlyName?: string }).friendlyName ?? p.manufacturer, p.serialNumber].filter(Boolean).join(' · ') }));
}

export interface SerialLink { write(d: string): void; pause(): void; resume(): void; end(): void; brk(): void }

export async function openSerial(item: Item, on: { data(d: Buffer): void; closed(e?: Error): void }): Promise<SerialLink> {
  const { SerialPort } = await import('serialport'), o = item.options;
  const port = new SerialPort({
    path: item.host, baudRate: o.baud ?? 9600, dataBits: o.dataBits ?? 8, stopBits: o.stopBits ?? 1, parity: o.parity ?? 'none',
    rtscts: o.flow === 'hardware', xon: o.flow === 'software', xoff: o.flow === 'software', autoOpen: false,
  });
  await new Promise<void>((ok, no) => port.open(e => {
    if (!e) return ok();
    no(new Error(/no such file|cannot find|File not found/i.test(e.message) ? `SERIAL_MISSING: ${item.host}` : /denied|busy|lock|Resource temporarily/i.test(e.message) ? `SERIAL_BUSY: ${item.host}` : e.message));
  }));
  port.on('data', on.data);
  port.on('error', (e: Error) => on.closed(e));
  port.on('close', (e: Error | null) => on.closed(e ? new Error('The device was unplugged') : undefined));
  return {
    write: d => { port.write(d); }, pause: () => { port.pause(); }, resume: () => { port.resume(); },
    end: () => { if (port.isOpen) port.close(() => {}); },
    // Routers and switches enter their recovery mode with it.
    brk: () => { port.set({ brk: true }, () => setTimeout(() => { if (port.isOpen) port.set({ brk: false }, () => {}); }, 300)); },
  };
}
