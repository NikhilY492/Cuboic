import { useState } from 'react'
import toast from 'react-hot-toast'
import { PosIcon } from '../components/PosIcons'
import RestaurantSettingsTab from './settings/RestaurantSettingsTab'
import OutletSettingsTab from './settings/OutletSettingsTab'
import PrinterSettingsTab from './settings/PrinterSettingsTab'
import OrderSettingsTab from './settings/OrderSettingsTab'
import PaymentSettingsTab from './settings/PaymentSettingsTab'
import StaffPermissionsTab from './settings/StaffPermissionsTab'
import ThemeAppearanceTab from './settings/ThemeAppearanceTab'
import BackupDataTab from './settings/BackupDataTab'

type SettingsTabKey =
  | 'restaurant'
  | 'outlet'
  | 'printers'
  | 'orders'
  | 'payments'
  | 'staff'
  | 'theme'
  | 'notifications'
  | 'integrations'
  | 'audit'
  | 'security'
  | 'backup'
  | 'tutorials'

const MENU_ITEMS: { key: SettingsTabKey; label: string; desc: string; icon: string }[] = [
  { key: 'restaurant', label: 'Restaurant Profile', desc: 'Business name, FSSAI, GSTIN & address', icon: 'store' },
  { key: 'outlet', label: 'Outlet & Geofencing', desc: 'Branch location ordering radius & coordinates', icon: 'loc' },
  { key: 'printers', label: 'Printers & Scanner', desc: 'Thermal KOT/receipt spooling & barcode hardware', icon: 'print' },
  { key: 'orders', label: 'Order Rules', desc: 'KOT routing, table timers & tax defaults', icon: 'order' },
  { key: 'payments', label: 'Payments', desc: 'Accepted tender modes, UPI VPA & tips', icon: 'card' },
  { key: 'staff', label: 'Staff & Roles', desc: 'Cashier, waiter & kitchen permissions', icon: 'users' },
  { key: 'theme', label: 'Theme & Terminal', desc: 'Light/Dark mode, touch layout & wake lock', icon: 'theme' },
  { key: 'notifications', label: 'Notifications', desc: 'Low stock alerts & KOT buzzer triggers', icon: 'bell' },
  { key: 'integrations', label: 'Integrations Sync', desc: 'Webhook endpoints & aggregator auto-accept', icon: 'integrations' },
  { key: 'audit', label: 'Audit & Logs', desc: 'Track voids, refunds & drawer opens', icon: 'list' },
  { key: 'security', label: 'Security', desc: 'PIN lock, session timeouts & 2FA', icon: 'shield' },
  { key: 'backup', label: 'Backup & Data', desc: 'Local DB snapshots & ledger exports', icon: 'db' },
]

interface TutorialGuide {
  id: string
  title: string
  summary: string
  icon: string
  steps: { title: string; body: string }[]
  note: string
}

const TUTORIALS: TutorialGuide[] = [
  {
    id: 'fast-kot',
    title: 'Billing & Instant KOT Print',
    summary: 'Create dine-in or takeaway bills in under 5 seconds.',
    icon: 'pos',
    steps: [
      { title: 'Pick Order Mode', body: 'Select Dine-in, Takeaway, or Delivery on the left vertical rail of the POS Terminal.' },
      { title: 'Assign Table', body: 'For Dine-in, pick any available table from the blue dropdown (or tap the orange table bar on touch screens).' },
      { title: 'Add Items & Tender', body: 'Tap dish cards to add them to Current Bill, select Cash / Card / UPI, and click Process & Print KOT.' },
    ],
    note: 'Enable Auto Print in the POS top toolbar so Kitchen Order Tickets print automatically without prompts.',
  },
  {
    id: 'barcode-scan',
    title: 'Barcode Order Lookup',
    summary: 'Jump to any ticket instantly with a USB handheld scanner.',
    icon: 'upi',
    steps: [
      { title: 'Enable Receipt Barcodes', body: 'Open Printers & Scanner settings and turn on Barcode on Receipts & KOT.' },
      { title: 'Scan Anywhere in Orders', body: 'Scan the printed ticket barcode; the Order Inspector opens with a confirmation chime.' },
      { title: 'Advance or Print Receipt', body: 'Click Mark Ready, Completed, or Print Customer Receipt in one tap.' },
    ],
    note: 'USB HID scanners type characters rapidly followed by Enter — no special driver is required.',
  },
  {
    id: 'recipe-bom',
    title: 'Recipe Costing & Auto Stock Deduction',
    summary: 'Link menu items to raw inventory ingredients for live margin tracking.',
    icon: 'recipes',
    steps: [
      { title: 'Add Ingredients', body: 'Create raw ingredients with purchase cost per kg/L in Inventory.' },
      { title: 'Open Recipe BOM', body: 'In Recipes, click any dish tile to open its Bill of Materials modal.' },
      { title: 'Save & Track', body: 'Add each ingredient quantity per serving and click Save recipe to calculate profit margins.' },
    ],
    note: 'Every paid POS order automatically computes predicted daily burn in Inventory.',
  },
]

