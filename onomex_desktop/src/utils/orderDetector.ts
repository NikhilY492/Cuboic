import { apiClient } from '../api/apiClient'
import { type Order } from './printKOT'

export interface OrderDetectionResult {
  found: boolean
  order?: Order
  source: 'memory' | 'api'
  matchedCode: string
}

/**
 * Normalizes raw scanned barcode string by stripping prefixes like '#', whitespace, and newlines.
 */
export function normalizeBarcode(raw: string): string {
  if (!raw) return ''
  return raw
    .trim()
    .replace(/^#+/, '')
    .replace(/[\r\n]+$/, '')
    .trim()
}

/**
 * Matches an order from in-memory orders list or queries backend API by ID/short ID.
 */
export async function detectOrderFromBarcode(
  scannedCode: string,
  ordersInMemory: Order[] = [],
  restaurantId?: string
): Promise<OrderDetectionResult> {
  const clean = normalizeBarcode(scannedCode).toUpperCase()
  if (!clean) {
    return { found: false, source: 'memory', matchedCode: scannedCode }
  }

  // 1. Check in-memory orders first
  const inMemoryMatch = ordersInMemory.find((o) => {
    const fullId = (o.id || '').toUpperCase()
    const shortId = (o.id || '').slice(-8).toUpperCase()
    return fullId === clean || shortId === clean || fullId.endsWith(clean)
  })

  if (inMemoryMatch) {
    return {
      found: true,
      order: inMemoryMatch,
      source: 'memory',
      matchedCode: clean
    }
  }

  // 2. Query backend API by order ID/code
  try {
    const res = await apiClient.get<Order>(`/orders/${encodeURIComponent(clean)}`, {
      params: restaurantId ? { restaurantId } : undefined
    })
    if (res.data && res.data.id) {
      return {
        found: true,
        order: res.data,
        source: 'api',
        matchedCode: clean
      }
    }
  } catch {
    // 3. Fallback: try fetching all recent orders from restaurant to check
    try {
      if (restaurantId) {
        const allRes = await apiClient.get<Order[]>('/orders', {
          params: { restaurantId }
        })
        const found = allRes.data.find((o) => {
          const fullId = (o.id || '').toUpperCase()
          const shortId = (o.id || '').slice(-8).toUpperCase()
          return fullId === clean || shortId === clean || fullId.endsWith(clean)
        })
        if (found) {
          return {
            found: true,
            order: found,
            source: 'api',
            matchedCode: clean
          }
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  return {
    found: false,
    source: 'api',
    matchedCode: clean
  }
}
