import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '../api/apiClient'
import { printKOT } from '../utils/printKOT'
import InventoryPage from './InventoryPage'
import OrdersPage from './OrdersPage'
import POSPage from './POSPage'
import RecipesPage from './RecipesPage'
import PaymentSettingsTab from './settings/PaymentSettingsTab'

const user = { userId: 'u', role: 'Owner', restaurantId: 'r1', outletId: 'out1', permissions: [] as string[] }
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user }) }))
vi.mock('../api/apiClient', () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))
const socketHandlers: Record<string, (data: any) => void> = {}
vi.mock('../api/socket', () => ({
  default: { on: (e: string, h: any) => { socketHandlers[e] = h }, off: vi.fn() },
}))
vi.mock('../utils/printKOT', () => ({ printKOT: vi.fn().mockResolvedValue({ success: true }) }))

let responses: Record<string, any>
const api = vi.mocked(apiClient)
beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  user.role = 'Owner'
  user.permissions = []
  responses = {}
  api.get.mockImplementation(async (url: string) => {
    const key = Object.keys(responses).find((k) => url.split('?')[0] === k)
    return { data: key ? responses[key] : [] } as any
  })
  api.post.mockResolvedValue({ data: { id: 'new1' } } as any)
  api.patch.mockResolvedValue({ data: {} } as any)
})
afterEach(cleanup)
const show = (page: any) => render(<MemoryRouter>{page}</MemoryRouter>)
const field = (label: RegExp) => {
  const el = screen.getByText(label)
  return el.parentElement!.querySelector(`label:nth-of-type(${[...el.parentElement!.querySelectorAll('label')].indexOf(el as any) + 1}) + *`) as HTMLInputElement
}

describe('POS', () => {
  beforeEach(() => {
    responses['/menu/admin'] = [
      { id: 'm1', name: 'Dosa', price: 100, is_available: true, categoryId: 'c1', outletOverrides: [{ price: 120, isAvailable: null }] },
      { id: 'm2', name: 'Vada', price: 50, is_available: true, categoryId: 'c1', outletOverrides: [{ price: null, isAvailable: false }] },
    ]
    responses['/restaurants/r1/tables'] = [
      { id: 't1', table_number: '1', is_active: true },
      { id: 'tk', table_number: 'Takeaway', is_active: true },
    ]
    responses['/settings/restaurant/r1'] = { settings: { paymentSettings: { taxRate: 5 } } }
  })
  const checkout = async (...clicks: RegExp[]) => {
    show(<POSPage />)
    fireEvent.click(await screen.findByText('Dosa'))
    await screen.findAllByText('₹126.00')
    clicks.forEach((name) => fireEvent.click(screen.getByRole('button', { name })))
    fireEvent.click(screen.getByRole('button', { name: /Process/ }))
    await waitFor(() => expect(api.post).toHaveBeenCalled())
    return api.post.mock.calls[0][1] as any
  }

  it('uses the outlet price and sends the chosen payment method', async () => {
    const body = await checkout(/UPI/)
    expect(api.get.mock.calls.some(([url]) => /menu\/admin.*outletId=out1/.test(url))).toBe(true)
    expect(body).toMatchObject({ tableId: 't1', orderType: 'DineIn', paymentStatus: 'Paid', paymentMethod: 'UPI' })
  })
  it('Pay Later leaves the order unpaid', async () => {
    expect(await checkout(/Pay Later/)).not.toHaveProperty('paymentStatus')
  })
  it('staff who cannot take payments can still place orders', async () => {
    user.role = 'Waiter'
    expect(await checkout()).not.toHaveProperty('paymentStatus')
  })
  it.each([/^Takeaway$/, /^Delivery$/])('%s is sent as a takeaway without a table', async (mode) => {
    const body = await checkout(mode)
    expect(body.orderType).toBe('Takeaway')
    expect(body).not.toHaveProperty('tableId')
  })
  it('does not sell a dish switched off for this outlet', async () => {
    show(<POSPage />)
    fireEvent.click(await screen.findByText('Vada'))
    expect(screen.getByRole('button', { name: /Process/ })).toHaveProperty('disabled', true)
  })
  it("prints the server's figures and records the KOT as printed", async () => {
    localStorage.setItem('onomex_kot_printer', 'P1')
    api.post.mockResolvedValue({
      data: { id: 'o9', subtotal: 120, tax: 6, total: 126, items: [{ name: 'Dosa', quantity: 1, unitPrice: 120 }], orderType: 'DineIn' },
    } as any)
    await checkout()
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/printers/order/o9/mark-printed', { printType: 'KOT' }),
    )
    expect(vi.mocked(printKOT).mock.calls[0][0]).toMatchObject({ tax: 6, total: 126 })
  })
})

