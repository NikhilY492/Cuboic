import { useState, useEffect } from 'react'
import { apiClient } from '../../api/apiClient'
import { useAuth } from '../../contexts/AuthContext'
import toast from 'react-hot-toast'

export default function OrderSettingsTab() {
  const { user } = useAuth()
  const restaurantId = user?.restaurantId ?? ''

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [settings, setSettings] = useState<any>({
    autoAcceptOrders: false,
    requireOrderPin: false,
    kotPrintDelay: 0,
    allowGuestCheckout: true,
  })

  useEffect(() => {
    if (!restaurantId) return
    apiClient
      .get(`/settings/restaurant/${restaurantId}`)
      .then((res) => {
        if (res.data.settings?.orderSettings) {
          setSettings((prev: any) => ({ ...prev, ...res.data.settings.orderSettings }))
        }
      })
      .catch(() => toast.error('Could not load order settings'))
      .finally(() => setLoading(false))
  }, [restaurantId])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await apiClient.patch(`/settings/restaurant/${restaurantId}`, {
        config: { orderSettings: settings },
      })
      toast.success('Order rules saved')
    } catch {
      toast.error('Could not save order rules')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="empty" style={{ margin: '24px 0' }}>
        Loading order rules...
      </div>
    )
  }

  return (
    <form onSubmit={handleSave} className="fl">
      <div className="sg first">
        <h3>Order Automation &amp; Security</h3>
        <small>Configure how incoming dine-in and QR orders are routed</small>
      </div>

      <div className="tgl">
        <div>
          <b>Auto-Accept Orders</b>
          <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
            Confirm new orders immediately without manual cashier approval
          </div>
        </div>
        <button
          type="button"
          className={`sw ${settings.autoAcceptOrders ? 'on' : ''}`}
          aria-pressed={settings.autoAcceptOrders}
          onClick={() =>
            setSettings({ ...settings, autoAcceptOrders: !settings.autoAcceptOrders })
          }
        />
      </div>

      <div className="tgl">
        <div>
          <b>Require Order PIN</b>
          <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
            Require a staff PIN before modifying or cancelling placed orders
          </div>
        </div>
        <button
          type="button"
          className={`sw ${settings.requireOrderPin ? 'on' : ''}`}
          aria-pressed={settings.requireOrderPin}
          onClick={() =>
            setSettings({ ...settings, requireOrderPin: !settings.requireOrderPin })
          }
        />
      </div>

      <div className="tgl">
        <div>
          <b>Allow Guest Checkout</b>
          <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
            Allow table QR ordering without customer account signup
          </div>
        </div>
        <button
          type="button"
          className={`sw ${settings.allowGuestCheckout ? 'on' : ''}`}
          aria-pressed={settings.allowGuestCheckout}
          onClick={() =>
            setSettings({ ...settings, allowGuestCheckout: !settings.allowGuestCheckout })
          }
        />
      </div>

      <div style={{ marginTop: 18 }}>
        <label htmlFor="kot-delay">KOT Print Delay (seconds)</label>
        <input
          id="kot-delay"
          type="number"
          min={0}
          value={settings.kotPrintDelay}
          onChange={(e) => setSettings({ ...settings, kotPrintDelay: Number(e.target.value) })}
          style={{ maxWidth: 220 }}
        />
        <div style={{ fontSize: 12, color: 'var(--mu)', marginTop: 4 }}>
          Optional buffer before firing tickets to the kitchen printer
        </div>
      </div>

      <div className="srf" style={{ marginTop: 24, paddingInline: 0, background: 'transparent' }}>
        <span />
        <button type="submit" disabled={saving} className="btn">
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>
    </form>
  )
}
