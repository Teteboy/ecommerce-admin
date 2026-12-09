<template>
  <div>
    <PageHeader
      title="AI integration"
      subtitle="Let AI agents work on this store through a secure API. Each agent gets its own key with only the permissions it needs, and every change it makes is recorded."
    >
      <v-btn variant="outlined" prepend-icon="mdi-download" :disabled="!meta" :loading="downloading" @click="downloadOpenApi">OpenAPI file</v-btn>
      <v-btn color="primary" prepend-icon="mdi-key-plus" :disabled="!meta" @click="createOpen = true">Create API key</v-btn>
    </PageHeader>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-6">
      {{ loadError }}
      <template #append><v-btn variant="text" @click="load">Try again</v-btn></template>
    </v-alert>

    <v-row class="mb-2">
      <v-col cols="12" md="6">
        <section class="skz-endpoint" aria-labelledby="endpoint-title">
          <div class="d-flex align-center justify-space-between flex-wrap ga-2 mb-2">
            <h2 id="endpoint-title" class="skz-card-title">API address</h2>
            <span class="skz-endpoint__version">Version {{ meta?.apiVersion ?? '…' }}</span>
          </div>
          <CodeBlock :code="meta?.baseUrl ?? 'Loading…'" label="API address" />
          <p v-if="meta && !meta.baseUrlIsConfigured" class="skz-endpoint__warn">
            This address was guessed from your browser. Set <span class="skz-code">PUBLIC_API_URL</span> in the server's
            <span class="skz-code">.env</span> to the public HTTPS address so agents and this page use the right one.
          </p>
          <p v-else class="skz-endpoint__note">Agents send each request here with their key in the Authorization header.</p>
        </section>
      </v-col>
      <v-col cols="6" md="3">
        <StatTile label="Active keys" :value="meta ? formatNumber(meta.activeKeys) : '…'" :tone="meta?.activeKeys ? 'live' : 'neutral'">
          {{ meta?.activeKeys ? `${formatNumber(keys.length)} issued in total` : 'No agent can connect yet' }}
        </StatTile>
      </v-col>
      <v-col cols="6" md="3">
        <StatTile label="Last agent request" :value="meta ? relativeTime(meta.lastActivity) : '…'" :tone="recentlyActive ? 'ok' : 'neutral'">
          {{ meta?.lastActivity ? business.date(meta.lastActivity, true) : 'No key has been used yet' }}
        </StatTile>
      </v-col>
    </v-row>

    <v-card class="dashboard-card">
      <v-tabs v-model="tab" color="primary" class="skz-tabs" show-arrows>
        <v-tab value="keys">Keys</v-tab>
        <v-tab value="connect">Connect an agent</v-tab>
        <v-tab value="operations">Operations</v-tab>
        <v-tab value="activity">Activity</v-tab>
      </v-tabs>
      <v-divider />

      <v-window v-model="tab">
        <!-- Keys -->
        <v-window-item value="keys">
          <div class="pa-4 pa-sm-6">
            <div class="d-flex align-center flex-wrap ga-4 mb-2">
              <v-switch v-model="showInactive" color="primary" hide-details density="compact" label="Show revoked and expired keys" />
            </div>
            <v-data-table
              :headers="keyHeaders"
              :items="visibleKeys"
              :loading="loading"
              item-value="id"
              :items-per-page="-1"
              hide-default-footer
              class="transparent-table"
            >
              <template #item.name="{ item }">
                <div class="py-2">
                  <div class="font-weight-medium">{{ item.name }}</div>
                  <div class="skz-code text-medium-emphasis">skz_{{ item.prefix }}_…</div>
                </div>
              </template>
              <template #item.scopes="{ item }">
                <div class="d-flex flex-wrap ga-1 py-2" style="max-width: 340px">
                  <v-chip v-for="s in item.scopes" :key="s" size="x-small" variant="tonal" :color="scopeIsWrite(s) ? 'warning' : undefined" class="skz-code">
                    {{ s }}
                  </v-chip>
                </div>
              </template>
              <template #item.status="{ item }">
                <v-chip size="small" variant="flat" :color="STATUS_COLOR[item.status]">{{ humanize(item.status) }}</v-chip>
                <div v-if="item.status === 'active' && item.expiresAt" class="text-caption text-medium-emphasis mt-1">
                  Expires {{ relativeTime(item.expiresAt) }}
                </div>
                <div v-else-if="item.status === 'active'" class="text-caption text-medium-emphasis mt-1">No expiry</div>
              </template>
              <template #item.lastUsedAt="{ item }">
                <div>{{ relativeTime(item.lastUsedAt) }}</div>
                <div v-if="item.lastUsedIp" class="text-caption text-medium-emphasis">from {{ item.lastUsedIp }}</div>
              </template>
              <template #item.allowedIps="{ item }">
                <span v-if="item.allowedIps?.length" class="skz-code">{{ item.allowedIps.join(', ') }}</span>
                <span v-else class="text-medium-emphasis">Any address</span>
              </template>
              <template #item.createdAt="{ item }">
                <div>{{ business.date(item.createdAt) }}</div>
                <div class="text-caption text-medium-emphasis">{{ item.createdBy?.email ?? 'Removed user' }}</div>
              </template>
              <template #item.actions="{ item }">
                <v-menu v-if="item.status === 'active'">
                  <template #activator="{ props }">
                    <v-btn icon variant="text" size="small" v-bind="props" :aria-label="`Actions for ${item.name}`">
                      <v-icon>mdi-dots-vertical</v-icon>
                    </v-btn>
                  </template>
                  <v-list density="compact">
                    <v-list-item prepend-icon="mdi-autorenew" title="Rotate" @click="openRotate(item)" />
                    <v-list-item prepend-icon="mdi-key-remove" title="Revoke" base-color="error" @click="openRevoke(item)" />
                  </v-list>
                </v-menu>
              </template>
              <template #no-data>
                <div class="skz-empty">
                  <p class="skz-empty__title">{{ keys.length ? 'No active keys' : 'No API keys yet' }}</p>
                  <p class="skz-empty__text">Create a key for each AI agent that should work on this store.</p>
                  <v-btn color="primary" :disabled="!meta" @click="createOpen = true">Create API key</v-btn>
                </div>
              </template>
            </v-data-table>
          </div>
        </v-window-item>

        <!-- Connect an agent -->
        <v-window-item value="connect">
          <div class="pa-4 pa-sm-6 skz-guide">
            <ol class="skz-steps">
              <li>
                <h3>Create a key for the agent</h3>
                <p>
                  Use <strong>Create API key</strong>, name it after the agent, and choose the smallest set of permissions it needs. Set an
                  expiry date, and an IP allow-list if the agent runs from fixed addresses.
                </p>
              </li>
              <li>
                <h3>Give the agent two values</h3>
                <p>Store them as secrets or environment variables in the agent's configuration — never in a prompt or a shared document.</p>
                <CodeBlock :code="envExample" label="environment variables" />
              </li>
              <li>
                <h3>Test the connection</h3>
                <p>From the machine where the agent runs. A working key answers with your store's name, currency and the key's permissions.</p>
                <CodeBlock :code="statusCurl" label="connection test" />
              </li>
              <li>
                <h3>Let the agent discover what it may do</h3>
                <p>
                  The agent should call <span class="skz-code">GET /capabilities</span> first. It lists every operation and whether this key may
                  call it. The SCHEMACKOZO E-Commerce Manager AI skill does this automatically and reads the two variables above.
                </p>
              </li>
            </ol>

            <h3 class="skz-guide__subtitle">Rules the API enforces for every agent</h3>
            <ul class="skz-rules">
              <li>Payment status can never be changed through the API.</li>
              <li>Orders only move along allowed status steps; cancelling an unshipped order returns its stock.</li>
              <li>Stock cannot go below zero, and each stock change needs a reason.</li>
              <li>Creating products and adjusting stock need an Idempotency-Key header, so a retried request never applies twice.</li>
              <li>Products that appear in orders are archived instead of deleted, and deleting needs explicit confirmation.</li>
              <li>Cost prices need <span class="skz-code">products:read_cost</span>; phone numbers and addresses need <span class="skz-code">customers:read</span>.</li>
              <li>Each key is limited to {{ rateLimitText }}; every change and every refused attempt appears under Activity.</li>
            </ul>
          </div>
        </v-window-item>

        <!-- Operations -->
        <v-window-item value="operations">
          <div class="pa-4 pa-sm-6">
            <div class="d-flex flex-wrap align-center ga-4 mb-4">
              <v-chip-group v-model="opFilter" mandatory selected-class="skz-chip--on" aria-label="Filter operations">
                <v-chip value="all" variant="outlined">All</v-chip>
                <v-chip v-for="r in opResources" :key="r" :value="r" variant="outlined">{{ resourceLabel(r) }}</v-chip>
              </v-chip-group>
              <v-spacer />
              <span class="text-body-2 text-medium-emphasis">{{ filteredOps.length }} operations</span>
            </div>
            <v-expansion-panels variant="accordion" class="skz-ops">
              <v-expansion-panel v-for="op in filteredOps" :key="op.id" elevation="0">
                <v-expansion-panel-title>
                  <span class="skz-method" :class="`skz-method--${op.method.toLowerCase()}`">{{ op.method }}</span>
                  <span class="skz-code skz-ops__path">{{ relativePath(op.path) }}</span>
                  <span class="skz-ops__summary">{{ op.summary }}</span>
                </v-expansion-panel-title>
                <v-expansion-panel-text>
                  <p class="mb-3">{{ op.description }}</p>
                  <dl class="skz-facts">
                    <dt>Permission</dt>
                    <dd><span class="skz-code">{{ op.scope ?? 'any valid key' }}</span></dd>
                    <dt>Idempotency-Key</dt>
                    <dd>{{ IDEMPOTENCY_TEXT[op.idempotency] }}</dd>
                    <template v-if="op.confirmation">
                      <dt>Before calling</dt>
                      <dd>{{ op.confirmation }}</dd>
                    </template>
                  </dl>
                  <v-table v-if="op.fields.length" density="compact" class="skz-fields mb-4">
                    <thead>
                      <tr>
                        <th>Parameter</th>
                        <th>In</th>
                        <th>Type</th>
                        <th>Description</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="f in op.fields" :key="`${f.in}-${f.name}`">
                        <td class="skz-code text-no-wrap">{{ f.name }}<span v-if="f.required" class="text-error" title="Required"> *</span></td>
                        <td>{{ f.in }}</td>
                        <td>{{ f.type }}</td>
                        <td>
                          {{ f.description }}
                          <div v-if="f.enum" class="text-caption text-medium-emphasis">One of: {{ f.enum.join(', ') }}</div>
                        </td>
                      </tr>
                    </tbody>
                  </v-table>
                  <p class="text-body-2 font-weight-medium mb-2">Example request</p>
                  <CodeBlock :code="buildCurl(op)" :label="`${op.summary} example`" />
                  <p class="text-caption text-medium-emphasis mt-2 mb-0">
                    Answers use the envelope <span class="skz-code">{ "success": true, "data": …, "meta": { "requestId": … } }</span>. Errors carry
                    <span class="skz-code">error.code</span> and a message to show the user.
                  </p>
                </v-expansion-panel-text>
              </v-expansion-panel>
            </v-expansion-panels>
          </div>
        </v-window-item>

        <!-- Activity -->
        <v-window-item value="activity">
          <div class="pa-4 pa-sm-6">
            <div class="d-flex align-center mb-2">
              <p class="text-body-2 text-medium-emphasis mb-0">Changes made by agents, refused attempts and key management, newest first.</p>
              <v-spacer />
              <v-btn variant="text" prepend-icon="mdi-refresh" :loading="activityLoading" @click="loadActivity">Refresh</v-btn>
            </div>
            <v-data-table :headers="activityHeaders" :items="activity" :loading="activityLoading" :items-per-page="25" class="transparent-table">
              <template #item.occurred_at="{ item }">
                <span class="text-no-wrap" :title="business.date(item.occurred_at, true)">{{ relativeTime(item.occurred_at) }}</span>
              </template>
              <template #item.key="{ item }">
                <div v-if="item.key_name">
                  <div>{{ item.key_name }}</div>
                  <div class="skz-code text-caption text-medium-emphasis">skz_{{ item.prefix }}_…</div>
                </div>
                <span v-else class="text-medium-emphasis">Unknown key</span>
              </template>
              <template #item.event="{ item }">{{ describeAction(item) }}</template>
              <template #item.outcome="{ item }">
                <v-chip size="small" variant="tonal" :color="item.outcome === 'success' ? 'success' : 'error'">{{ humanize(item.outcome) }}</v-chip>
              </template>
              <template #item.target="{ item }">
                <router-link v-if="item.target_type === 'order' && item.target_id" :to="`/orders/${item.target_id}`" class="brand-link">Open order</router-link>
                <router-link v-else-if="item.target_type === 'product' && item.target_id" :to="`/products/${item.target_id}/edit`" class="brand-link">
                  Open product
                </router-link>
                <span v-else-if="item.details?.sku" class="skz-code">{{ item.details.sku }}</span>
              </template>
              <template #no-data>
                <div class="skz-empty">
                  <p class="skz-empty__title">No activity yet</p>
                  <p class="skz-empty__text">Changes made by agents and key events appear here.</p>
                </div>
              </template>
            </v-data-table>
          </div>
        </v-window-item>
      </v-window>
    </v-card>

    <ApiKeyCreateDialog v-model="createOpen" :scopes="meta?.scopes ?? []" @created="onCreated" />
    <ApiKeySecretDialog :secret="secret" :base-url="meta?.baseUrl ?? ''" :title="secretTitle" :message="secretMessage" @close="secret = null" />

    <!-- Rotate -->
    <v-dialog v-model="rotateOpen" max-width="520" :persistent="busy">
      <v-card v-if="target">
        <v-card-title class="pt-5 px-6">
          <h2 class="skz-card-title">Rotate “{{ target.name }}”</h2>
          <p class="skz-card-subtitle">A new key with the same permissions and restrictions replaces this one.</p>
        </v-card-title>
        <v-card-text class="px-6">
          <v-select v-model="graceHours" :items="graceOptions" label="Old key keeps working for" hide-details class="mb-3" />
          <p class="text-body-2 mb-0">
            Put the new key in the agent's configuration, test it, then revoke the old one — or let it stop by itself at the end of this period.
          </p>
        </v-card-text>
        <v-card-actions class="px-6 pb-5">
          <v-spacer />
          <v-btn variant="text" :disabled="busy" @click="rotateOpen = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" @click="rotate">Rotate key</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Revoke -->
    <v-dialog v-model="revokeOpen" max-width="520" :persistent="busy">
      <v-card v-if="target">
        <v-card-title class="pt-5 px-6">
          <h2 class="skz-card-title">Revoke “{{ target.name }}”?</h2>
          <p class="skz-card-subtitle">Agents using this key are refused immediately. This cannot be undone.</p>
        </v-card-title>
        <v-card-text class="px-6">
          <v-text-field v-model="revokeReason" label="Reason (optional)" counter="200" maxlength="200" hint="Shown in the activity log." persistent-hint />
        </v-card-text>
        <v-card-actions class="px-6 pb-5">
          <v-spacer />
          <v-btn variant="text" :disabled="busy" @click="revokeOpen = false">Cancel</v-btn>
          <v-btn color="error" :loading="busy" @click="revoke">Revoke key</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useToast } from 'vue-toastification'
