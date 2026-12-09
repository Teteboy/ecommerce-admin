<template>
  <div>
    <v-row class="mb-6">
      <v-col cols="12">
        <div class="d-flex align-center justify-space-between flex-wrap ga-2">
          <div>
            <h1 class="text-h4 font-weight-bold mb-2">Users</h1>
            <p class="text-body-1 text-medium-emphasis">Staff accounts and their roles</p>
          </div>
          <v-btn color="primary" prepend-icon="mdi-plus" @click="openCreate">Add user</v-btn>
        </div>
      </v-col>
    </v-row>

    <v-row class="mb-2">
      <v-col cols="12" md="6">
        <v-text-field v-model="search" label="Search name or e-mail" prepend-inner-icon="mdi-magnify" clearable @update:model-value="debouncedReload" />
      </v-col>
      <v-col cols="6" md="3"><v-select v-model="role" :items="roleOptions" label="Role" clearable @update:model-value="reload" /></v-col>
      <v-col cols="6" md="3"><v-select v-model="status" :items="statusOptions" label="Status" clearable @update:model-value="reload" /></v-col>
    </v-row>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">{{ loadError }}</v-alert>

    <v-card class="dashboard-card">
      <v-card-text>
        <v-data-table-server
          v-model:items-per-page="limit"
          v-model:page="page"
          :headers="headers"
          :items="users"
          :items-length="total"
          :loading="isLoading"
          density="compact"
          class="transparent-table"
          @update:options="load"
        >
          <template #item.name="{ item }">
            <div class="font-weight-medium">
              {{ fullName(item.first_name, item.last_name) }}
              <v-chip v-if="item.id === authStore.user?.id" size="x-small" class="ml-1">You</v-chip>
            </div>
            <div class="text-caption text-medium-emphasis">{{ item.email }}</div>
          </template>
          <template #item.role="{ item }">
            <v-chip :color="ROLE_COLORS[item.role]" size="small" variant="flat">{{ humanize(item.role) }}</v-chip>
          </template>
          <template #item.is_active="{ item }">
            <v-chip :color="item.is_active ? 'success' : 'grey'" size="small" variant="flat">{{ item.is_active ? 'Active' : 'Inactive' }}</v-chip>
            <v-chip v-if="item.must_change_password" size="small" variant="tonal" color="warning" class="ml-1">Password change pending</v-chip>
          </template>
          <template #item.last_login="{ item }">{{ item.last_login ? business.date(item.last_login, true) : 'Never' }}</template>
          <template #item.actions="{ item }">
            <v-menu v-if="canManage(item)">
              <template #activator="{ props }">
                <v-btn icon size="small" variant="text" v-bind="props" aria-label="User actions"><v-icon>mdi-dots-vertical</v-icon></v-btn>
              </template>
              <v-list density="compact">
                <v-list-item prepend-icon="mdi-pencil" title="Edit" @click="openEdit(item)" />
                <v-list-item prepend-icon="mdi-lock-reset" title="Reset password" @click="openReset(item)" />
                <v-list-item :prepend-icon="item.is_active ? 'mdi-account-off' : 'mdi-account-check'" :title="item.is_active ? 'Deactivate' : 'Activate'" @click="toggleActive(item)" />
                <v-divider />
                <v-list-item prepend-icon="mdi-delete" base-color="error" title="Delete" @click="askDelete(item)" />
              </v-list>
            </v-menu>
          </template>
        </v-data-table-server>
      </v-card-text>
    </v-card>

    <v-dialog v-model="userDialog" max-width="600">
      <v-card>
        <v-card-title class="text-h6">{{ editing ? 'Edit user' : 'Add user' }}</v-card-title>
        <v-card-text>
          <v-form v-model="formValid">
            <v-row>
              <v-col cols="6"><v-text-field v-model="form.firstName" label="First name *" :rules="[required]" /></v-col>
              <v-col cols="6"><v-text-field v-model="form.lastName" label="Last name *" :rules="[required]" /></v-col>
            </v-row>
            <v-text-field v-model="form.email" label="E-mail *" type="email" :rules="[(v: string) => /.+@.+\..+/.test(v) || 'Enter a valid e-mail']" />
            <v-select v-model="form.role" :items="assignableRoles" label="Role *" :disabled="editing?.id === authStore.user?.id" :hint="roleHint" persistent-hint />
            <v-text-field
              v-if="!editing"
              v-model="form.password"
              label="Initial password *"
              type="password"
              autocomplete="new-password"
              :rules="[(v: string) => v.length >= 12 || 'At least 12 characters']"
              hint="Share it securely. The user can change it after signing in."
              persistent-hint
              class="mt-4"
            />
          </v-form>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="userDialog = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :disabled="!formValid" :loading="saving" @click="saveUser">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="resetDialog" max-width="460">
      <v-card>
        <v-card-title class="text-h6">Reset password · {{ target?.email }}</v-card-title>
        <v-card-text>
          <p class="text-body-2 mb-4">The user is signed out everywhere and must choose a new password at the next sign-in.</p>
          <v-text-field v-model="resetPassword" label="Temporary password" type="password" autocomplete="new-password" :rules="[(v: string) => v.length >= 12 || 'At least 12 characters']" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="resetDialog = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :disabled="resetPassword.length < 12" :loading="saving" @click="confirmReset">Reset</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="deleteDialog" max-width="420">
      <v-card>
        <v-card-title class="text-h6">Delete user</v-card-title>
        <v-card-text>Delete {{ target?.email }}? Their history (orders, stock changes) is kept without their name. Consider deactivating instead.</v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="deleteDialog = false">Cancel</v-btn>
          <v-btn color="error" variant="text" :loading="saving" @click="confirmDelete">Delete</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useToast } from 'vue-toastification'
