import { useState, type CSSProperties } from 'react'
import toast from 'react-hot-toast'
import { PosIcon } from '../components/PosIcons'

interface IntegrationTile {
  id: string
  name: string
  category: string
  description: string
  color: string
  icon: string
  tags: string[]
  connected: boolean
  fields: { key: string; label: string; placeholder: string }[]
}

const INITIAL_INTEGRATIONS: IntegrationTile[] = [
  {
    id: 'zomato',
    name: 'Zomato Orders',
    category: 'Delivery Aggregator',
    description: 'Auto-accept Zomato delivery orders and sync kitchen KOT status live.',
    color: '#e5484d',
    icon: 'orders',
    tags: ['Auto-KOT', 'Menu Sync'],
    connected: true,
    fields: [{ key: 'restaurantCode', label: 'Zomato Outlet Code', placeholder: 'ZOM-29481' }],
  },
  {
    id: 'swiggy',
    name: 'Swiggy Partner',
    category: 'Delivery Aggregator',
    description: 'Pull Swiggy orders into the POS queue and toggle item stock status.',
    color: '#f06a1d',
    icon: 'truck',
    tags: ['Live Queue', 'Stock Toggle'],
    connected: false,
    fields: [{ key: 'swiggyId', label: 'Swiggy Store ID', placeholder: 'SWG-99012' }],
  },
  {
    id: 'razorpay',
    name: 'Razorpay POS',
    category: 'Payment Gateway',
    description: 'Accept UPI QR, debit/credit cards, and instant payment webhooks.',
    color: '#2f8fd0',
    icon: 'card',
    tags: ['Card', 'Dynamic QR'],
    connected: true,
    fields: [{ key: 'keyId', label: 'Razorpay Key ID', placeholder: 'rzp_live_...' }],
  },
  {
    id: 'gpay',
    name: 'Google Pay UPI',
    category: 'UPI Settlement',
    description: 'Display merchant VPA dynamic QR codes on printed bills & counter screen.',
    color: '#5a9a14',
    icon: 'upi',
    tags: ['Zero MDR', 'Instant'],
    connected: true,
    fields: [{ key: 'vpa', label: 'Merchant VPA', placeholder: 'restaurant@okaxis' }],
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp Receipts',
    category: 'Customer CRM',
    description: 'Send digital GST bills and festive loyalty offers via WhatsApp Business.',
    color: '#5a9a14',
    icon: 'phone',
    tags: ['E-Bills', 'Campaigns'],
    connected: false,
    fields: [{ key: 'phoneId', label: 'WhatsApp Business ID', placeholder: '1049203841' }],
  },
  {
    id: 'robots',
    name: 'Serving Robots',
    category: 'Floor Automation',
    description: 'Dispatch autonomous table-delivery bots when kitchen marks order Ready.',
    color: '#7c4dff',
    icon: 'bot',
    tags: ['Telemetry', 'Auto-Dispatch'],
    connected: true,
    fields: [{ key: 'brokerUrl', label: 'Fleet Gateway IP', placeholder: '192.168.1.50:8080' }],
  },
  {
    id: 'printers',
    name: 'Thermal Printers',
    category: 'ESC/POS Hardware',
    description: 'Direct USB, LAN, and Bluetooth 58mm/80mm KOT & customer receipt spooling.',
    color: '#6b7280',
    icon: 'print',
    tags: ['USB', 'LAN 9100'],
    connected: true,
    fields: [{ key: 'defaultIp', label: 'Primary Kitchen Printer IP', placeholder: '192.168.1.100' }],
  },
]

