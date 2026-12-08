import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import {
  analyticsToken,
  apiOrigin,
  fillHeaders,
  finalize,
  inlineScriptHashes,
  preloadCode,
  preloadScript,
} from '../scripts/finalize.ts'

// sha256 of "a", base64
const HASH_A = "'sha256-ypeBEsobvcr6wjGzmiPcTaeG7/gUfE5yuYB3ha/uSLs='"

describe('inlineScriptHashes', () => {
  it('hashes inline scripts only, once each', () => {
    const html = '<script>a</script><script src="/x.js"></script><script type="module">a</script>'
    expect(inlineScriptHashes(html)).toEqual([HASH_A])
  })
  it('skips JSON-LD data blocks', () => {
    expect(inlineScriptHashes('<script type="application/ld+json">{"a":1}</script><script>a</script>')).toEqual([
      HASH_A,
    ])
  })
})

const TEMPLATE =
  '/*\n  Content-Security-Policy: script-src __SCRIPT_HASHES__; connect-src __API_ORIGIN__\n  __X_ROBOTS_TAG__\n  Other: x\n'

describe('fillHeaders', () => {
  const opts = { scriptHashes: [HASH_A, "'sha256-b'"], apiOrigin: 'https://api.example', noindex: true }

  it('fills hashes, API origin and the noindex header', () => {
    const out = fillHeaders(TEMPLATE, opts)
    expect(out).toContain(`script-src ${HASH_A} 'sha256-b'; connect-src https://api.example`)
    expect(out).toContain('  X-Robots-Tag: noindex\n  Other: x')
  })
  it('drops the robots line for an indexable build', () => {
    const out = fillHeaders(TEMPLATE, { ...opts, noindex: false })
    expect(out).not.toContain('X-Robots-Tag')
    expect(out).not.toContain('__X_ROBOTS_TAG__')
  })
  it('fails without a placeholder or with a line over the limit', () => {
    expect(() => fillHeaders('nothing', opts)).toThrow('no __SCRIPT_HASHES__')
    expect(() => fillHeaders(TEMPLATE, { ...opts, scriptHashes: ["'x'".repeat(1000)] })).toThrow('limit 2000')
  })
})

