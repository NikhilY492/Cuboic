import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '../api/apiClient'
import { useMutationQueue } from './useMutationQueue'

vi.mock('../api/apiClient', () => ({ apiClient: { patch: vi.fn() } }))
const patch = vi.mocked(apiClient.patch)
const stored = () => JSON.parse(localStorage.getItem('onomex_desktop_mutation_queue') || '[]')
const fail = (status?: number) => Promise.reject(status ? { response: { status } } : new Error('Network Error'))

describe('desktop offline queue', () => {
  beforeEach(() => {
    localStorage.clear()
    patch.mockReset()
  })
  const queueStatus = async (...statuses: string[]) => {
    const { result } = renderHook(() => useMutationQueue())
    await act(async () => {
      statuses.forEach((status) => result.current.enqueue('UPDATE_STATUS', { orderId: 'o1', status }, 1))
    })
    await act(async () => { await result.current.drain() })
  }

  it.each([401, 408, 429, 500, undefined])('keeps the action when the server answers %s', async (status) => {
    patch.mockImplementation(() => fail(status))
    await queueStatus('Confirmed')
    expect(stored()).toHaveLength(1)
  })
  it.each([400, 403, 404, 409])('drops an action the server refuses (%s)', async (status) => {
    patch.mockImplementation(() => fail(status))
    await queueStatus('Confirmed')
    await waitFor(() => expect(stored()).toHaveLength(0))
  })
  it('two offline changes to one order do not conflict with each other', async () => {
    let version = 1
    patch.mockImplementation(async (_url, body: any) => {
      if (body.version !== version) return fail(409) as any
      return { data: { version: ++version } }
    })
    await queueStatus('Confirmed', 'Preparing')
    await waitFor(() => expect(stored()).toHaveLength(0))
    expect(version).toBe(3)
  })
})
