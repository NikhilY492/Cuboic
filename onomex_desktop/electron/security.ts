/** The only channels the page may call; everything else stays in the main process. */
const IPC_CHANNELS = [
  'auth:store-token',
  'auth:get-token',
  'auth:clear-token',
  'print:get-printers',
  'print:kot',
  'print:receipt',
]

export const isIpcChannel = (channel: string) => IPC_CHANNELS.includes(channel)

/**
 * Backends on this computer or the restaurant's own network often use a
 * self-signed certificate. Anything on the internet must have a valid one.
 */
export function isLocalUrl(url: string): boolean {
  let host: string
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return false
  }
  if (host.startsWith('[')) {
    const ip = host.slice(1, -1)
    return ip === '::1' || /^f[cd][0-9a-f]{2}:/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip)
  }
  if (host === 'localhost' || /\.(localhost|local)$/.test(host)) return true
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false
  const [a, b] = host.split('.').map(Number)
  return (
    a === 127 ||
    a === 10 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254)
  )
}