describe('finalize', () => {
  const build = () => {
    const dir = mkdtempSync(join(tmpdir(), 'web-'))
    for (const p of ['404', 'en/404', 'address', 'en/address']) {
      mkdirSync(join(dir, p), { recursive: true })
      writeFileSync(join(dir, p, 'index.html'), '<html><head></head><script>a</script></html>')
    }
    writeFileSync(join(dir, 'en/index.html'), '<head></head><main>en home</main>') // a page dir that holds other pages
    writeFileSync(join(dir, 'index.html'), 'spa shell')
    writeFileSync(join(dir, '_headers'), TEMPLATE)
    return dir
  }

  it('names the 404 and other pages, drops the SPA shell and fills the CSP hashes', () => {
    const dir = build()
    finalize(dir, {})
    expect(existsSync(join(dir, '404.html'))).toBe(true)
    expect(existsSync(join(dir, 'en/404.html'))).toBe(true)
    expect(existsSync(join(dir, '404'))).toBe(false)
    expect(existsSync(join(dir, 'index.html'))).toBe(false)
    // Every page is a file: /address is served without a redirect to /address/ (Static Assets html_handling).
    expect(existsSync(join(dir, 'address.html'))).toBe(true)
    expect(existsSync(join(dir, 'en/address.html'))).toBe(true)
    expect(existsSync(join(dir, 'en/address'))).toBe(false)
    // /en/ stays en/index.html: an en.html would be served at /en, against `/en /en/ 301` in _redirects (a loop).
    expect(existsSync(join(dir, 'en/index.html'))).toBe(true)
    expect(existsSync(join(dir, 'en.html'))).toBe(false)
    const headers = readFileSync(join(dir, '_headers'), 'utf8')
    expect(headers).toContain(`script-src ${HASH_A}`)
    expect(headers).toContain('connect-src https://vaultme-api-staging.gurwo1007.workers.dev') // default origin
    expect(headers).toContain('X-Robots-Tag: noindex') // default: not production
  })

  it('serves production indexable with its own API origin, and rejects a bad origin', () => {
    const dir = build()
    finalize(dir, { WEB_ENV: 'production', WEB_API_ORIGIN: 'https://api.vaultme.stack-line.dev' })
    const headers = readFileSync(join(dir, '_headers'), 'utf8')
    expect(headers).toContain('connect-src https://api.vaultme.stack-line.dev')
    expect(headers).not.toContain('X-Robots-Tag')
    expect(() => finalize(build(), { WEB_API_ORIGIN: "http://x; script-src 'unsafe-inline'" })).toThrow('https origin')
  })

  // #492: the default origin is the staging API. A production build must name its own, or it would read staging.
  it('refuses a production build that would call the staging API', () => {
    const staging = 'https://vaultme-api-staging.gurwo1007.workers.dev'
    const production = { WEB_ENV: 'production' }
    expect(() => apiOrigin(production)).toThrow('staging API') // vite.config.ts calls this when the build starts
    const dir = build()
    expect(() => finalize(dir, production)).toThrow('staging API') // WEB_API_ORIGIN unset
    expect(existsSync(join(dir, '404/index.html'))).toBe(true) // it threw before it renamed or deleted anything
    expect(existsSync(join(dir, 'index.html'))).toBe(true)
    expect(() => finalize(build(), { ...production, WEB_API_ORIGIN: staging })).toThrow('staging API')
    expect(() => apiOrigin({ ...production, WEB_API_ORIGIN: staging.toUpperCase() })).toThrow('staging API') // host names ignore case
    expect(() => apiOrigin({ ...production, WEB_API_ORIGIN: `${staging}.` })).toThrow('staging API') // a trailing dot is the same host
    expect(apiOrigin({ ...production, WEB_API_ORIGIN: 'https://api.vaultme.stack-line.dev' })).toBe(
      'https://api.vaultme.stack-line.dev',
    )
    expect(apiOrigin({})).toBe(staging) // staging and local builds keep the default
  })

  it('accepts no analytics token or a 32-hex one, and rejects anything else', () => {
    expect(analyticsToken({})).toBe('')
    expect(analyticsToken({ WEB_ANALYTICS_TOKEN: 'a'.repeat(32) })).toBe('a'.repeat(32))
    expect(() => analyticsToken({ WEB_ANALYTICS_TOKEN: `x"} onload=1` })).toThrow('32 hex')
  })

  it('adds the beacon to every page only when a token is set, with an unchanged script-src hash set', () => {
    const token = 'a'.repeat(32)
    const dir = build()
    finalize(dir, { WEB_ANALYTICS_TOKEN: token })
    for (const f of ['404.html', 'en/404.html'])
      expect(readFileSync(join(dir, f), 'utf8')).toContain(
        `<script defer fetchpriority="low" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${token}"}'></script></head>`,
      )
    const plain = build()
    finalize(plain, {})
    expect(readFileSync(join(plain, '404.html'), 'utf8')).not.toContain('cloudflareinsights')
    expect(readFileSync(join(dir, '_headers'), 'utf8')).toBe(readFileSync(join(plain, '_headers'), 'utf8'))
  })

  it('never adds the beacon to a production build', () => {
    const dir = build()
    finalize(dir, {
      WEB_ENV: 'production',
      WEB_API_ORIGIN: 'https://api.vaultme.stack-line.dev', // a production build has its own API (#492)
      WEB_ANALYTICS_TOKEN: 'a'.repeat(32),
    })
    expect(readFileSync(join(dir, '404.html'), 'utf8')).not.toContain('cloudflareinsights')
  })

  it('keeps a prerendered landing page at index.html', () => {
    const dir = build()
    writeFileSync(join(dir, 'index.html'), '<html><main>landing</main></html>')
    finalize(dir, {})
    expect(existsSync(join(dir, 'index.html'))).toBe(true)
  })

  it('fails when a prerendered 404 is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'web-'))
    expect(() => finalize(dir, {})).toThrow('missing prerendered')
  })
})

