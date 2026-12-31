import { describe, expect, it } from 'vitest'
import { isIpcChannel, isLocalUrl } from './security'

describe('certificate exceptions', () => {
  it.each(['https://localhost:3000', 'https://pos.local/x', 'wss://192.168.1.20', 'https://10.0.0.4', 'https://172.20.1.1', 'https://127.0.0.1', 'https://[::1]:3000'])(
    'allows self-signed certificates on %s', (url) => expect(isLocalUrl(url)).toBe(true))
  it.each(['https://api.example.com', 'https://localhost.example.com', 'https://192.168.1.20.example.com', 'https://172.32.0.1', 'https://8.8.8.8', 'https://fd.example.com', 'nonsense'])(
    'refuses bad certificates on %s', (url) => expect(isLocalUrl(url)).toBe(false))
})
it('only known IPC channels are reachable from the page', () => {
  expect(isIpcChannel('print:kot')).toBe(true)
  expect(isIpcChannel('fs:read')).toBe(false)
})
