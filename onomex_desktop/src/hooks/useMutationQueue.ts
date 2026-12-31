import { useState, useEffect, useCallback } from 'react'
import { apiClient } from '../api/apiClient'
import toast from 'react-hot-toast'

export type MutationType = 'UPDATE_STATUS' | 'MARK_PAID_BULK'

export interface QueuedMutation {
  id: string
  type: MutationType
  payload: any
  version?: number
  timestamp: number
}

export interface ConflictRecord {
  id: string
  type: MutationType
  payload: any
  message: string
  timestamp: number
}

const QUEUE_KEY = 'onomex_desktop_mutation_queue'
const listeners = new Set<() => void>()
let isDraining = false

function readStoredQueue(): QueuedMutation[] {
  try {
    const stored = localStorage.getItem(QUEUE_KEY)
    return stored ? JSON.parse(stored) : []
  } catch {
    return []
  }
}

function writeStoredQueue(next: QueuedMutation[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(next))
  listeners.forEach((fn) => fn())
}

// Signed out, timed out or rate limited: the action itself is still fine
const RETRYABLE = [401, 408, 425, 429]
const RETRY_MS = 30_000

/** Later offline changes to the same order were made on top of this one. */
function carryVersion(done: QueuedMutation, version?: number) {
  if (version === undefined) return
  writeStoredQueue(
    readStoredQueue().map((q) =>
      q.type === 'UPDATE_STATUS' &&
      q.payload.orderId === done.payload.orderId &&
      q.version === done.version
        ? { ...q, version }
        : q
    )
  )
}

export function useMutationQueue(onSyncSuccess?: () => void) {
  const [queue, setQueue] = useState<QueuedMutation[]>(readStoredQueue)
  const [conflicts, setConflicts] = useState<ConflictRecord[]>([])
  const [isOnline, setIsOnline] = useState(navigator.onLine)

  useEffect(() => {
    const syncFromStorage = () => setQueue(readStoredQueue())
    listeners.add(syncFromStorage)

    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      listeners.delete(syncFromStorage)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  const enqueue = useCallback((type: MutationType, payload: any, version?: number) => {
    const mutation: QueuedMutation = {
      id: Math.random().toString(36).substring(2, 9),
      type,
      payload,
      version,
      timestamp: Date.now(),
    }

    const current = readStoredQueue()
    const isDuplicate = current.some(
      (m) => m.type === type && JSON.stringify(m.payload) === JSON.stringify(payload)
    )
    if (!isDuplicate) {
      writeStoredQueue([...current, mutation])
    }

    if (!navigator.onLine) {
      toast.error('Offline. Action saved to queue.', { icon: '📡', id: 'offline-toast' })
    }

    return mutation
  }, [])

  const drain = useCallback(async (cb?: () => void) => {
    if (!navigator.onLine || isDraining) return

    if (readStoredQueue().length === 0) return

    isDraining = true
    const newConflicts: ConflictRecord[] = []
    let successCount = 0
    const remove = (id: string) => writeStoredQueue(readStoredQueue().filter((q) => q.id !== id))

    // Read the head again each time: a success can update the versions behind it
    for (let m = readStoredQueue()[0]; m; m = readStoredQueue()[0]) {
      try {
        if (m.type === 'UPDATE_STATUS') {
          const { data } = await apiClient.patch(`/orders/${m.payload.orderId}/status`, {
            status: m.payload.status,
            version: m.version,
          })
          carryVersion(m, data?.version)
        } else if (m.type === 'MARK_PAID_BULK') {
          await apiClient.patch('/orders/mark-paid-bulk', {
            orderIds: m.payload.orderIds,
          })
        }

        remove(m.id)
        successCount++
      } catch (e: any) {
        const status = e.response?.status
        if (status === 409) {
          const msg =
            e.response?.data?.message ||
            `Version conflict on ${m.type} (${m.payload?.orderId || 'bulk'}): order was updated elsewhere.`
          newConflicts.push({
            id: m.id,
            type: m.type,
            payload: m.payload,
            message: msg,
            timestamp: Date.now(),
          })
          remove(m.id)
        } else if (status >= 400 && status < 500 && !RETRYABLE.includes(status)) {
          remove(m.id)
          toast.error(e.response?.data?.message || `Queued action rejected (${status})`)
        } else {
          break
        }
      }
    }

    isDraining = false

    if (newConflicts.length > 0) {
      setConflicts((prev) => [...newConflicts, ...prev])
      toast.error(
        `${newConflicts.length} queued change(s) conflicted with newer server state — please review refreshed orders.`,
        { duration: 6000 }
      )
      if (cb) cb()
    } else if (successCount > 0) {
      if (cb) cb()
    }
  }, [])

  useEffect(() => {
    if (!isOnline || queue.length === 0) return
    drain(onSyncSuccess)
    const retry = setInterval(() => drain(onSyncSuccess), RETRY_MS)
    return () => clearInterval(retry)
  }, [isOnline, drain, queue.length, onSyncSuccess])

  const dismissConflict = useCallback((id: string) => {
    setConflicts((prev) => prev.filter((c) => c.id !== id))
  }, [])

  return { queue, conflicts, dismissConflict, enqueue, drain, isOnline }
}
