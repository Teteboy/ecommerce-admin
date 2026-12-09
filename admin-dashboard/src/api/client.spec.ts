import { afterEach, describe, expect, it, vi } from 'vitest'
import MockAdapter from './testAdapter'
import { ApiError, http, setUnauthorizedHandler, TOKEN_KEY } from './client'

afterEach(() => {
  localStorage.clear()
  MockAdapter.reset()
})

describe('API client', () => {
  it('attaches the stored session token', async () => {
    localStorage.setItem(TOKEN_KEY, 'abc')
    MockAdapter.respond(200, { success: true, data: {} })
    await http.get('/x')
    expect(MockAdapter.lastRequest?.headers?.Authorization).toBe('Bearer abc')
  })

  it('normalises backend errors with code and request id', async () => {
    MockAdapter.respond(409, { success: false, message: 'Not enough stock', error: { code: 'INSUFFICIENT_STOCK' }, meta: { requestId: 'r1' } })
    const err = await http.get('/x').catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 409, code: 'INSUFFICIENT_STOCK', message: 'Not enough stock', requestId: 'r1' })
  })

  it('ends the session on 401', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    MockAdapter.respond(401, { success: false, message: 'expired', error: { code: 'UNAUTHENTICATED' } })
    await http.get('/products').catch(() => undefined)
    expect(handler).toHaveBeenCalledOnce()
  })
})
