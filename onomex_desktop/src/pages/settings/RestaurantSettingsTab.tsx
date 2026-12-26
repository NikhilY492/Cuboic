import { useState, useEffect } from 'react'
import { apiClient } from '../../api/apiClient'
import { useAuth } from '../../contexts/AuthContext'
import toast from 'react-hot-toast'
import { PosIcon } from '../../components/PosIcons'

export default function RestaurantSettingsTab() {
  const { user } = useAuth()
  const restaurantId = user?.restaurantId ?? ''

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [formData, setFormData] = useState({
    name: '',
    gstNumber: '',
    address: '',
    contactNumber: '',
    email: '',
    currency: 'INR',
    paymentStrategy: 'PayPerOrder',
  })

  useEffect(() => {
    if (!restaurantId) return
    apiClient
      .get(`/settings/restaurant/${restaurantId}`)
      .then((res) => {
        const data = res.data
        setFormData({
          name: data.name || '',
          gstNumber: data.gstNumber || '',
          address: data.address || '',
          contactNumber: data.contactNumber || '',
          email: data.email || '',
          currency: data.currency || 'INR',
          paymentStrategy: data.paymentStrategy || 'PayPerOrder',
        })
      })
      .catch(() => toast.error('Could not load restaurant settings'))
      .finally(() => setLoading(false))
  }, [restaurantId])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await apiClient.patch(`/settings/restaurant/${restaurantId}`, {
        basic: formData,
      })
      toast.success('Changes saved')
    } catch {
      toast.error('Could not save restaurant changes')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="empty" style={{ margin: '24px 0' }}>
        Loading restaurant profile...
      </div>
    )
  }

  return (
    <form onSubmit={handleSave} className="fl">
      <div className="sg first">
        <h3>Restaurant Identity</h3>
        <small>Printed on thermal customer receipts and GST reports</small>
      </div>

      <div className="f2">
        <div>
          <label htmlFor="rest-name">Restaurant Name</label>
          <div className="inp">
            <PosIcon name="store" size={18} />
            <input
              id="rest-name"
              required
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="Onomex Kitchen"
            />
          </div>
        </div>

        <div>
          <label htmlFor="rest-gst">GST Number (GSTIN)</label>
          <div className="inp">
            <PosIcon name="receipt" size={18} />
            <input
              id="rest-gst"
              type="text"
              value={formData.gstNumber}
              onChange={(e) => setFormData({ ...formData, gstNumber: e.target.value })}
              style={{ textTransform: 'uppercase' }}
              placeholder="22AAAAA0000A1Z5"
            />
          </div>
        </div>
      </div>

      <label htmlFor="rest-addr">Full Address</label>
      <div className="inp ta2">
        <PosIcon name="pin" size={18} />
        <textarea
          id="rest-addr"
          rows={3}
          value={formData.address}
          onChange={(e) => setFormData({ ...formData, address: e.target.value })}
          placeholder="Street, city, PIN code"
        />
      </div>

      <div className="f2">
        <div>
          <label htmlFor="rest-phone">Contact Phone</label>
          <div className="inp">
            <PosIcon name="phone" size={18} />
            <input
              id="rest-phone"
              type="text"
              value={formData.contactNumber}
              onChange={(e) => setFormData({ ...formData, contactNumber: e.target.value })}
              placeholder="+91 98765 43210"
            />
          </div>
        </div>

        <div>
          <label htmlFor="rest-email">Email Address</label>
          <div className="inp">
            <PosIcon name="mail" size={18} />
            <input
              id="rest-email"
              type="email"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              placeholder="contact@restaurant.com"
            />
          </div>
        </div>
      </div>

      <div className="sg">
        <h3>Billing Currency &amp; Payment Flow</h3>
        <small>Controls receipt formatting and QR checkout timing</small>
      </div>

      <label htmlFor="rest-curr">Base Currency</label>
      <div className="inp">
        <PosIcon name="cash" size={18} />
        <select
          id="rest-curr"
          value={formData.currency}
          onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
        >
          <option value="INR">INR (₹)</option>
          <option value="USD">USD ($)</option>
          <option value="EUR">EUR (€)</option>
          <option value="GBP">GBP (£)</option>
        </select>
      </div>

      <label>Default Payment Strategy</label>
      <div className="pfs" style={{ marginTop: 8 }}>
        <button
          type="button"
          className={`pf ${formData.paymentStrategy === 'PayPerOrder' ? 'on' : ''}`}
          onClick={() => setFormData({ ...formData, paymentStrategy: 'PayPerOrder' })}
        >
          <PosIcon name="pos" size={20} />
          <div>
            <b>Pay Per Order (QSR)</b>
            <div style={{ fontSize: 12, color: 'var(--mu)' }}>
              Settle immediately on order placement
            </div>
          </div>
        </button>

        <button
          type="button"
          className={`pf ${formData.paymentStrategy === 'PayAtEnd' ? 'on' : ''}`}
          onClick={() => setFormData({ ...formData, paymentStrategy: 'PayAtEnd' })}
        >
          <PosIcon name="dine" size={20} />
          <div>
            <b>Pay At End (Dine-in)</b>
            <div style={{ fontSize: 12, color: 'var(--mu)' }}>
              Keep table tab open until settlement
            </div>
          </div>
        </button>
      </div>

      <div className="srf" style={{ marginTop: 24, paddingInline: 0, background: 'transparent' }}>
        <span style={{ color: 'var(--mu)', fontSize: 13 }}>
          Saved changes update receipts and KOT headers immediately.
        </span>
        <button type="submit" disabled={saving} className="btn">
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>
    </form>
  )
}