// #504: a /tx link with a valid hash starts loading the lazy API chunk while the page boots, not when the hash is read.
describe('tx preload', () => {
  const withTx = (assets: string[]) => {
    const dir = mkdtempSync(join(tmpdir(), 'web-'))
    for (const p of ['404', 'en/404', 'tx', 'en/tx']) {
      mkdirSync(join(dir, p), { recursive: true })
      writeFileSync(join(dir, p, 'index.html'), '<html><head></head><main>x</main></html>')
    }
    mkdirSync(join(dir, 'assets'))
    for (const a of assets) writeFileSync(join(dir, 'assets', a), '')
    writeFileSync(join(dir, '_headers'), TEMPLATE)
    return dir
  }
  const HASH = '0x' + 'ab'.repeat(32)

  it('adds a script to both /tx pages that preloads the client chunk only for a valid hash, preconnects the API, and hashes it for the CSP', () => {
    const dir = withTx(['client-ABC123.js', 'tx-X.js'])
    finalize(dir, {})
    for (const f of ['tx.html', 'en/tx.html']) {
      const html = readFileSync(join(dir, f), 'utf8')
      expect(html).toContain(
        '<link rel="preconnect" href="https://vaultme-api-staging.gurwo1007.workers.dev" crossorigin>',
      )
      expect(html).toContain(preloadScript(['/assets/client-ABC123.js']))
      expect(html).not.toContain('tx-X.js')
    }
    expect(readFileSync(join(dir, '_headers'), 'utf8')).toContain("'sha256-")
  })
  it('adds the client chunk preload (40-hex address) and API preconnect to both /address pages when assets exist', () => {
    const dir = mkdtempSync(join(tmpdir(), 'web-'))
    for (const p of ['404', 'en/404', 'address', 'en/address']) {
      mkdirSync(join(dir, p), { recursive: true })
      writeFileSync(join(dir, p, 'index.html'), '<html><head></head><main>x</main></html>')
    }
    mkdirSync(join(dir, 'assets'))
    writeFileSync(join(dir, 'assets', 'client-ABC123.js'), '')
    writeFileSync(join(dir, '_headers'), TEMPLATE)
    finalize(dir, {})
    for (const f of ['address.html', 'en/address.html']) {
      const html = readFileSync(join(dir, f), 'utf8')
      expect(html).toContain(
        '<link rel="preconnect" href="https://vaultme-api-staging.gurwo1007.workers.dev" crossorigin>',
      )
      expect(html).toContain(preloadScript(['/assets/client-ABC123.js'], 40))
    }
  })
  it('the script preloads for a valid 32-byte hash and does nothing for anything else', () => {
    const run = (hash: string) => {
      const links: string[] = []
      const document = {
        createElement: () => ({}) as Record<string, string>,
        head: { append: (l: Record<string, string>) => links.push(`${l.rel ?? ''} ${l.href ?? ''}`) },
      }
      runInNewContext(preloadCode(['/assets/client-ABC123.js']), { document, location: { hash } })
      return links
    }
    expect(run('#' + HASH)).toEqual(['modulepreload /assets/client-ABC123.js'])
    expect(run('#0x12')).toEqual([])
    expect(run('')).toEqual([])
    expect(run('#%E0%A4%A')).toEqual([]) // bad percent-encoding does not throw
  })
  it('fails the build when the /tx page exists and the client chunk does not', () => {
    expect(() => finalize(withTx(['tx-X.js']), {})).toThrow('client chunk')
  })
})
