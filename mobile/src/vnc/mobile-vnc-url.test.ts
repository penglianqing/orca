import { describe, expect, it } from 'vitest'
import {
  getMobileVncHostLabel,
  isAllowedMobileVncNavigationUrl,
  normalizeMobileVncUrl,
  resolveAllowedMobileVncNavigationUrl
} from './mobile-vnc-url'

describe('normalizeMobileVncUrl', () => {
  it('accepts https and http URLs and preserves query parameters and fragments', () => {
    const deepConnect =
      '  https://vnc.example.com:33000/?view=deep-connect&connect=host-123&type=vnc#pane  '
    expect(normalizeMobileVncUrl(deepConnect)).toEqual({
      ok: true,
      url: 'https://vnc.example.com:33000/?view=deep-connect&connect=host-123&type=vnc#pane',
      host: 'vnc.example.com'
    })

    expect(normalizeMobileVncUrl('http://127.0.0.1:8080/vnc.html?autoconnect=1')).toEqual({
      ok: true,
      url: 'http://127.0.0.1:8080/vnc.html?autoconnect=1',
      host: '127.0.0.1'
    })
  })

  it('defaults bare hosts and host:port paths to https://', () => {
    expect(
      normalizeMobileVncUrl('termix.example.com:33000/?view=deep-connect&connect=a&type=vnc')
    ).toEqual({
      ok: true,
      url: 'https://termix.example.com:33000/?view=deep-connect&connect=a&type=vnc',
      host: 'termix.example.com'
    })

    expect(normalizeMobileVncUrl('localhost:6080/vnc')).toEqual({
      ok: true,
      url: 'https://localhost:6080/vnc',
      host: 'localhost'
    })
  })

  it('rejects empty, malformed, and unsafe schemes', () => {
    expect(normalizeMobileVncUrl('   ')).toEqual({ ok: false, reason: 'empty' })
    expect(normalizeMobileVncUrl('not a url')).toEqual({ ok: false, reason: 'invalid' })
    expect(normalizeMobileVncUrl('/relative/path')).toEqual({ ok: false, reason: 'invalid' })

    for (const unsafe of [
      'javascript:alert(1)',
      'JAVASCRIPT:void(0)',
      'file:///etc/passwd',
      'data:text/html,<h1>hi</h1>',
      'blob:https://example.com/uuid',
      'about:blank',
      'ftp://example.com/file',
      'ws://example.com:5900'
    ]) {
      expect(normalizeMobileVncUrl(unsafe)).toEqual({ ok: false, reason: 'unsafe_scheme' })
    }
  })
})

describe('getMobileVncHostLabel', () => {
  it('extracts clean hostnames for valid http/https URLs', () => {
    expect(getMobileVncHostLabel('https://vnc.example.com:33000/?view=deep-connect')).toBe(
      'vnc.example.com'
    )
    expect(getMobileVncHostLabel('http://127.0.0.1:8080/vnc')).toBe('127.0.0.1')
    expect(getMobileVncHostLabel('javascript:alert(1)')).toBeNull()
    expect(getMobileVncHostLabel(null)).toBeNull()
  })
})

describe('resolveAllowedMobileVncNavigationUrl', () => {
  it('allows absolute and relative http/https targets and blocks unsafe schemes', () => {
    expect(
      resolveAllowedMobileVncNavigationUrl(
        'https://vnc.example.com:33000/shell?id=1',
        'https://vnc.example.com:33000/?view=deep-connect'
      )
    ).toBe('https://vnc.example.com:33000/shell?id=1')

    expect(
      resolveAllowedMobileVncNavigationUrl(
        '/terminal/session?id=42',
        'https://vnc.example.com:33000/?view=deep-connect'
      )
    ).toBe('https://vnc.example.com:33000/terminal/session?id=42')

    expect(isAllowedMobileVncNavigationUrl('javascript:alert(1)')).toBe(false)
    expect(isAllowedMobileVncNavigationUrl('file:///etc/passwd')).toBe(false)
    expect(isAllowedMobileVncNavigationUrl('data:text/html,hi')).toBe(false)
    expect(isAllowedMobileVncNavigationUrl('about:blank')).toBe(false)
    expect(isAllowedMobileVncNavigationUrl('tel:123456')).toBe(false)
  })
})