const FAQS = [
  {
    q: 'Why does Auto Print show "No printer selected"?',
    a: 'Open Printers & Scanner in Settings and select your default 80mm or 58mm thermal printer for KOT and Customer Receipts.',
  },
  {
    q: 'What happens if internet drops during service?',
    a: 'Order status updates and bulk payments are queued locally via the offline mutation queue and automatically synced when connectivity returns.',
  },
  {
    q: 'How do I enable Touch Mode for Android / iPad POS tablets?',
    a: 'Go to Settings → Theme & Terminal and set Touch Mode to On. You can also toggle Large Item Cards there.',
  },
]

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<SettingsTabKey>('restaurant')

  // Local toggle preferences for Notifications / Integrations / Audit / Security tabs
  const [toggles, setToggles] = useState<Record<string, boolean>>({
    lowStockAlert: true,
    kotChime: true,
    dailyDigest: false,
    autoAcceptZomato: true,
    autoAcceptSwiggy: false,
    webhookRetries: true,
    logVoidedItems: true,
    logDrawerOpen: true,
    logPriceEdits: true,
    requirePinForRefund: true,
    autoLockCounter: false,
  })

  // Tutorials state
  const [doneTutorials, setDoneTutorials] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('onomex_done_tuts') || '[]')
    } catch {
      return []
    }
  })
  const [openGuide, setOpenGuide] = useState<TutorialGuide | null>(null)

  const toggleBool = (key: string, label: string) => {
    setToggles((prev) => {
      const next = !prev[key]
      toast.success(`${label}: ${next ? 'Enabled' : 'Disabled'}`)
      return { ...prev, [key]: next }
    })
  }

  const markTutorialDone = (id: string) => {
    setDoneTutorials((prev) => {
      const next = prev.includes(id) ? prev : [...prev, id]
      localStorage.setItem('onomex_done_tuts', JSON.stringify(next))
      return next
    })
    setOpenGuide(null)
    toast.success('Tutorial marked complete!')
  }

  const currentMeta =
    activeTab === 'tutorials'
      ? { label: 'POS Tutorials & Guides', desc: 'Interactive walkthroughs for cashiers and managers' }
      : MENU_ITEMS.find((m) => m.key === activeTab) || MENU_ITEMS[0]

  const completedPct = Math.round((doneTutorials.length / TUTORIALS.length) * 100)

  return (
    <div className="setw">
      {/* Left Settings Sidebar */}
      <aside className="sl">
        <div className="slh">
          <h3 style={{ margin: 0 }}>Settings</h3>
          <small style={{ color: 'var(--mu)' }}>Outlet &amp; terminal configuration</small>
        </div>

        <div className="sm2">
          {MENU_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={activeTab === item.key ? 'on' : ''}
              onClick={() => setActiveTab(item.key)}
            >
              <PosIcon name={item.icon} size={18} />
              <span>{item.label}</span>
              <i>
                <PosIcon name="chev" size={16} />
              </i>
            </button>
          ))}
          <button
            type="button"
            className={`stut ${activeTab === 'tutorials' ? 'on' : ''}`}
            onClick={() => setActiveTab('tutorials')}
          >
            <PosIcon name="play" size={18} />
            <span>Tutorials ({doneTutorials.length}/{TUTORIALS.length})</span>
            <i>
              <PosIcon name="chev" size={16} />
            </i>
          </button>
        </div>

        {/* Desktop Chef Tutorial Card */}
        <div
          className={`tut ${activeTab === 'tutorials' ? 'on' : ''}`}
          onClick={() => setActiveTab('tutorials')}
        >
          <div
            className="tb2"
            style={{
              backgroundImage: 'var(--chef)',
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          />
          <div className="tt">
            <div>
              <b>POS Tutorials</b>
              <small>
                {doneTutorials.length} of {TUTORIALS.length} completed
              </small>
            </div>
            <PosIcon name="play" size={22} />
          </div>
        </div>
      </aside>

      {/* Right Content Panel */}
      <div className="sr">
        <div className="srh">
          <h3 style={{ margin: 0 }}>{currentMeta.label}</h3>
          <small style={{ color: 'var(--mu)' }}>{currentMeta.desc}</small>
        </div>

        <div className="srb">
          <div className="fm">
            {activeTab === 'restaurant' && <RestaurantSettingsTab />}
            {activeTab === 'outlet' && <OutletSettingsTab />}
            {activeTab === 'printers' && <PrinterSettingsTab />}
            {activeTab === 'orders' && <OrderSettingsTab />}
            {activeTab === 'payments' && <PaymentSettingsTab />}
            {activeTab === 'staff' && <StaffPermissionsTab />}
            {activeTab === 'theme' && <ThemeAppearanceTab />}
            {activeTab === 'backup' && <BackupDataTab />}

            {activeTab === 'notifications' && (
              <div>
                <div className="sg first">
                  <h3>Notification Channels</h3>
                  <small>Control terminal chimes and inventory threshold alerts</small>
                </div>
                <div className="tgl">
                  <div>
                    <b>Low Stock Threshold Alerts</b>
                    <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
                      Highlight ingredients dropping below reorder point
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`sw ${toggles.lowStockAlert ? 'on' : ''}`}
                    onClick={() => toggleBool('lowStockAlert', 'Low Stock Alerts')}
                  />
                </div>
                <div className="tgl">
                  <div>
                    <b>New Order KOT Chime</b>
                    <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
                      Play audio chime when incoming Socket.IO order arrives
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`sw ${toggles.kotChime ? 'on' : ''}`}
                    onClick={() => toggleBool('kotChime', 'KOT Audio Chime')}
                  />
                </div>
                <div className="tgl" style={{ borderBottom: 0 }}>
                  <div>
                    <b>Daily WhatsApp EOD Summary</b>
                    <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
                      Send closing sales digest at 11:59 PM
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`sw ${toggles.dailyDigest ? 'on' : ''}`}
                    onClick={() => toggleBool('dailyDigest', 'Daily Summary')}
                  />
                </div>
              </div>
            )}

            {activeTab === 'integrations' && (
              <div>
                <div className="sg first">
                  <h3>Aggregator Automation</h3>
                  <small>Background webhook behavior for third-party orders</small>
                </div>
                <div className="tgl">
                  <div>
                    <b>Auto-Accept Zomato Orders</b>
                    <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
                      Immediately push incoming Zomato tickets to kitchen KOT
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`sw ${toggles.autoAcceptZomato ? 'on' : ''}`}
                    onClick={() => toggleBool('autoAcceptZomato', 'Zomato Auto-Accept')}
                  />
                </div>
                <div className="tgl">
                  <div>
                    <b>Auto-Accept Swiggy Orders</b>
                    <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
                      Confirm Swiggy orders automatically during peak hours
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`sw ${toggles.autoAcceptSwiggy ? 'on' : ''}`}
                    onClick={() => toggleBool('autoAcceptSwiggy', 'Swiggy Auto-Accept')}
                  />
                </div>
                <div className="tgl" style={{ borderBottom: 0 }}>
                  <div>
                    <b>Retry Failed Accounting Webhooks</b>
                    <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
                      Queue Tally &amp; ERP exports during brief network outages
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`sw ${toggles.webhookRetries ? 'on' : ''}`}
                    onClick={() => toggleBool('webhookRetries', 'Webhook Retries')}
                  />
                </div>
              </div>
            )}

            {activeTab === 'audit' && (
              <div>
                <div className="sg first">
                  <h3>Audit Trail Policies</h3>
                  <small>Immutable logs for compliance &amp; shrinkage prevention</small>
                </div>
                <div className="tgl">
                  <div>
                    <b>Log Cancelled &amp; Voided KOTs</b>
                    <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
                      Require reason code when cancelling submitted orders
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`sw ${toggles.logVoidedItems ? 'on' : ''}`}
                    onClick={() => toggleBool('logVoidedItems', 'Void Logging')}
                  />
                </div>
                <div className="tgl">
                  <div>
                    <b>Log Cash Drawer Kick Events</b>
                    <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
                      Record manual drawer opens outside cash sales
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`sw ${toggles.logDrawerOpen ? 'on' : ''}`}
                    onClick={() => toggleBool('logDrawerOpen', 'Drawer Logging')}
                  />
                </div>
                <div className="tgl" style={{ borderBottom: 0 }}>
                  <div>
                    <b>Track Menu Price &amp; BOM Edits</b>
                    <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
                      Timestamp manager updates to dish prices or recipes
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`sw ${toggles.logPriceEdits ? 'on' : ''}`}
                    onClick={() => toggleBool('logPriceEdits', 'Price Edit Audit')}
                  />
                </div>
              </div>
            )}

            {activeTab === 'security' && (
              <div>
                <div className="sg first">
                  <h3>Counter &amp; Access Security</h3>
                  <small>Protect refunds, discounts, and unattended terminals</small>
                </div>
                <div className="tgl">
                  <div>
                    <b>Require Manager Approval for Refunds</b>
                    <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
                      Lock full or partial bill reversals behind manager credentials
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`sw ${toggles.requirePinForRefund ? 'on' : ''}`}
                    onClick={() => toggleBool('requirePinForRefund', 'Refund Protection')}
                  />
                </div>
                <div className="tgl" style={{ borderBottom: 0 }}>
                  <div>
                    <b>Auto-Lock Counter After 15 Minutes Idle</b>
                    <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
                      Automatically blur terminal when cashier steps away
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`sw ${toggles.autoLockCounter ? 'on' : ''}`}
                    onClick={() => toggleBool('autoLockCounter', 'Auto-Lock Timer')}
                  />
                </div>
              </div>
            )}

            {activeTab === 'tutorials' && (
              <div className="tu">
                <div className="tuh">
                  <div>
                    <h4>Master Onomex POS</h4>
                    <p>
                      Quick step-by-step playbooks covering rapid KOT billing, barcode order lookup, and recipe BOM costing.
                    </p>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setOpenGuide(TUTORIALS[0])}
                    >
                      Start Next Guide
                    </button>
                  </div>
                  <div className="tue">👨‍🍳</div>
                </div>

                <div className="tup">
                  <div className="tupt">
                    <div>
                      <b>Onboarding Progress</b>
                      <small style={{ color: 'var(--mu)' }}>
                        {doneTutorials.length} of {TUTORIALS.length} guides completed ({completedPct}%)
                      </small>
                    </div>
                    {doneTutorials.length > 0 && (
                      <button
                        type="button"
                        className="gloc"
                        onClick={() => {
                          setDoneTutorials([])
                          localStorage.removeItem('onomex_done_tuts')
                        }}
                      >
                        Reset Progress
                      </button>
                    )}
                  </div>
                  <div className="prog" style={{ width: '100%', height: 8 }}>
                    <i style={{ width: `${completedPct}%` }} />
                  </div>
                </div>

                <div className="tug">
                  {TUTORIALS.map((g) => {
                    const isDone = doneTutorials.includes(g.id)
                    return (
                      <button
                        key={g.id}
                        type="button"
                        className={`tuc ${isDone ? 'dn' : ''}`}
                        onClick={() => setOpenGuide(g)}
                      >
                        <div className="tui">
                          <PosIcon name={g.icon} size={20} />
                        </div>
                        <div className="tub">
                          <b>{g.title}</b>
                          <small>{g.summary}</small>
                        </div>
                        <span className={isDone ? 'pl' : 'pl b'}>
                          {isDone ? 'Done' : '3 steps'}
                        </span>
                      </button>
                    )
                  })}
                </div>

                <div className="sg">
                  <h3>Frequently Asked Questions</h3>
                </div>
                <div className="faq">
                  {FAQS.map((f) => (
                    <details key={f.q}>
                      <summary>{f.q}</summary>
                      <p>{f.a}</p>
                    </details>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Interactive Guide Step Modal */}
      {openGuide && (
        <div className="mb2" onClick={() => setOpenGuide(null)}>
          <div className="md wide" onClick={(e) => e.stopPropagation()}>
            <div className="mh">
              <h3 style={{ margin: 0 }}>{openGuide.title}</h3>
              <button type="button" className="mx" onClick={() => setOpenGuide(null)}>
                <PosIcon name="x" size={18} />
              </button>
            </div>
            <div className="mbd">
              <ol className="tus">
                {openGuide.steps.map((s) => (
                  <li key={s.title}>
                    <span>
                      <b>{s.title}: </b>
                      {s.body}
                    </span>
                  </li>
                ))}
              </ol>
              <div className="tnote">
                <b>Pro Tip: </b>
                {openGuide.note}
              </div>
            </div>
            <div className="mf">
              <button type="button" className="btn o" onClick={() => setOpenGuide(null)}>
                Close
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => markTutorialDone(openGuide.id)}
              >
                Mark Complete ✓
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
