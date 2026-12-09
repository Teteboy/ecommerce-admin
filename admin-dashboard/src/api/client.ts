/**
 * Single HTTP client for the dashboard.
 *  - Attaches the session token to every request (views no longer call fetch() directly).
 *  - On 401 the session is cleared and the user is sent to the login page.
 *  - Errors are normalised to ApiError with the backend's code, message and request ID.
 * Nothing here logs tokens or request bodies.
 */
import axios, { AxiosError } from 'axios'

export const TOKEN_KEY = 'auth_token'
export const USER_KEY = 'auth_user'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
    readonly requestId?: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export interface ApiEnvelope<T> {
  success: boolean
  message?: string
  data: T
}

export const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 30000,
})

http.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY)
  if (token) config.headers.set('Authorization', `Bearer ${token}`)
  return config
})

type UnauthorizedHandler = () => void
let onUnauthorized: UnauthorizedHandler = () => undefined
export const setUnauthorizedHandler = (fn: UnauthorizedHandler) => {
  onUnauthorized = fn
}

http.interceptors.response.use(
  (response) => response,
  (error: AxiosError<any>) => {
    const status = error.response?.status ?? 0
    const body = error.response?.data
    const code = body?.error?.code ?? (status ? 'HTTP_' + status : 'NETWORK_ERROR')
    const message =
      body?.message ?? (status ? `Request failed (${status})` : 'The server could not be reached. Check your connection.')
    if (status === 401 && !String(error.config?.url ?? '').endsWith('/auth/login')) onUnauthorized()
    return Promise.reject(new ApiError(message, status, code, body?.error?.details, body?.meta?.requestId))
  },
)

/** GET/POST/... helpers returning the `data` field of the standard envelope. */
export const api = {
  async get<T>(url: string, params?: Record<string, unknown>): Promise<T> {
    return (await http.get<ApiEnvelope<T>>(url, { params: clean(params) })).data.data
  },
  async post<T>(url: string, body?: unknown): Promise<ApiEnvelope<T>> {
    return (await http.post<ApiEnvelope<T>>(url, body)).data
  },
  async put<T>(url: string, body?: unknown): Promise<ApiEnvelope<T>> {
    return (await http.put<ApiEnvelope<T>>(url, body)).data
  },
  async patch<T>(url: string, body?: unknown): Promise<ApiEnvelope<T>> {
    return (await http.patch<ApiEnvelope<T>>(url, body)).data
  },
  async delete<T>(url: string): Promise<ApiEnvelope<T>> {
    return (await http.delete<ApiEnvelope<T>>(url)).data
  },
  async upload<T>(url: string, form: FormData): Promise<ApiEnvelope<T>> {
    return (await http.post<ApiEnvelope<T>>(url, form)).data
  },
}

/** Drops empty filter values so they are not sent as `?status=`. */
function clean(params?: Record<string, unknown>) {
  if (!params) return undefined
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''))
}

/**
 * Text to show for an error. The i18n module registers a translator: in English the server's own
 * message is shown; in other languages well-known server messages and error codes are translated.
 */
let errorTranslator: ((e: ApiError) => string | null) | null = null
export function setErrorTranslator(fn: (e: ApiError) => string | null): void {
  errorTranslator = fn
}

export const errorMessage = (e: unknown, fallback?: string) =>
  e instanceof ApiError
    ? (errorTranslator?.(e) ?? e.message)
    : e instanceof Error
      ? e.message || fallback || 'Something went wrong'
      : fallback || 'Something went wrong'
