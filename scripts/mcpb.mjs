// Packs the extension for Claude Desktop: a zip with a manifest and the program.
// Format: https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md
import { readFileSync } from 'node:fs';
import { crc32, deflateRawSync } from 'node:zlib';

export const manifest = version => ({
  manifest_version: '0.3', name: 'speakfriend-remote', display_name: 'SpeakFriend Remote', version,
  description: 'Shows Claude the remote sessions you choose, one by one, with your approval.',
  long_description: 'Connects Claude with SpeakFriend Remote on this computer. Claude can list the sessions you allow, ask to read one, suggest a command, and use the mouse and keyboard of a desktop for one task. You approve it in SpeakFriend Remote, where you can also pause or stop it. In terminals nothing runs until you press Enter. Known keys and passwords are hidden in text, but not in pictures.\n\nIt needs SpeakFriend Remote open and unlocked, with "Claude Desktop and other apps" turned on in Settings, Artificial intelligence.',
  author: { name: 'isramorante-balrog', url: 'https://github.com/isramorante-balrog' },
  repository: { type: 'git', url: 'https://github.com/isramorante-balrog/SpeakFriend-Remote.git' }, homepage: 'https://github.com/isramorante-balrog/SpeakFriend-Remote',
  icon: 'icon.png', license: 'MIT', keywords: ['ssh', 'rdp', 'vnc', 'remote', 'terminal'],
  server: { type: 'node', entry_point: 'server/index.js', mcp_config: { command: 'node', args: ['${__dirname}/server/index.js'], env: {} } },
  tools: [
    { name: 'list_sessions', description: 'Lists the open sessions you allow' },
    { name: 'read_session', description: 'Asks you to share what a session shows' },
    { name: 'suggest_command', description: 'Offers a command, typed without running it' },
    { name: 'start_control', description: 'Asks to use one desktop for one task' },
    { name: 'control', description: 'Uses the mouse, the keyboard and the clipboard of that desktop' },
    { name: 'finish_control', description: 'Gives the desktop back' },
  ],
  compatibility: { platforms: ['darwin', 'win32', 'linux'], runtimes: { node: '>=20' } },
});

export function zip(files) {
  const parts = [], index = [];
  let at = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name), z = deflateRawSync(data, { level: 9 }), h = Buffer.alloc(26);
    // Version 2.0, UTF-8 names, deflate, and 1 January 1980 so that the same source gives the same file.
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(33, 8);
    h.writeUInt32LE(crc32(data), 10); h.writeUInt32LE(z.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(n.length, 22);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6); c.writeUInt32LE(at, 42);
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), h, n, z); index.push(c, n); at += 30 + n.length + z.length;
  }
  const dir = Buffer.concat(index), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
export const bundle = version => zip([['manifest.json', Buffer.from(JSON.stringify(manifest(version), null, 2))], ['server/index.js', readFileSync('dist/link/index.cjs')], ['icon.png', readFileSync('build/icon.png')], ['LICENSE', readFileSync('LICENSE')]]);
