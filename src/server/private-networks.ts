/**
 * @file The ranges of IP addresses that are never on the internet: private
 * networks, this computer and link-local addresses. Shared by the webhooks'
 * address guard, which refuses them (`src/server/webhooks/address-guard.ts`),
 * and the setup's server check, which warns when a visitor seems to come
 * from one (`src/server/setup/checks.ts`).
 */
import { BlockList, isIP } from 'node:net';

/** Private IPv4 ranges, as network and prefix length. */
export const PRIVATE_IPV4: readonly (readonly [string, number])[] = [
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // shared address space (carrier-grade NAT)
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, where clouds serve their metadata (169.254.169.254)
  ['172.16.0.0', 12], // private, Docker's networks among them
  ['192.168.0.0', 16], // private
];

/** Private IPv6 ranges, as network and prefix length. */
export const PRIVATE_IPV6: readonly (readonly [string, number])[] = [
  ['fc00::', 7], // unique local, where some clouds serve their metadata (fd00:ec2::254)
  ['fe80::', 10], // link-local
];

/** The IPv4 ranges, in a list of their own: Node.js matches one family against the other's ranges. */
const ipv4 = new BlockList();
PRIVATE_IPV4.forEach(([network, prefix]) => ipv4.addSubnet(network, prefix, 'ipv4'));

/**
 * The IPv6 ranges, with the first /64 of all, which holds loopback: a
 * visitor's address is kept without its second half, so `::1` reads as `::`.
 */
const ipv6 = new BlockList();
PRIVATE_IPV6.forEach(([network, prefix]) => ipv6.addSubnet(network, prefix, 'ipv6'));
ipv6.addSubnet('::', 64, 'ipv6');

/**
 * Whether an address is on a private network or this computer.
 *
 * @param address - An IP address.
 * @returns Whether it is; `false` for text that isn't an address.
 */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) {
    return false;
  }
  return family === 4 ? ipv4.check(address, 'ipv4') : ipv6.check(address, 'ipv6');
}
