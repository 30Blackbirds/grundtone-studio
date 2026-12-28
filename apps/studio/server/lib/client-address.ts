import { isIPv6 } from 'node:net'
import type { H3Event } from 'h3'

const PRIVATE =
  /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/i

/**
 * The network address to count a caller by. A visitor can write anything in
 * `X-Forwarded-For`, so it is read only when the connection comes from a private
 * address (a reverse proxy), and then only the last entry: the one that proxy
 * added itself.
 *
 * An IPv6 visitor is counted by network (/64): one connection usually has all
 * the addresses in it, and could otherwise use a new one for every request.
 */
export function clientAddress(event: H3Event): string {
  const { socket, headers } = event.node.req
  const peer = unmapped(socket?.remoteAddress ?? '')
  if (!peer) return 'unknown'
  if (!PRIVATE.test(peer)) return network(peer)
  const forwarded = [headers['x-forwarded-for'] ?? []].flat().join(',')
  return network(unmapped(forwarded.split(',').at(-1)?.trim() || peer))
}

const unmapped = (address: string): string => address.replace(/^::ffff:(?=\d+\.)/i, '')

function network(address: string): string {
  if (!isIPv6(address)) return address
  const [head = '', tail] = address.replace(/%.*$/, '').toLowerCase().split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length)
  const groups = [...left, ...Array<string>(zeros).fill('0'), ...right]
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`
}
