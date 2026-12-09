/**
 * Pure helpers for the AI integration page: scope grouping, presets, request examples and
 * input checks. Kept free of Vue so they can be unit-tested.
 *
 * Examples only ever contain the placeholders $SCHEMACKOZO_API_URL and $SCHEMACKOZO_API_KEY,
 * never a real key.
 */
import { getLocale } from './format'

/**
 * Optional translator, registered by the i18n setup. Without one (unit tests, or a missing
 * message) the English text written here is used, so these helpers stay free of Vue.
 */
export type AiTranslator = (key: string, params: Record<string, unknown>) => string | null
let translator: AiTranslator = () => null
export function setAiTranslator(fn: AiTranslator) {
  translator = fn
}
function L(key: string, english: string, params: Record<string, unknown> = {}): string {
  return translator(key, params) ?? english.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? ''))
}

export interface ScopeInfo {
  scope: string
  description: string
  readOnly: boolean
}

export interface OperationField {
  name: string
  in: 'path' | 'query' | 'body'
  type: 'string' | 'integer' | 'number' | 'boolean' | 'array' | 'object'
  required: boolean
  description: string
  enum?: string[]
}

export interface OperationInfo {
  id: string
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  path: string
  summary: string
  description: string
  scope: string | null
  idempotency: 'required' | 'optional' | 'none'
  confirmation: string | null
  fields: OperationField[]
}

export interface AiMeta {
  apiVersion: string
  baseUrl: string
  baseUrlIsConfigured: boolean
  rateLimitPerMinute: number
  activeKeys: number
  lastActivity: string | null
  scopes: ScopeInfo[]
  operations: OperationInfo[]
}

export interface ApiKeyRecord {
  id: string
  name: string
  prefix: string
  scopes: string[]
  allowedIps: string[] | null
  expiresAt: string | null
  revokedAt: string | null
  revokedReason: string | null
  lastUsedAt: string | null
  lastUsedIp: string | null
  createdAt: string
  createdBy: { id: string; email: string } | null
  rotatedFrom: string | null
  status: 'active' | 'expired' | 'revoked'
}

export interface ActivityRow {
  occurred_at: string
  action: string
  outcome: string
  target_type: string | null
  target_id: string | null
  details: Record<string, unknown> | null
  key_name: string | null
  prefix: string | null
}

export const API_URL_VAR = 'SCHEMACKOZO_API_URL'
export const API_KEY_VAR = 'SCHEMACKOZO_API_KEY'

const RESOURCE_LABELS: Record<string, string> = {
  products: 'Products',
  orders: 'Orders',
  customers: 'Customers',
  inventory: 'Inventory',
  analytics: 'Analytics',
  reports: 'Reports',
}

export const resourceOf = (scope: string) => scope.split(':')[0]
export const resourceLabel = (resource: string) =>
  RESOURCE_LABELS[resource] ? L(`ai.resource.${resource}`, RESOURCE_LABELS[resource]) : resource.charAt(0).toUpperCase() + resource.slice(1)

/** The server's scope description, translated when the dashboard has a translation for that scope. */
export const scopeDescription = (s: ScopeInfo) => L(`ai.scopeText.${s.scope.replace(/:/g, '_')}`, s.description)

/** Label and description of a preset, in the dashboard language. */
export const presetText = (p: { id: string; label: string; description: string }) => ({
  label: L(`ai.preset.${p.id}.label`, p.label),
  description: L(`ai.preset.${p.id}.description`, p.description),
})

/** Scopes grouped by resource, in the order the server lists them. */
export function groupScopes(scopes: ScopeInfo[]): { resource: string; label: string; scopes: ScopeInfo[] }[] {
  const groups = new Map<string, ScopeInfo[]>()
  for (const s of scopes) {
    const r = resourceOf(s.scope)
    if (!groups.has(r)) groups.set(r, [])
    groups.get(r)!.push(s)
  }
  return [...groups.entries()].map(([resource, list]) => ({ resource, label: resourceLabel(resource), scopes: list }))
}

/** Starting points for the create dialog; the administrator can still tick or untick any scope. */
export const SCOPE_PRESETS: { id: string; label: string; description: string; scopes: string[] }[] = [
  {
    id: 'answer',
    label: 'Answer questions',
    description: 'Read products, orders, stock, analytics and reports. No changes.',
    scopes: ['products:read', 'orders:read', 'inventory:read', 'analytics:read', 'reports:read'],
  },
  {
    id: 'catalogue',
    label: 'Maintain the catalogue',
    description: 'Read everything above, create and edit products, adjust stock.',
    scopes: ['products:read', 'products:create', 'products:update', 'inventory:read', 'inventory:update', 'analytics:read'],
  },
  {
    id: 'orders',
    label: 'Process orders',
    description: 'Read orders and customer details, move orders through their statuses.',
    scopes: ['orders:read', 'orders:update', 'customers:read', 'products:read', 'inventory:read'],
  },
]

/** Scopes that let a key change data or see sensitive figures; the dialog marks them. */
export const isSensitiveScope = (s: ScopeInfo) => !s.readOnly || s.scope === 'products:read_cost' || s.scope === 'customers:read'

/** Path of an operation relative to the API base URL (the value of SCHEMACKOZO_API_URL). */
export function relativePath(path: string): string {
  const i = path.indexOf('/api/v1/ai')
  const rest = i >= 0 ? path.slice(i + '/api/v1/ai'.length) : path
  return rest || '/'
}

