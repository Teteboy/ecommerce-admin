/** Minimal axios adapter for unit tests (no network). */
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { AxiosError } from 'axios'
import { http } from './client'

const state: { status: number; body: unknown; lastRequest: InternalAxiosRequestConfig | null } = { status: 200, body: {}, lastRequest: null }

const adapter: AxiosAdapter = async (config) => {
  state.lastRequest = config
  const response = { data: state.body, status: state.status, statusText: '', headers: {}, config }
  if (state.status >= 400) throw new AxiosError('fail', String(state.status), config, null, response)
  return response
}
http.defaults.adapter = adapter

export default {
  respond(status: number, body: unknown) {
    state.status = status
    state.body = body
  },
  reset() {
    state.status = 200
    state.body = {}
    state.lastRequest = null
  },
  get lastRequest() {
    return state.lastRequest
  },
}
