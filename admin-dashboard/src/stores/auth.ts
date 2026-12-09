/**
 * Session store. The token is kept in localStorage so a page reload keeps the session; it expires
 * server-side (JWT_EXPIRES_IN) and is revoked on logout and password change. Nothing is logged.
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api, setUnauthorizedHandler, TOKEN_KEY, USER_KEY } from '@/api/client'
import type { Role, User } from '@/api/types'

const RANK: Record<Role, number> = { manager: 1, admin: 2, super_admin: 3 }

function readUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY)
    return raw ? (JSON.parse(raw) as User) : null
  } catch {
    return null
  }
}

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string | null>(localStorage.getItem(TOKEN_KEY))
  const user = ref<User | null>(token.value ? readUser() : null)
  const isLoading = ref(false)

  const isAuthenticated = computed(() => !!token.value && !!user.value)
  const mustChangePassword = computed(() => !!user.value?.mustChangePassword)
  const isAdmin = computed(() => hasPermission('admin'))
  const isManager = computed(() => hasPermission('manager'))

  function setSession(newToken: string, newUser: User) {
    token.value = newToken
    user.value = newUser
    localStorage.setItem(TOKEN_KEY, newToken)
    localStorage.setItem(USER_KEY, JSON.stringify(newUser))
  }

  function clearSession() {
    token.value = null
    user.value = null
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  }

  async function login(email: string, password: string) {
    isLoading.value = true
    try {
      const res = await api.post<{ token: string; mustChangePassword: boolean; user: User }>('/auth/login', { email, password })
      setSession(res.data.token, { ...res.data.user, mustChangePassword: res.data.mustChangePassword })
      return res.data
    } finally {
      isLoading.value = false
    }
  }

  async function logout() {
    try {
      if (token.value) await api.post('/auth/logout')
    } catch {
      // The session is cleared locally whatever the server answers.
    } finally {
      clearSession()
    }
  }

  async function fetchProfile() {
    const p = await api.get<User & { mustChangePassword: boolean }>('/auth/profile')
    user.value = { id: p.id, email: p.email, firstName: p.firstName, lastName: p.lastName, role: p.role, mustChangePassword: p.mustChangePassword }
    localStorage.setItem(USER_KEY, JSON.stringify(user.value))
  }

  async function updateProfile(data: Partial<Pick<User, 'firstName' | 'lastName' | 'email'>>) {
    const res = await api.put<User>('/auth/profile', data)
    user.value = { ...user.value!, ...res.data }
    localStorage.setItem(USER_KEY, JSON.stringify(user.value))
  }

  /** Changing the password revokes every other session; the server returns a fresh token for this one. */
  async function changePassword(currentPassword: string, newPassword: string) {
    const res = await api.put<{ token: string }>('/auth/change-password', { currentPassword, newPassword })
    setSession(res.data.token, { ...user.value!, mustChangePassword: false })
  }

  function hasPermission(required: Role) {
    if (!user.value) return false
    return (RANK[user.value.role] ?? 0) >= RANK[required]
  }

  setUnauthorizedHandler(() => {
    clearSession()
    if (window.location.pathname !== '/login') window.location.assign('/login?expired=1')
  })

  return {
    user,
    token,
    isLoading,
    isAuthenticated,
    mustChangePassword,
    isAdmin,
    isManager,
    login,
    logout,
    fetchProfile,
    updateProfile,
    changePassword,
    hasPermission,
    clearSession,
  }
})
