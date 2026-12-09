/** IP / CIDR allow-lists for API keys, IPv4 and IPv6. */
import net from 'net';

/** Returns a normalised entry ("203.0.113.7" or "10.0.0.0/8"), or null when the entry is invalid. */
export function normaliseIpEntry(entry: string): string | null {
  const v = entry.trim();
  const [addr, bits, ...rest] = v.split('/');
  if (rest.length) return null;
  const family = net.isIP(addr);
  if (!family) return null;
  if (bits === undefined) return addr;
  const n = Number(bits);
  const max = family === 4 ? 32 : 128;
  if (!/^\d+$/.test(bits) || n < 0 || n > max) return null;
  return `${addr}/${n}`;
}

const unmap = (ip: string) => (ip.startsWith('::ffff:') && net.isIPv4(ip.slice(7)) ? ip.slice(7) : ip);

export function ipAllowed(ip: string | undefined, entries: string[] | null | undefined): boolean {
  if (!entries || entries.length === 0) return true;
  if (!ip) return false;
  const addr = unmap(ip);
  const family = net.isIP(addr);
  if (!family) return false;
  const list = new net.BlockList();
  for (const e of entries) {
    const [a, b] = e.split('/');
    const f = net.isIP(a) === 6 ? 'ipv6' : 'ipv4';
    if (b === undefined) list.addAddress(a, f);
    else list.addSubnet(a, Number(b), f);
  }
  return list.check(addr, family === 6 ? 'ipv6' : 'ipv4');
}
