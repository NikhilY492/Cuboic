import { useState, useEffect } from 'react'
import { apiClient } from '../../api/apiClient'
import { useAuth } from '../../contexts/AuthContext'
import toast from 'react-hot-toast'
import { PosIcon } from '../../components/PosIcons'
import { taxRateFrom } from '../../utils/gst'

export default function PaymentSettingsTab() {
  const { user } = useAuth()
  const restaurantId = user?.restaurantId ?? ''

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [settings, setSettings] = useState<any>({
    acceptCash: true,
    acceptCard: true,
    acceptUPI: true,
    stripePublicKey: '',
    stripeSecretKey: '',
  })

  const [taxRate, setTaxRate] = useState('0')

  useEffect(() => {
    if (!restaurantId) return
    apiClient
      .get(`/settings/restaurant/${restaurantId}`)
      .then((res) => {
        if (res.data.settings?.paymentSettings) {
          setSettings((prev: any) => ({ ...prev, ...res.data.settings.paymentSettings }))
        }
        setTaxRate(String(taxRateFrom(res.data.settings)))
      })
      .catch(() => toast.error('Could not load payment settings'))
      .finally(() => setLoading(false))
  }, [restaurantId])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const res = await apiClient.patch(`/settings/restaurant/${restaurantId}`, {
        config: { paymentSettings: { ...settings, taxRate: Number(taxRate) } },
      })
      setSettings({
        ...settings,
        ...res.data.settings?.paymentSettings,
        stripeSecretKey: '',
      })
      toast.success('Payment options saved')
    } catch {
      toast.error('Could not save payment options')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="empty" style={{ margin: '24px 0' }}>
        Loading payment options...
      </div>
    )
  }

  return (
    <form onSubmit={handleSave} className="fl">
      <div className="sg first">
        <h3>Tax</h3>
        <small>Added to every new order. Existing orders keep the tax they were billed with</small>
      </div>
      <label htmlFor="gst-rate">GST rate (%)</label>
      <input
        id="gst-rate"
        type="number"
        min={0}
        max={100}
        step="any"
        required
        value={taxRate}
        onChange={(e) => setTaxRate(e.target.value)}
      />

      <div className="sg">
        <h3>Accepted Tender Modes</h3>
        <small>Enable or disable payment options at the POS counter</small>
      </div>

      <div className="tgl">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <PosIcon name="cash" size={20} />
          <div>
            <b>Cash</b>
            <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>Physical register settlement</div>
          </div>
        </div>
        <button
          type="button"
          className={`sw ${settings.acceptCash ? 'on' : ''}`}
          onClick={() => setSettings({ ...settings, acceptCash: !settings.acceptCash })}
        />
      </div>

      <div className="tgl">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <PosIcon name="card" size={20} />
          <div>
            <b>Cards (POS / Stripe)</b>
            <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>Debit, credit, and online checkout</div>
          </div>
        </div>
        <button
          type="button"
          className={`sw ${settings.acceptCard ? 'on' : ''}`}
          onClick={() => setSettings({ ...settings, acceptCard: !settings.acceptCard })}
        />
      </div>

      <div className="tgl">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <PosIcon name="upi" size={20} />
          <div>
            <b>UPI &amp; QR Apps</b>
            <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>Google Pay, PhonePe, Paytm QR</div>
          </div>
        </div>
        <button
          type="button"
          className={`sw ${settings.acceptUPI ? 'on' : ''}`}
          onClick={() => setSettings({ ...settings, acceptUPI: !settings.acceptUPI })}
        />
      </div>

      {settings.acceptCard && (
        <>
          <div className="sg">
            <h3>Card Gateway Credentials</h3>
            <small>Used for online Stripe card payments</small>
          </div>
          <label htmlFor="stripe-pk">Publishable Key</label>
          <input
            id="stripe-pk"
            type="text"
            value={settings.stripePublicKey}
            onChange={(e) => setSettings({ ...settings, stripePublicKey: e.target.value })}
            placeholder="pk_test_..."
          />
          <label htmlFor="stripe-sk">Secret Key</label>
          <input
            id="stripe-sk"
            type="password"
            value={settings.stripeSecretKey ?? ''}
            onChange={(e) => setSettings({ ...settings, stripeSecretKey: e.target.value })}
            placeholder={
              settings.stripeSecretKey === null
                ? 'Will be removed when you save'
                : settings.hasStripeSecretKey
                  ? 'Saved. Enter a new key to replace it'
                  : 'sk_test_...'
            }
          />
          {settings.hasStripeSecretKey && settings.stripeSecretKey !== null && (
            <button
              type="button"
              className="btn o"
              onClick={() => setSettings({ ...settings, stripeSecretKey: null })}
            >
              Remove saved key
            </button>
          )}
        </>
      )}

      <div className="srf" style={{ marginTop: 24, paddingInline: 0, background: 'transparent' }}>
        <span />
        <button type="submit" disabled={saving} className="btn">
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>
    </form>
  )
}
