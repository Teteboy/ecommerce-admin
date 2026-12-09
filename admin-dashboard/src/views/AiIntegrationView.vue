<template>
  <div>
    <PageHeader
      :title="t('ai.title')"
      :subtitle="t('ai.subtitle')"
    >
      <v-btn variant="outlined" prepend-icon="mdi-download" :disabled="!meta" :loading="downloading" @click="downloadOpenApi">{{ t('ai.openApi') }}</v-btn>
      <v-btn color="primary" prepend-icon="mdi-key-plus" :disabled="!meta" @click="createOpen = true">{{ t('ai.createKey') }}</v-btn>
    </PageHeader>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-6">
      {{ loadError }}
      <template #append><v-btn variant="text" @click="load">{{ t('common.retry') }}</v-btn></template>
    </v-alert>

    <v-row class="mb-2">
      <v-col cols="12" md="6">
        <section class="skz-endpoint" aria-labelledby="endpoint-title">
          <div class="d-flex align-center justify-space-between flex-wrap ga-2 mb-2">
            <h2 id="endpoint-title" class="skz-card-title">{{ t('ai.address') }}</h2>
            <span class="skz-endpoint__version">{{ t('ai.version', { v: meta?.apiVersion ?? '…' }) }}</span>
          </div>
          <CodeBlock :code="meta?.baseUrl ?? t('common.loading')" :label="t('ai.address')" />
          <p v-if="meta && !meta.baseUrlIsConfigured" class="skz-endpoint__warn">
            <i18n-t keypath="ai.addressGuessed" tag="span">
              <template #var><span class="skz-code">PUBLIC_API_URL</span></template>
              <template #file><span class="skz-code">.env</span></template>
            </i18n-t>
          </p>
          <p v-else class="skz-endpoint__note">{{ t('ai.addressNote') }}</p>
        </section>
      </v-col>
      <v-col cols="6" md="3">
        <StatTile :label="t('ai.activeKeys')" :value="meta ? formatNumber(meta.activeKeys) : '…'" :tone="meta?.activeKeys ? 'live' : 'neutral'">
          {{ meta?.activeKeys ? t('ai.issuedTotal', { n: formatNumber(keys.length) }) : t('ai.noAgentYet') }}
        </StatTile>
      </v-col>
      <v-col cols="6" md="3">
        <StatTile :label="t('ai.lastRequest')" :value="meta ? relativeTime(meta.lastActivity) : '…'" :tone="recentlyActive ? 'ok' : 'neutral'">
          {{ meta?.lastActivity ? business.date(meta.lastActivity, true) : t('ai.noKeyUsed') }}
        </StatTile>
      </v-col>
    </v-row>

    <v-card class="dashboard-card">
      <v-tabs v-model="tab" color="primary" class="skz-tabs" show-arrows>
        <v-tab value="keys">{{ t('ai.tab.keys') }}</v-tab>
        <v-tab value="connect">{{ t('ai.tab.connect') }}</v-tab>
        <v-tab value="operations">{{ t('ai.tab.operations') }}</v-tab>
        <v-tab value="activity">{{ t('ai.tab.activity') }}</v-tab>
      </v-tabs>
      <v-divider />

      <v-window v-model="tab">
        <!-- Keys -->
        <v-window-item value="keys">
          <div class="pa-4 pa-sm-6">
            <div class="d-flex align-center flex-wrap ga-4 mb-2">
              <v-switch v-model="showInactive" color="primary" hide-details density="compact" :label="t('ai.showInactive')" />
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
                  {{ t('ai.expires', { when: relativeTime(item.expiresAt) }) }}
                </div>
                <div v-else-if="item.status === 'active'" class="text-caption text-medium-emphasis mt-1">{{ t('ai.noExpiry') }}</div>
              </template>
              <template #item.lastUsedAt="{ item }">
                <div>{{ relativeTime(item.lastUsedAt) }}</div>
                <div v-if="item.lastUsedIp" class="text-caption text-medium-emphasis">{{ t('ai.from', { ip: item.lastUsedIp }) }}</div>
              </template>
              <template #item.allowedIps="{ item }">
                <span v-if="item.allowedIps?.length" class="skz-code">{{ item.allowedIps.join(', ') }}</span>
                <span v-else class="text-medium-emphasis">{{ t('ai.anyAddress') }}</span>
              </template>
              <template #item.createdAt="{ item }">
                <div>{{ business.date(item.createdAt) }}</div>
                <div class="text-caption text-medium-emphasis">{{ item.createdBy?.email ?? t('ai.removedUser') }}</div>
              </template>
              <template #item.actions="{ item }">
                <v-menu v-if="item.status === 'active'">
                  <template #activator="{ props }">
                    <v-btn icon variant="text" size="small" v-bind="props" :aria-label="t('ai.actionsFor', { name: item.name })">
                      <v-icon>mdi-dots-vertical</v-icon>
                    </v-btn>
                  </template>
                  <v-list density="compact">
                    <v-list-item prepend-icon="mdi-autorenew" :title="t('ai.rotate')" @click="openRotate(item)" />
                    <v-list-item prepend-icon="mdi-key-remove" :title="t('ai.revoke')" base-color="error" @click="openRevoke(item)" />
                  </v-list>
                </v-menu>
              </template>
              <template #no-data>
                <div class="skz-empty">
                  <p class="skz-empty__title">{{ keys.length ? t('ai.noActiveKeys') : t('ai.noKeys') }}</p>
                  <p class="skz-empty__text">{{ t('ai.noKeysText') }}</p>
                  <v-btn color="primary" :disabled="!meta" @click="createOpen = true">{{ t('ai.createKey') }}</v-btn>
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
                <h3>{{ t('ai.guide.step1') }}</h3>
                <i18n-t keypath="ai.guide.step1Text" tag="p">
                  <template #button><strong>{{ t('ai.createKey') }}</strong></template>
                </i18n-t>
              </li>
              <li>
                <h3>{{ t('ai.guide.step2') }}</h3>
                <p>{{ t('ai.guide.step2Text') }}</p>
                <CodeBlock :code="envExample" :label="t('ai.guide.envLabel')" />
              </li>
              <li>
                <h3>{{ t('ai.guide.step3') }}</h3>
                <p>{{ t('ai.guide.step3Text') }}</p>
                <CodeBlock :code="statusCurl" :label="t('ai.guide.testLabel')" />
              </li>
              <li>
                <h3>{{ t('ai.guide.step4') }}</h3>
                <i18n-t keypath="ai.guide.step4Text" tag="p">
                  <template #endpoint><span class="skz-code">GET /capabilities</span></template>
                </i18n-t>
              </li>
            </ol>

            <h3 class="skz-guide__subtitle">{{ t('ai.rules.title') }}</h3>
            <ul class="skz-rules">
              <li>{{ t('ai.rules.payment') }}</li>
              <li>{{ t('ai.rules.status') }}</li>
              <li>{{ t('ai.rules.stock') }}</li>
              <li>{{ t('ai.rules.idempotency') }}</li>
              <li>{{ t('ai.rules.archive') }}</li>
              <i18n-t keypath="ai.rules.sensitive" tag="li">
                <template #cost><span class="skz-code">products:read_cost</span></template>
                <template #customers><span class="skz-code">customers:read</span></template>
              </i18n-t>
              <li>{{ t('ai.rules.rate', { limit: rateLimitText }) }}</li>
            </ul>
          </div>
        </v-window-item>

        <!-- Operations -->
        <v-window-item value="operations">
          <div class="pa-4 pa-sm-6">
            <div class="d-flex flex-wrap align-center ga-4 mb-4">
              <v-chip-group v-model="opFilter" mandatory selected-class="skz-chip--on" :aria-label="t('ai.ops.filter')">
                <v-chip value="all" variant="outlined">{{ t('ai.ops.all') }}</v-chip>
                <v-chip v-for="r in opResources" :key="r" :value="r" variant="outlined">{{ resourceLabel(r) }}</v-chip>
              </v-chip-group>
              <v-spacer />
              <span class="text-body-2 text-medium-emphasis">{{ t('ai.ops.count', { n: filteredOps.length }) }}</span>
            </div>
            <p v-if="locale !== 'en'" class="text-body-2 text-medium-emphasis mb-4">{{ t('ai.ops.note') }}</p>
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
                    <dt>{{ t('ai.ops.permission') }}</dt>
                    <dd><span class="skz-code">{{ op.scope ?? t('ai.ops.anyKey') }}</span></dd>
                    <dt>Idempotency-Key</dt>
                    <dd>{{ t(`ai.idem.${op.idempotency}`) }}</dd>
                    <template v-if="op.confirmation">
                      <dt>{{ t('ai.ops.before') }}</dt>
                      <dd>{{ op.confirmation }}</dd>
                    </template>
                  </dl>
                  <v-table v-if="op.fields.length" density="compact" class="skz-fields mb-4">
                    <thead>
                      <tr>
                        <th>{{ t('ai.ops.parameter') }}</th>
                        <th>{{ t('ai.ops.in') }}</th>
                        <th>{{ t('ai.ops.type') }}</th>
                        <th>{{ t('ai.ops.description') }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="f in op.fields" :key="`${f.in}-${f.name}`">
                        <td class="skz-code text-no-wrap">{{ f.name }}<span v-if="f.required" class="text-error" :title="t('ai.ops.required')"> *</span></td>
                        <td>{{ f.in }}</td>
                        <td>{{ f.type }}</td>
                        <td>
                          {{ f.description }}
                          <div v-if="f.enum" class="text-caption text-medium-emphasis">{{ t('ai.ops.oneOf', { values: f.enum.join(', ') }) }}</div>
                        </td>
                      </tr>
                    </tbody>
                  </v-table>
                  <p class="text-body-2 font-weight-medium mb-2">{{ t('ai.ops.example') }}</p>
                  <CodeBlock :code="buildCurl(op)" :label="t('ai.ops.exampleLabel', { summary: op.summary })" />
                  <p class="text-caption text-medium-emphasis mt-2 mb-0">
                    <i18n-t keypath="ai.ops.envelope" tag="span">
                      <template #envelope><span class="skz-code">{{ ENVELOPE }}</span></template>
                      <template #code><span class="skz-code">error.code</span></template>
                    </i18n-t>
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
              <p class="text-body-2 text-medium-emphasis mb-0">{{ t('ai.activity.intro') }}</p>
              <v-spacer />
              <v-btn variant="text" prepend-icon="mdi-refresh" :loading="activityLoading" @click="loadActivity">{{ t('common.refresh') }}</v-btn>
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
                <span v-else class="text-medium-emphasis">{{ t('ai.activity.unknownKey') }}</span>
              </template>
              <template #item.event="{ item }">{{ describeAction(item) }}</template>
              <template #item.outcome="{ item }">
                <v-chip size="small" variant="tonal" :color="item.outcome === 'success' ? 'success' : 'error'">{{ humanize(item.outcome) }}</v-chip>
              </template>
              <template #item.target="{ item }">
                <router-link v-if="item.target_type === 'order' && item.target_id" :to="`/orders/${item.target_id}`" class="brand-link">{{ t('ai.activity.openOrder') }}</router-link>
                <router-link v-else-if="item.target_type === 'product' && item.target_id" :to="`/products/${item.target_id}/edit`" class="brand-link">
                  {{ t('ai.activity.openProduct') }}
                </router-link>
                <span v-else-if="item.details?.sku" class="skz-code">{{ item.details.sku }}</span>
              </template>
              <template #no-data>
                <div class="skz-empty">
                  <p class="skz-empty__title">{{ t('ai.activity.empty') }}</p>
                  <p class="skz-empty__text">{{ t('ai.activity.emptyText') }}</p>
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
          <h2 class="skz-card-title">{{ t('ai.rotateDlg.title', { name: target.name }) }}</h2>
          <p class="skz-card-subtitle">{{ t('ai.rotateDlg.subtitle') }}</p>
        </v-card-title>
        <v-card-text class="px-6">
          <v-select v-model="graceHours" :items="graceOptions" :label="t('ai.rotateDlg.grace')" hide-details class="mb-3" />
          <p class="text-body-2 mb-0">{{ t('ai.rotateDlg.text') }}</p>
        </v-card-text>
        <v-card-actions class="px-6 pb-5">
          <v-spacer />
          <v-btn variant="text" :disabled="busy" @click="rotateOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" :loading="busy" @click="rotate">{{ t('ai.rotateDlg.submit') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Revoke -->
    <v-dialog v-model="revokeOpen" max-width="520" :persistent="busy">
      <v-card v-if="target">
        <v-card-title class="pt-5 px-6">
          <h2 class="skz-card-title">{{ t('ai.revokeDlg.title', { name: target.name }) }}</h2>
          <p class="skz-card-subtitle">{{ t('ai.revokeDlg.subtitle') }}</p>
        </v-card-title>
        <v-card-text class="px-6">
          <v-text-field v-model="revokeReason" :label="t('ai.revokeDlg.reason')" counter="200" maxlength="200" :hint="t('ai.revokeDlg.reasonHint')" persistent-hint />
        </v-card-text>
        <v-card-actions class="px-6 pb-5">
          <v-spacer />
          <v-btn variant="text" :disabled="busy" @click="revokeOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="error" :loading="busy" @click="revoke">{{ t('ai.revokeDlg.submit') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useToast } from 'vue-toastification'
import { useI18n } from 'vue-i18n'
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
const { t, locale } = useI18n()
const ENVELOPE = '{ "success": true, "data": …, "meta": { "requestId": … } }'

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
const graceOptions = computed(() => [
  { title: t('ai.grace.now'), value: 0 },
  { title: t('ai.grace.1h'), value: 1 },
  { title: t('ai.grace.24h'), value: 24 },
  { title: t('ai.grace.3d'), value: 72 },
  { title: t('ai.grace.7d'), value: 168 },
])

const keyHeaders = computed(() => [
  { title: t('ai.head.name'), key: 'name' },
  { title: t('ai.head.permissions'), key: 'scopes', sortable: false },
  { title: t('ai.head.status'), key: 'status' },
  { title: t('ai.head.lastUsed'), key: 'lastUsedAt' },
  { title: t('ai.head.allowedFrom'), key: 'allowedIps', sortable: false },
  { title: t('ai.head.created'), key: 'createdAt' },
  { title: '', key: 'actions', sortable: false, align: 'end' as const },
])
const activityHeaders = computed(() => [
  { title: t('ai.head.when'), key: 'occurred_at', sortable: false },
  { title: t('ai.head.key'), key: 'key', sortable: false },
  { title: t('ai.head.event'), key: 'event', sortable: false },
  { title: t('ai.head.result'), key: 'outcome', sortable: false },
  { title: '', key: 'target', sortable: false },
])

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
  meta.value ? t('ai.rateLimit', { n: formatNumber(meta.value.rateLimitPerMinute) }) : t('ai.rateLimitUnknown'),
)

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const [m, k] = await Promise.all([api.get<AiMeta>('/ai-keys/meta'), api.get<ApiKeyRecord[]>('/ai-keys')])
    meta.value = m
    keys.value = k
  } catch (e) {
    loadError.value = errorMessage(e, t('ai.toast.loadFailed'))
  } finally {
    loading.value = false
  }
}