describe('Inventory', () => {
  beforeEach(() => {
    responses['/inventory/items'] = [
      { id: 'i1', ingredientId: 'g1', name: 'Rice', unit: 'kg', currentStock: 10, reorderLevel: 4, costPerUnit: 50 },
    ]
    responses['/inventory/forecast'] = { items: [{ inventoryItemId: 'i1', avgDailyUse: 2.5, daysUntilStockout: 4 }] }
  })
  it('shows the reorder level and daily use from the API', async () => {
    show(<InventoryPage />)
    expect(await screen.findByText('4 kg')).toBeTruthy()
    expect(screen.getByText('2.5 kg/d')).toBeTruthy()
  })
  it('stock-in sends cost and supplier in the fields the API accepts', async () => {
    show(<InventoryPage />)
    fireEvent.click(await screen.findByTitle('Stock In (+)'))
    fireEvent.change(field(/Quantity to Add/), { target: { value: '5' } })
    fireEvent.change(field(/Supplier/), { target: { value: 'INV-7' } })
    fireEvent.click(screen.getByText('Confirm Stock In'))
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/inventory/items/i1/stock-in', { quantity: 5, costPerUnit: 50, referenceId: 'INV-7' }),
    )
  })
  it.each([
    ['Wastage', '7', { type: 'Wastage', quantity: 3 }],
    ['Correction', '14', { type: 'Correction', countedStock: 14 }],
  ])('adjusting by %s to %s', async (reason, qty, body) => {
    show(<InventoryPage />)
    fireEvent.click(await screen.findByTitle('Adjust Stock'))
    fireEvent.change(field(/New Stock Quantity/), { target: { value: qty } })
    fireEvent.change(field(/^Reason/), { target: { value: reason } })
    fireEvent.click(screen.getByText('Save Adjustment'))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/inventory/items/i1/adjust', body))
  })
  it('a new ingredient sends only known fields', async () => {
    show(<InventoryPage />)
    await screen.findByText('4 kg')
    fireEvent.click(screen.getByText('+ Add Ingredient'))
    fireEvent.change(field(/Ingredient Name/), { target: { value: 'Ghee' } })
    fireEvent.click(screen.getByText('Create Ingredient'))
    await waitFor(() => expect(api.post).toHaveBeenCalled())
    expect(api.post.mock.calls[0][1]).toEqual({
      outletId: 'out1', name: 'Ghee', category: 'Produce', unit: 'kg', currentStock: 0, reorderLevel: 5, costPerUnit: 0,
    })
  })
})

describe('Recipes', () => {
  beforeEach(() => {
    responses['/menu/admin'] = [{ id: 'm1', name: 'Biryani', price: 200, categoryId: 'c1', is_available: true }]
    responses['/categories'] = [{ id: 'c1', name: 'Mains' }]
    responses['/inventory/items'] = [
      { id: 'i1', ingredientId: 'g1', name: 'Rice', unit: 'kg', currentStock: 10, costPerUnit: 50 },
      { id: 'i2', ingredientId: 'g2', name: 'Ghee', unit: 'kg', currentStock: 10, costPerUnit: 500 },
    ]
    responses['/recipes'] = [
      { id: 'rc', menuItemId: 'm1', ingredients: [{ ingredientId: 'g1', quantity: 2, ingredient: { id: 'g1', name: 'Rice', unit: 'kg' } }] },
    ]
  })
  it('costs a saved recipe and saves it back by ingredient id', async () => {
    show(<RecipesPage />)
    expect((await screen.findAllByText('₹100', { selector: 'b' })).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByText('Biryani'))
    fireEvent.click(await screen.findByText('Save recipe'))
    await waitFor(() => expect(api.post).toHaveBeenCalled())
    expect((api.post.mock.calls[0][1] as any).ingredients).toEqual([{ ingredientId: 'g1', quantity: 2 }])
  })
  it('a new dish reuses its existing category', async () => {
    show(<RecipesPage />)
    await screen.findByText('Biryani')
    fireEvent.click(screen.getByText('+ New Recipe'))
    fireEvent.change(field(/Dish Name/), { target: { value: 'Pulao' } })
    fireEvent.change(field(/^Category/), { target: { value: 'mains' } })
    fireEvent.change(field(/Selling Price/), { target: { value: '150' } })
    fireEvent.click(screen.getByText(/Create & Map/))
    await waitFor(() => expect(api.post).toHaveBeenCalled())
    expect(api.post.mock.calls[0]).toEqual([
      '/menu',
      { restaurantId: 'r1', categoryId: 'c1', name: 'Pulao', price: 150, is_available: true },
    ])
  })
})

describe('Orders', () => {
  it('the open order keeps its latest version after each change', async () => {
    const base = { id: 'order-aaaaaaaa', orderType: 'Takeaway', total: 10, items: [], createdAt: new Date().toISOString() }
    responses['/orders'] = [{ ...base, status: 'Pending', version: 1 }]
    api.patch.mockResolvedValueOnce({ data: { ...base, status: 'Confirmed', version: 2 } } as any)
    show(<OrdersPage />)
    fireEvent.click(await screen.findByText(/All Orders/))
    fireEvent.click(await screen.findByTitle(/view|inspect|details/i))
    fireEvent.click(await screen.findByText('Mark Confirmed'))
    await screen.findByText('Mark Preparing')
    socketHandlers['order:updated:r1']({ ...base, status: 'Confirmed', version: 5 })
    fireEvent.click(await screen.findByText('Mark Preparing'))
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(2))
    expect(api.patch.mock.calls.map((c: any) => c[1].version)).toEqual([1, 5])
  })
})

describe('Payment settings', () => {
  it('saves the GST rate and shows one stored under the old name', async () => {
    responses['/settings/restaurant/r1'] = { settings: { paymentSettings: { gstRate: 5 } } }
    show(<PaymentSettingsTab />)
    const input = (await screen.findByLabelText(/GST rate/i)) as HTMLInputElement
    expect(input.value).toBe('5')
    fireEvent.change(input, { target: { value: '12' } })
    fireEvent.click(screen.getByText('Save Changes'))
    await waitFor(() => expect(api.patch).toHaveBeenCalled())
    expect((api.patch.mock.calls[0][1] as any).config.paymentSettings.taxRate).toBe(12)
  })
})