import { api, errorMessage } from '@/api/client'
import type { AdminUser, Pagination, Role } from '@/api/types'
import { useAuthStore } from '@/stores/auth'
import { useBusinessStore } from '@/stores/business'
import { fullName, humanize } from '@/utils/format'

const toast = useToast()
const authStore = useAuthStore()
const business = useBusinessStore()

const ROLE_COLORS: Record<Role, string> = { super_admin: 'error', admin: 'primary', manager: 'info' }
const RANK: Record<Role, number> = { manager: 1, admin: 2, super_admin: 3 }

const users = ref<AdminUser[]>([])
const total = ref(0)
const page = ref(1)
const limit = ref(20)
const search = ref('')
const role = ref<Role | null>(null)
const status = ref<string | null>(null)
const isLoading = ref(false)
const loadError = ref('')
const saving = ref(false)

const roleOptions = (['super_admin', 'admin', 'manager'] as Role[]).map((r) => ({ title: humanize(r), value: r }))
const statusOptions = [
  { title: 'Active', value: 'active' },
  { title: 'Inactive', value: 'inactive' },
]
const headers = [
  { title: 'User', key: 'name', sortable: false },
  { title: 'Role', key: 'role', sortable: false },
  { title: 'Status', key: 'is_active', sortable: false },
  { title: 'Last sign-in', key: 'last_login', sortable: false },
  { title: '', key: 'actions', sortable: false, width: '56px' },
]

/** Mirrors the backend rule: super admins manage everyone; others only lower roles. Never yourself here. */
const myRole = computed(() => authStore.user?.role ?? 'manager')
const canManage = (u: AdminUser) => u.id !== authStore.user?.id && (myRole.value === 'super_admin' || RANK[myRole.value] > RANK[u.role])
const assignableRoles = computed(() => roleOptions.filter((r) => myRole.value === 'super_admin' || RANK[myRole.value] > RANK[r.value]))
const roleHint = computed(() =>
  myRole.value === 'super_admin' ? 'Managers run daily operations; admins also manage users and settings.' : 'You can assign roles below your own.',
)

async function load() {
  isLoading.value = true
  loadError.value = ''
  try {
    const data = await api.get<{ users: AdminUser[]; pagination: Pagination }>('/users', {
      page: page.value,
      limit: limit.value,
      search: search.value || undefined,
      role: role.value,
      status: status.value,
    })
    users.value = data.users
    total.value = data.pagination.total
  } catch (e) {
    loadError.value = errorMessage(e, 'Could not load users')
  } finally {
    isLoading.value = false
  }
}
function reload() {
  page.value = 1
  load()
}
let timer: ReturnType<typeof setTimeout> | undefined
function debouncedReload() {
  clearTimeout(timer)
  timer = setTimeout(reload, 300)
}

const required = (v: string) => !!v?.trim() || 'Required'
const userDialog = ref(false)
const formValid = ref(false)
const editing = ref<AdminUser | null>(null)
const form = reactive({ firstName: '', lastName: '', email: '', role: 'manager' as Role, password: '' })

function openCreate() {
  editing.value = null
  Object.assign(form, { firstName: '', lastName: '', email: '', role: 'manager', password: '' })
  userDialog.value = true
}
function openEdit(u: AdminUser) {
  editing.value = u
  Object.assign(form, { firstName: u.first_name, lastName: u.last_name, email: u.email, role: u.role, password: '' })
  userDialog.value = true
}

async function saveUser() {
  saving.value = true
  try {
    if (editing.value) {
      await api.put(`/users/${editing.value.id}`, {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim(),
        ...(form.role !== editing.value.role ? { role: form.role } : {}),
      })
    } else {
      await api.post('/users', { first_name: form.firstName.trim(), last_name: form.lastName.trim(), email: form.email.trim(), role: form.role, password: form.password })
    }
    form.password = ''
    toast.success('User saved')
    userDialog.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    saving.value = false
  }
}

async function toggleActive(u: AdminUser) {
  try {
    await api.put(`/users/${u.id}`, { isActive: !u.is_active })
    toast.success(u.is_active ? 'User deactivated and signed out' : 'User activated')
    await load()
  } catch (e) {
    toast.error(errorMessage(e))
  }
}

const target = ref<AdminUser | null>(null)
const resetDialog = ref(false)
const resetPassword = ref('')
function openReset(u: AdminUser) {
  target.value = u
  resetPassword.value = ''
  resetDialog.value = true
}
async function confirmReset() {
  if (!target.value) return
  saving.value = true
  try {
    await api.post(`/users/${target.value.id}/reset-password`, { newPassword: resetPassword.value })
    resetPassword.value = ''
    toast.success('Password reset')
    resetDialog.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    saving.value = false
  }
}

const deleteDialog = ref(false)
function askDelete(u: AdminUser) {
  target.value = u
  deleteDialog.value = true
}
async function confirmDelete() {
  if (!target.value) return
  saving.value = true
  try {
    await api.delete(`/users/${target.value.id}`)
    toast.success('User deleted')
    deleteDialog.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    saving.value = false
  }
}

onMounted(() => business.load().catch(() => undefined))
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.transparent-table :deep(.v-data-table__td),
.transparent-table :deep(.v-data-table__th) {
  border-bottom: 1px solid rgba(148, 163, 184, 0.2) !important;
}

.transparent-table :deep(.v-data-table__tbody tr:hover) {
  background: rgba(59, 130, 246, 0.05) !important;
}
</style>