async function loadActivity() {
  activityLoading.value = true
  try {
    activity.value = await api.get<ActivityRow[]>('/ai-keys/activity', { limit: 100 })
  } catch (e) {
    toast.error(errorMessage(e, t('ai.toast.activityFailed')))
  } finally {
    activityLoading.value = false
  }
}

watch(tab, (value) => {
  if (value === 'activity') loadActivity()
})

function onCreated(result: { key: string; apiKey: ApiKeyRecord }) {
  secretTitle.value = t('ai.secret.newTitle')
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
    const res = await api.post<{ key: string; apiKey: ApiKeyRecord; previous: ApiKeyRecord }>(`/ai-keys/${target.value.id}/rotate`, {
      graceHours: graceHours.value,
    })
    rotateOpen.value = false
    secretTitle.value = t('ai.secret.replacementTitle')
    const until = res.data.previous?.expiresAt
    secretMessage.value = graceHours.value === 0 || !until ? t('ai.secret.oldRevoked') : t('ai.secret.oldUntil', { date: business.date(until, true) })
    secret.value = res.data
    await load()
  } catch (e) {
    toast.error(errorMessage(e, t('ai.toast.rotateFailed')))
  } finally {
    busy.value = false
  }
}

async function revoke() {
  if (!target.value) return
  busy.value = true
  try {
    await api.post(`/ai-keys/${target.value.id}/revoke`, revokeReason.value.trim() ? { reason: revokeReason.value.trim() } : {})
    toast.success(t('ai.toast.revoked', { name: target.value.name }))
    revokeOpen.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e, t('ai.toast.revokeFailed')))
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
    toast.error(errorMessage(e, t('ai.toast.downloadFailed')))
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