import PageHeader from '@/components/PageHeader.vue'
import StatTile from '@/components/StatTile.vue'
import CodeBlock from '@/components/ai/CodeBlock.vue'
import ApiKeyCreateDialog from '@/components/ai/ApiKeyCreateDialog.vue'
import ApiKeySecretDialog from '@/components/ai/ApiKeySecretDialog.vue'
import { api, errorMessage, http } from '@/api/client'
import { useBusinessStore } from '@/stores/business'
import { formatNumber, humanize } from '@/utils/format'
import {
  buildCurl,
  describeAction,
  envBlock,
  relativePath,
  relativeTime,
  resourceLabel,
  resourceOf,
  type ActivityRow,
  type AiMeta,
  type ApiKeyRecord,
} from '@/utils/aiIntegration'

const business = useBusinessStore()
const toast = useToast()

const meta = ref<AiMeta | null>(null)
const keys = ref<ApiKeyRecord[]>([])
const activity = ref<ActivityRow[]>([])
const loading = ref(false)
const activityLoading = ref(false)
const loadError = ref('')
const downloading = ref(false)

const tab = ref('keys')
const showInactive = ref(false)
const opFilter = ref('all')

const createOpen = ref(false)
const secret = ref<{ key: string; apiKey: ApiKeyRecord } | null>(null)
const secretTitle = ref<string>()
const secretMessage = ref<string>()