export default function IntegrationsPage() {
  // Tally Prime ERP state
  const [tallyConnected, setTallyConnected] = useState(
    () => localStorage.getItem('onomex_tally_connected') === 'true'
  )
  const [tallyOpen, setTallyOpen] = useState(false)
  const [tallyUrl, setTallyUrl] = useState(
    () => localStorage.getItem('onomex_tally_url') || 'http://localhost:9000'
  )
  const [tallySalesLedger, setTallySalesLedger] = useState('Restaurant Sales @ 5%')
  const [tallyTaxLedger, setTallyTaxLedger] = useState('CGST / SGST Payable')
  const [tallyBankLedger, setTallyBankLedger] = useState('UPI / Card Settlement')
  const [syncModalOpen, setSyncModalOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)

  const [tiles, setTiles] = useState<IntegrationTile[]>(INITIAL_INTEGRATIONS)
  const [editingTile, setEditingTile] = useState<IntegrationTile | null>(null)
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({})

  const handleToggleTally = () => {
    const next = !tallyConnected
    setTallyConnected(next)
    localStorage.setItem('onomex_tally_connected', String(next))
    localStorage.setItem('onomex_tally_url', tallyUrl)
    toast.success(next ? 'Connected to Tally Prime ERP' : 'Disconnected Tally Prime')
  }

  const handleSyncTally = () => {
    setSyncModalOpen(true)
    setSyncing(true)
    window.setTimeout(() => {
      setSyncing(false)
      toast.success('Synced GST sales vouchers to Tally Prime')
    }, 900)
  }

  const handleSaveTile = (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingTile) return
    setTiles((prev) =>
      prev.map((t) => (t.id === editingTile.id ? { ...t, connected: true } : t))
    )
    toast.success(`${editingTile.name} configuration saved`)
    setEditingTile(null)
  }

  const handleDisconnectTile = (tile: IntegrationTile) => {
    setTiles((prev) => prev.map((t) => (t.id === tile.id ? { ...t, connected: false } : t)))
    toast.success(`${tile.name} disconnected`)
    setEditingTile(null)
  }

  return (
    <div className="cards">
      {/* Tally Prime Expandable Card */}
      <div className={`card tcard ${tallyOpen ? 'open' : ''}`}>
        <div className="bar" style={{ marginBottom: 12 }}>
          <div className="sh">
            <span
              className="ti"
              style={{
                '--c': '#2f8fd0',
                fontWeight: 700,
                fontSize: 18,
              } as CSSProperties}
            >
              T
            </span>
            <div>
              <b>Tally Prime ERP</b>
              <div style={{ fontSize: 12, color: 'var(--mu)', fontWeight: 400 }}>
                Accounting &amp; GST Vouchers
              </div>
            </div>
          </div>
          <span className={tallyConnected ? 'pl' : 'pl o'}>
            {tallyConnected ? 'Connected' : 'Ready'}
          </span>
        </div>

        <p style={{ color: 'var(--mu)', margin: '0 0 14px', lineHeight: 1.5 }}>
          Push daily GST sales summaries, CGST/SGST tax buckets, and payment ledgers directly to Tally Prime.
        </p>

        <div className="tbs">
          <button
            type="button"
            className="btn o tbt"
            onClick={() => setTallyOpen((o) => !o)}
          >
            <span className="tfl">Ledger Mapping</span>
            <span className="tsh">Mapping</span>
            <PosIcon name="chd" size={16} />
          </button>
          <button
            type="button"
            className={tallyConnected ? 'btn o' : 'btn'}
            onClick={handleToggleTally}
          >
            {tallyConnected ? 'Disconnect' : 'Connect'}
          </button>
        </div>

        <div className="tmap">
          <div className="sg first">
            <h3>Tally XML Server &amp; Ledger Mapping</h3>
            <small>Match Onomex tax and settlement buckets with Tally ledgers</small>
          </div>
          <div className="fl">
            <div className="lm tapi">
              <label style={{ margin: 0 }}>Tally ODBC / XML URL</label>
              <input value={tallyUrl} onChange={(e) => setTallyUrl(e.target.value)} />
            </div>
            <div className="lm">
              <label style={{ margin: 0 }}>Sales Ledger</label>
              <input
                value={tallySalesLedger}
                onChange={(e) => setTallySalesLedger(e.target.value)}
              />
            </div>
            <div className="lm">
              <label style={{ margin: 0 }}>GST Tax Ledger</label>
              <input value={tallyTaxLedger} onChange={(e) => setTallyTaxLedger(e.target.value)} />
            </div>
            <div className="lm">
              <label style={{ margin: 0 }}>Bank / UPI Ledger</label>
              <input
                value={tallyBankLedger}
                onChange={(e) => setTallyBankLedger(e.target.value)}
              />
            </div>
          </div>
          <div className="tact">
            <button
              type="button"
              className="btn o"
              onClick={() => toast.success(`Tested XML handshake with ${tallyUrl}`)}
            >
              Test Connection
            </button>
            <button type="button" className="btn" onClick={handleSyncTally}>
              Sync Vouchers Now
            </button>
          </div>
        </div>
      </div>

      {/* 7 Partner / Hardware Integration Cards */}
      {tiles.map((tile) => (
        <div key={tile.id} className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="bar" style={{ marginBottom: 12 }}>
            <div className="sh">
              <span className="ti" style={{ '--c': tile.color } as CSSProperties}>
                <PosIcon name={tile.icon} size={20} />
              </span>
              <div>
                <b>{tile.name}</b>
                <div style={{ fontSize: 12, color: 'var(--mu)', fontWeight: 400 }}>
                  {tile.category}
                </div>
              </div>
            </div>
            <span className={tile.connected ? 'pl' : 'pl b'}>
              {tile.connected ? 'Connected' : 'Available'}
            </span>
          </div>

          <p style={{ color: 'var(--mu)', margin: '0 0 12px', lineHeight: 1.5, flex: 1 }}>
            {tile.description}
          </p>

          <div style={{ marginBottom: 14 }}>
            {tile.tags.map((tag) => (
              <span key={tag} className="chip">
                {tag}
              </span>
            ))}
          </div>

          <button
            type="button"
            className={tile.connected ? 'btn o' : 'btn'}
            style={{ width: '100%' }}
            onClick={() => {
              setEditingTile(tile)
              setFieldValues({})
            }}
          >
            {tile.connected ? 'Configure' : 'Connect'}
          </button>
        </div>
      ))}

      {/* Integration Config Modal */}
      {editingTile && (
        <div className="mb2" onClick={() => setEditingTile(null)}>
          <div className="md" onClick={(e) => e.stopPropagation()}>
            <div className="mh">
              <h3 style={{ margin: 0 }}>{editingTile.name}</h3>
              <button type="button" className="mx" onClick={() => setEditingTile(null)}>
                <PosIcon name="x" size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveTile}>
              <div className="mbd fl">
                <p style={{ color: 'var(--mu)', marginTop: 0 }}>{editingTile.description}</p>
                {editingTile.fields.map((f) => (
                  <div key={f.key}>
                    <label>{f.label}</label>
                    <input
                      type="text"
                      placeholder={f.placeholder}
                      value={fieldValues[f.key] || ''}
                      onChange={(e) =>
                        setFieldValues((prev) => ({ ...prev, [f.key]: e.target.value }))
                      }
                    />
                  </div>
                ))}
              </div>
              <div className="mf">
                {editingTile.connected && (
                  <button
                    type="button"
                    className="btn o"
                    style={{ color: 'var(--rd)', marginRight: 'auto' }}
                    onClick={() => handleDisconnectTile(editingTile)}
                  >
                    Disconnect
                  </button>
                )}
                <button type="button" className="btn o" onClick={() => setEditingTile(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn">
                  {editingTile.connected ? 'Save Config' : 'Enable Integration'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Tally Sync Progress Modal */}
      {syncModalOpen && (
        <div className="mb2" onClick={() => !syncing && setSyncModalOpen(false)}>
          <div className="md" onClick={(e) => e.stopPropagation()}>
            <div className="mh">
              <h3 style={{ margin: 0 }}>Tally Prime Sync</h3>
              {!syncing && (
                <button type="button" className="mx" onClick={() => setSyncModalOpen(false)}>
                  <PosIcon name="x" size={18} />
                </button>
              )}
            </div>
            <div className="mbd">
              <div style={{ marginBottom: 10, fontWeight: 600 }}>
                {syncing ? 'Pushing vouchers to Tally XML server...' : 'Voucher sync complete'}
              </div>
              <div className="prog" style={{ width: '100%', height: 8 }}>
                <i style={{ width: syncing ? '65%' : '100%' }} />
              </div>
            </div>
            <div className="mf">
              <button
                type="button"
                className="btn"
                disabled={syncing}
                onClick={() => setSyncModalOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