function sampleValue(f: OperationField): unknown {
  if (f.enum?.length) return f.enum[0]
  switch (f.type) {
    case 'integer':
      return f.name.toLowerCase().includes('quantity') ? 5 : 1
    case 'number':
      return 10
    case 'boolean':
      return true
    case 'array':
      return []
    case 'object':
      return {}
    default:
      return `<${f.name}>`
  }
}

/** A runnable curl example for an operation, using the environment variable placeholders only. */
export function buildCurl(op: OperationInfo): string {
  const path = relativePath(op.path).replace(/\{(\w+)\}/g, '<$1>')
  const query = op.fields.filter((f) => f.in === 'query' && f.required)
  const qs = query.length ? '?' + query.map((f) => `${f.name}=${encodeURIComponent(String(sampleValue(f)))}`).join('&') : ''
  const lines = [`curl${op.method === 'GET' ? '' : ` -X ${op.method}`} "$${API_URL_VAR}${path}${qs}"`, `  -H "Authorization: Bearer $${API_KEY_VAR}"`]
  if (op.idempotency !== 'none') lines.push('  -H "Idempotency-Key: $(uuidgen)"')
  const bodyFields = op.fields.filter((f) => f.in === 'body' && f.required)
  if (bodyFields.length) {
    const body = Object.fromEntries(bodyFields.map((f) => [f.name, sampleValue(f)]))
    lines.push('  -H "Content-Type: application/json"')
    lines.push(`  -d '${JSON.stringify(body)}'`)
  }
  return lines.join(' \\\n')
}

/** The two values an agent needs, with the key left as a placeholder. */
export function envBlock(baseUrl: string): string {
  return `${API_URL_VAR}=${baseUrl}\n${API_KEY_VAR}=<${L('ai.envPlaceholder', 'paste the key here')}>`
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/
const IPV6 = /^[0-9a-f:]+(:\d+\.\d+\.\d+\.\d+)?$/i

/** Splits the allow-list text box (commas, spaces or new lines) and reports entries that cannot be valid. */
export function parseIpList(text: string): { entries: string[]; invalid: string[] } {
  const entries = text
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const invalid = entries.filter((e) => {
    const [addr, bits, extra] = e.split('/')
    if (extra !== undefined) return true
    const v4 = IPV4.test(addr)
    const v6 = !v4 && addr.includes(':') && IPV6.test(addr) && (addr.match(/::/g) ?? []).length <= 1
    if (!v4 && !v6) return true
    if (bits === undefined) return false
    if (!/^\d{1,3}$/.test(bits)) return true
    return Number(bits) > (v4 ? 32 : 128)
  })
  return { entries: [...new Set(entries)], invalid }
}

/** ISO timestamp for "expires in N days", at the end of that day in local time; null for no expiry. */
export function expiryFromDays(days: number | null, now = new Date()): string | null {
  if (!days) return null
  const d = new Date(now)
  d.setDate(d.getDate() + days)
  d.setHours(23, 59, 59, 0)
  return d.toISOString()
}

/** "3 minutes ago", "in 5 days"; falls back to "never" for null. */
export function relativeTime(value: string | null | undefined, now = Date.now(), locale: string = getLocale()): string {
  if (!value) return L('ai.time.never', 'never')
  const diff = new Date(value).getTime() - now
  if (Number.isNaN(diff)) return '—'
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const abs = Math.abs(diff)
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 365 * 864e5],
    ['month', 30 * 864e5],
    ['day', 864e5],
    ['hour', 36e5],
    ['minute', 6e4],
  ]
  for (const [unit, ms] of units) if (abs >= ms) return rtf.format(Math.round(diff / ms), unit)
  return diff < 0 ? L('ai.time.justNow', 'just now') : L('ai.time.underMinute', 'in under a minute')
}

/** Plain-language label for an audit action shown in the activity list. */
export function describeAction(row: Pick<ActivityRow, 'action' | 'details'>): string {
  const d = row.details ?? {}
  switch (row.action) {
    case 'ai_key.created':
      return L('ai.event.keyCreated', 'Key created')
    case 'ai_key.revoked':
      return d.reason ? L('ai.event.keyRevokedReason', 'Key revoked: {reason}', { reason: String(d.reason) }) : L('ai.event.keyRevoked', 'Key revoked')
    case 'ai_key.rotated':
      return L('ai.event.keyRotated', 'Key rotated, old key valid for {hours} h', { hours: Number(d.graceHours ?? 0) })
    case 'product.created':
      return L('ai.event.productCreated', 'Product created')
    case 'product.updated':
      return L('ai.event.productUpdated', 'Product updated')
    case 'product.deleted':
      return L('ai.event.productDeleted', 'Product deleted')
    case 'product.archived':
      return L('ai.event.productArchived', 'Product archived')
    case 'order.status.changed':
      return L('ai.event.orderStatus', 'Order status changed')
    case 'inventory.adjusted':
      return L('ai.event.stockAdjusted', 'Stock adjusted')
    case 'ai.auth':
      return L('ai.event.refused', 'Refused: {reason}', {
        reason: d.reason ? L(`ai.authReason.${String(d.reason)}`, String(d.reason).replace(/_/g, ' ')) : L('ai.event.invalidKey', 'invalid key'),
      })
    case 'ai.scope':
      return L('ai.event.needsScope', 'Refused: needs the {scope} permission', { scope: String(d.required ?? 'missing') })
    default: {
      const s = row.action.replace(/[._]/g, ' ')
      return s.charAt(0).toUpperCase() + s.slice(1)
    }
  }
}