const target = ref<ApiKeyRecord | null>(null)
const rotateOpen = ref(false)
const revokeOpen = ref(false)
const graceHours = ref(24)
const revokeReason = ref('')
const busy = ref(false)

const STATUS_COLOR: Record<ApiKeyRecord['status'], string> = { active: 'success', expired: 'grey', revoked: 'error' }
const IDEMPOTENCY_TEXT = { required: 'Required', optional: 'Recommended', none: 'Not used' } as const
const graceOptions = [
  { title: 'No time — stop it now', value: 0 },
  { title: '1 hour', value: 1 },
  { title: '24 hours', value: 24 },
  { title: '3 days', value: 72 },
  { title: '7 days (longest)', value: 168 },
]

const keyHeaders = [
  { title: 'Name', key: 'name' },
  { title: 'Permissions', key: 'scopes', sortable: false },
  { title: 'Status', key: 'status' },
  { title: 'Last used', key: 'lastUsedAt' },
  { title: 'Allowed from', key: 'allowedIps', sortable: false },
  { title: 'Created', key: 'createdAt' },
  { title: '', key: 'actions', sortable: false, align: 'end' as const },
]
const activityHeaders = [
  { title: 'When', key: 'occurred_at', sortable: false },
  { title: 'Key', key: 'key', sortable: false },
  { title: 'Event', key: 'event', sortable: false },
  { title: 'Result', key: 'outcome', sortable: false },
  { title: '', key: 'target', sortable: false },
]

