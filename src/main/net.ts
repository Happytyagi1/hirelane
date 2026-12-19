/** This computer, or a device in the home or office network. Job sites have no business there. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  return /^(localhost|.*\.(localhost|local|internal|lan|home\.arpa))$/.test(host) ||
    (/^\d+(\.\d+){3}$/.test(host) && /^(0|10|127)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)) ||
    // Real job sites do not use bare IPv6 addresses.
    host.startsWith('[')
}

export const isWebLink = (url: unknown): url is string =>
  typeof url === 'string' && /^https?:\/\//i.test(url) && URL.canParse(url)
