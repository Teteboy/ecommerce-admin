import { describe, expect, it } from 'vitest'
import {
  buildCurl,
  describeAction,
  envBlock,
  expiryFromDays,
  groupScopes,
  isSensitiveScope,
  parseIpList,
  relativePath,
  relativeTime,
  SCOPE_PRESETS,
  type OperationInfo,
  type ScopeInfo,
} from './aiIntegration'

const op = (o: Partial<OperationInfo>): OperationInfo => ({
  id: 'x',
  method: 'GET',
  path: '/api/v1/ai/status',
  summary: '',
  description: '',
  scope: null,
  idempotency: 'none',
  confirmation: null,
  fields: [],
  ...o,
})

const SCOPES: ScopeInfo[] = [
  { scope: 'products:read', description: '', readOnly: true },
  { scope: 'products:read_cost', description: '', readOnly: false },
  { scope: 'products:create', description: '', readOnly: false },
  { scope: 'orders:read', description: '', readOnly: true },
  { scope: 'customers:read', description: '', readOnly: true },
]

describe('groupScopes', () => {
  it('groups by resource in server order with readable labels', () => {
    const g = groupScopes(SCOPES)
    expect(g.map((x) => x.label)).toEqual(['Products', 'Orders', 'Customers'])
    expect(g[0].scopes.map((s) => s.scope)).toEqual(['products:read', 'products:read_cost', 'products:create'])
  })
  it('marks writes, cost prices and customer data as sensitive', () => {
    expect(SCOPES.filter(isSensitiveScope).map((s) => s.scope)).toEqual(['products:read_cost', 'products:create', 'customers:read'])
  })
  it('presets only use read scopes for the question-answering preset', () => {
    const answer = SCOPE_PRESETS.find((p) => p.id === 'answer')!
    expect(answer.scopes.every((s) => s.endsWith(':read'))).toBe(true)
  })
})

describe('buildCurl', () => {
  it('uses only placeholders, never a key value', () => {
    const c = buildCurl(op({}))
    expect(c).toBe('curl "$SCHEMACKOZO_API_URL/status" \\\n  -H "Authorization: Bearer $SCHEMACKOZO_API_KEY"')
    expect(c).not.toMatch(/skz_/)
  })
  it('adds method, idempotency key and the required JSON body', () => {
    const c = buildCurl(
      op({
        method: 'POST',
        path: '/api/v1/ai/inventory/{productId}/adjust',
        idempotency: 'required',
        fields: [
          { name: 'productId', in: 'path', type: 'string', required: true, description: '' },
          { name: 'type', in: 'body', type: 'string', required: true, description: '', enum: ['restock', 'adjustment'] },
          { name: 'quantity', in: 'body', type: 'integer', required: true, description: '' },
          { name: 'notes', in: 'body', type: 'string', required: false, description: '' },
        ],
      }),
    )
    expect(c).toContain('curl -X POST "$SCHEMACKOZO_API_URL/inventory/<productId>/adjust"')
    expect(c).toContain('-H "Idempotency-Key: $(uuidgen)"')
    expect(c).toContain(`-d '{"type":"restock","quantity":5}'`)
    expect(c).not.toContain('notes')
  })
  it('puts required query parameters in the URL', () => {
    const c = buildCurl(op({ path: '/api/v1/ai/reports/{type}', fields: [{ name: 'period', in: 'query', type: 'string', required: true, description: '', enum: ['daily'] }] }))
    expect(c).toContain('"$SCHEMACKOZO_API_URL/reports/<type>?period=daily"')
  })
  it('computes paths relative to the API base', () => {
    expect(relativePath('/api/v1/ai/products/{id}')).toBe('/products/{id}')
    expect(relativePath('/api/v1/ai')).toBe('/')
  })
})

describe('envBlock', () => {
  it('fills the URL and leaves the key as a placeholder', () => {
    expect(envBlock('https://shop.example.com/api/v1/ai')).toBe(
      'SCHEMACKOZO_API_URL=https://shop.example.com/api/v1/ai\nSCHEMACKOZO_API_KEY=<paste the key here>',
    )
  })
})

describe('parseIpList', () => {
  it('accepts IPv4, IPv6 and CIDR entries separated by commas, spaces or lines', () => {
    const r = parseIpList('203.0.113.7, 10.0.0.0/8\n2001:db8::/32  ::1')
    expect(r.entries).toEqual(['203.0.113.7', '10.0.0.0/8', '2001:db8::/32', '::1'])
    expect(r.invalid).toEqual([])
  })
  it('reports entries the server would refuse', () => {
    expect(parseIpList('not-an-ip 10.0.0.0/33 1.2.3 256.1.1.1 2001:db8::/129 1.2.3.4/8/1 1::2::3').invalid).toEqual([
      'not-an-ip',
      '10.0.0.0/33',
      '1.2.3',
      '256.1.1.1',
      '2001:db8::/129',
      '1.2.3.4/8/1',
      '1::2::3',
    ])
  })
  it('removes duplicates and empty input', () => {
    expect(parseIpList(' 1.1.1.1,1.1.1.1 ').entries).toEqual(['1.1.1.1'])
    expect(parseIpList('').entries).toEqual([])
  })
})

describe('expiryFromDays and relativeTime', () => {
  const now = new Date('2026-12-09T10:00:00Z')
  it('returns null for no expiry and a future end-of-day otherwise', () => {
    expect(expiryFromDays(null, now)).toBeNull()
    const e = new Date(expiryFromDays(30, now)!)
    expect(e.getTime()).toBeGreaterThan(now.getTime() + 29 * 864e5)
    expect(e.getTime()).toBeLessThan(now.getTime() + 32 * 864e5)
  })
  it('describes past and future times', () => {
    expect(relativeTime(null)).toBe('never')
    expect(relativeTime('2026-12-09T09:57:00Z', now.getTime(), 'en')).toBe('3 minutes ago')
    expect(relativeTime('2026-12-14T10:00:00Z', now.getTime(), 'en')).toBe('in 5 days')
    expect(relativeTime('2026-12-09T09:59:50Z', now.getTime(), 'en')).toBe('just now')
    expect(relativeTime('garbage', now.getTime())).toBe('—')
  })
})

describe('describeAction', () => {
  it('names key lifecycle events, writes and refusals in plain words', () => {
    expect(describeAction({ action: 'ai_key.revoked', details: { reason: 'laptop lost' } })).toBe('Key revoked: laptop lost')
    expect(describeAction({ action: 'ai_key.rotated', details: { graceHours: 24 } })).toBe('Key rotated, old key valid for 24 h')
    expect(describeAction({ action: 'ai.scope', details: { required: 'orders:update' } })).toBe('Refused: needs the orders:update permission')
    expect(describeAction({ action: 'ai.auth', details: { reason: 'ip_not_allowed' } })).toBe('Refused: ip not allowed')
    expect(describeAction({ action: 'inventory.adjusted', details: null })).toBe('Stock adjusted')
    expect(describeAction({ action: 'something.new', details: null })).toBe('Something new')
  })
})