const visibleKeys = computed(() => (showInactive.value ? keys.value : keys.value.filter((k) => k.status === 'active')))
const recentlyActive = computed(() => !!meta.value?.lastActivity && Date.now() - new Date(meta.value.lastActivity).getTime() < 864e5)
const writeScopes = computed(() => new Set((meta.value?.scopes ?? []).filter((s) => !s.readOnly).map((s) => s.scope)))
const scopeIsWrite = (s: string) => writeScopes.value.has(s)

const opResources = computed(() => [...new Set((meta.value?.operations ?? []).filter((o) => o.scope).map((o) => resourceOf(o.scope!)))])
const filteredOps = computed(() =>
  (meta.value?.operations ?? []).filter((o) => opFilter.value === 'all' || (o.scope && resourceOf(o.scope) === opFilter.value)),
)
const envExample = computed(() => envBlock(meta.value?.baseUrl ?? 'https://your-store.example.com/api/v1/ai'))
const statusCurl = computed(() => {
  const status = meta.value?.operations.find((o) => o.id === 'getStatus')
  return status ? buildCurl(status) : 'curl "$SCHEMACKOZO_API_URL/status" \\\n  -H "Authorization: Bearer $SCHEMACKOZO_API_KEY"'
})
const rateLimitText = computed(() =>
  meta.value ? `${formatNumber(meta.value.rateLimitPerMinute)} requests per minute` : 'a set number of requests per minute',
)

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const [m, k] = await Promise.all([api.get<AiMeta>('/ai-keys/meta'), api.get<ApiKeyRecord[]>('/ai-keys')])
    meta.value = m
    keys.value = k
  } catch (e) {
    loadError.value = errorMessage(e, 'The AI integration settings could not be loaded')
  } finally {
    loading.value = false
  }
}

async function loadActivity() {
  activityLoading.value = true
  try {
    activity.value = await api.get<ActivityRow[]>('/ai-keys/activity', { limit: 100 })
  } catch (e) {
    toast.error(errorMessage(e, 'Activity could not be loaded'))
  } finally {
    activityLoading.value = false
  }
}

watch(tab, (t) => {
  if (t === 'activity') loadActivity()
})

function onCreated(result: { key: string; apiKey: ApiKeyRecord }) {
  secretTitle.value = 'Your new API key'
  secretMessage.value = undefined
  secret.value = result
  load()
}

function openRotate(k: ApiKeyRecord) {
  target.value = k
  graceHours.value = 24
  rotateOpen.value = true
}
function openRevoke(k: ApiKeyRecord) {
  target.value = k
  revokeReason.value = ''
  revokeOpen.value = true
}

async function rotate() {
  if (!target.value) return
  busy.value = true
  try {
    const res = await api.post<{ key: string; apiKey: ApiKeyRecord }>(`/ai-keys/${target.value.id}/rotate`, { graceHours: graceHours.value })
    rotateOpen.value = false
    secretTitle.value = 'Your replacement key'
    secretMessage.value = res.message
    secret.value = res.data
    await load()
  } catch (e) {
    toast.error(errorMessage(e, 'The key could not be rotated'))
  } finally {
    busy.value = false
  }
}

async function revoke() {
  if (!target.value) return
  busy.value = true
  try {
    await api.post(`/ai-keys/${target.value.id}/revoke`, revokeReason.value.trim() ? { reason: revokeReason.value.trim() } : {})
    toast.success(`Revoked “${target.value.name}”. Agents using it are refused from now on.`)
    revokeOpen.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e, 'The key could not be revoked'))
  } finally {
    busy.value = false
  }
}

async function downloadOpenApi() {
  downloading.value = true
  try {
    const res = await http.get('/ai-keys/openapi.json', { responseType: 'blob' })
    const url = URL.createObjectURL(res.data as Blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `schemackozo-ai-api-${meta.value?.apiVersion ?? 'v1'}.openapi.json`
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    toast.error(errorMessage(e, 'The OpenAPI file could not be downloaded'))
  } finally {
    downloading.value = false
  }
}

onMounted(() => {
  business.load().catch(() => undefined)
  load()
})
</script>

<style scoped>
.skz-endpoint {
  height: 100%;
  padding: 20px;
  background: var(--skz-surface);
  border: 1px solid var(--skz-hairline);
  border-radius: var(--skz-radius);
}
.skz-endpoint__version {
  font-size: 0.8125rem;
  color: var(--skz-ink-2);
}
.skz-endpoint__note,
.skz-endpoint__warn {
  margin: 10px 0 0;
  font-size: 0.8125rem;
  color: var(--skz-ink-2);
}
.skz-endpoint__warn {
  color: var(--skz-warn);
}

.skz-tabs :deep(.v-tab) {
  text-transform: none;
  letter-spacing: 0;
  font-weight: 600;
}

.skz-empty {
  padding: 40px 16px;
  text-align: center;
}
.skz-empty__title {
  margin: 0 0 4px;
  font-weight: 600;
  color: var(--skz-ink);
}
.skz-empty__text {
  margin: 0 0 16px;
  color: var(--skz-ink-2);
}

/* Connect guide: a real sequence, so it is numbered. */
.skz-guide {
  max-width: 860px;
}
.skz-steps {
  list-style: none;
  counter-reset: step;
  margin: 0 0 32px;
  padding: 0;
}
.skz-steps > li {
  position: relative;
  counter-increment: step;
  padding: 0 0 28px 48px;
}
.skz-steps > li::before {
  content: counter(step);
  position: absolute;
  left: 0;
  top: 0;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: var(--skz-deep);
  color: #fff;
  font-weight: 600;
  font-size: 0.875rem;
}
.skz-steps > li:not(:last-child)::after {
  content: '';
  position: absolute;
  left: 14.5px;
  top: 34px;
  bottom: 4px;
  width: 1px;
  background: var(--skz-hairline-strong);
}
.skz-steps h3,
.skz-guide__subtitle {
  margin: 4px 0 6px;
  font-size: 1rem;
  font-weight: 600;
  color: var(--skz-ink);
}
.skz-steps p {
  margin: 0 0 12px;
  color: var(--skz-ink-2);
  max-width: 70ch;
}
.skz-rules {
  margin: 8px 0 0;
  padding-left: 20px;
  color: var(--skz-ink-2);
}
.skz-rules li {
  margin-bottom: 6px;
}

/* Operations */
.skz-ops :deep(.v-expansion-panel) {
  border: 1px solid var(--skz-hairline);
  margin-top: -1px;
}
.skz-ops :deep(.v-expansion-panel-title) {
  gap: 12px;
  min-height: 52px;
}
.skz-ops__path {
  color: var(--skz-ink);
  white-space: nowrap;
}
.skz-ops__summary {
  color: var(--skz-ink-2);
  font-size: 0.875rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.skz-method {
  flex: none;
  min-width: 56px;
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 0.6875rem;
  font-weight: 700;
  text-align: center;
  color: #fff;
  background: var(--skz-ink-3);
}
.skz-method--get {
  background: var(--skz-action);
}
.skz-method--post {
  background: var(--skz-ok);
}
.skz-method--patch {
  background: var(--skz-warn);
}
.skz-method--delete {
  background: var(--skz-red);
}
.skz-facts {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 6px 16px;
  margin: 0 0 16px;
  font-size: 0.875rem;
}
.skz-facts dt {
  font-weight: 600;
  color: var(--skz-ink-2);
}
.skz-facts dd {
  margin: 0;
}
.skz-fields {
  border: 1px solid var(--skz-hairline);
  border-radius: var(--skz-radius-sm);
}
.skz-chip--on {
  background: rgba(0, 102, 184, 0.1) !important;
  color: var(--skz-action) !important;
  border-color: var(--skz-action) !important;
}

@media (max-width: 600px) {
  .skz-ops__summary {
    display: none;
  }
}
</style>
