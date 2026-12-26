import { useEffect, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import Sidebar from './Sidebar'
import { PosIcon } from './PosIcons'
import { useTheme } from '../contexts/ThemeContext'
import { useAuth } from '../contexts/AuthContext'

const PAGE_META: Record<string, { key: string; title: string; subtitle: string }> = {
  '/dashboard': {
    key: 'dashboard',
    title: 'Dashboard',
    subtitle: 'Overview of your restaurant activity',
  },
  '/pos': {
    key: 'pos',
    title: 'POS Terminal',
    subtitle: 'Create, bill, and manage orders',
  },
  '/orders': {
    key: 'orders',
    title: 'Orders',
    subtitle: 'See and manage orders',
  },
  '/deliveries': {
    key: 'deliveries',
    title: 'RobotDispatch',
    subtitle: 'Manage robot fleet and table cabinet dispatches',
  },
  '/inventory': {
    key: 'inventory',
    title: 'Inventory',
    subtitle: 'Track stock levels and reorder on time',
  },
  '/recipes': {
    key: 'recipes',
    title: 'Recipes',
    subtitle: 'Dish costing, ingredients and margins',
  },
  '/customers': {
    key: 'crm',
    title: 'CRM & Customers',
    subtitle: 'Manage and export your customer pool for marketing.',
  },
  '/integrations': {
    key: 'integrations',
    title: 'Integrations',
    subtitle: 'Connect delivery, payment and accounting tools',
  },
  '/reports': {
    key: 'reports',
    title: 'Reports & Export',
    subtitle: 'Download your sales, tax, and GST compliance reports',
  },
  '/settings': {
    key: 'settings',
    title: 'Settings',
    subtitle: 'Manage configurations',
  },
}

export default function Layout() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { isDark, toggleTheme, isFullscreen, fullscreenSupported, toggleFullscreen } = useTheme()
  const { user, logout } = useAuth()

  const [navOpen, setNavOpen] = useState(false)
  const [accOpen, setAccOpen] = useState(false)
  const [now, setNow] = useState(() => new Date())

  const topRef = useRef<HTMLElement>(null)
  const accRef = useRef<HTMLDivElement>(null)

  const meta = PAGE_META[pathname] || PAGE_META['/dashboard']

  const initials = (user?.role || 'ON').slice(0, 2).toUpperCase()

  // Live clock for top bar pill
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])

  // Sync --chrome height CSS variable for .posw fit
  useEffect(() => {
    const syncChrome = () => {
      const topH = topRef.current?.offsetHeight || 73
      const pad = window.innerWidth <= 1000 ? 32 : 40
      document.documentElement.style.setProperty('--chrome', `${topH + pad}px`)
    }
    syncChrome()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncChrome) : null
    if (topRef.current && ro) ro.observe(topRef.current)
    window.addEventListener('resize', syncChrome)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', syncChrome)
    }
  }, [pathname])

  // Close account dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (accRef.current && !accRef.current.contains(e.target as Node)) {
        setAccOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  const dateStr = now.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  })
  const timeStr = now.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })

  return (
    <>
      <div id="app">
        <Sidebar
          isOpen={navOpen}
          onClose={() => setNavOpen(false)}
          onAccountClick={() => setAccOpen((prev) => !prev)}
          initials={initials}
        />
        <section>
          <header id="top" ref={topRef}>
            <div className="tl">
              <button
                id="ibh"
                className="ib mb"
                type="button"
                onClick={() => setNavOpen(true)}
                aria-label="Open menu"
              >
                <PosIcon name="menu" size={20} />
              </button>
              <div id="h">
                <h1>{meta.title}</h1>
                <p>{meta.subtitle}</p>
              </div>
            </div>

            <div className="tr">
              <div className="pill" id="tp">
                <span className="dp">{dateStr} </span>
                <span>{timeStr}</span>
                <button
                  id="ibc"
                  className="cal"
                  type="button"
                  title="Today's date"
                  onClick={() =>
                    toast.success(
                      now.toLocaleDateString('en-IN', {
                        weekday: 'long',
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                      })
                    )
                  }
                >
                  <PosIcon name="day" size={16} />
                </button>
              </div>

              {fullscreenSupported && (
                <button
                  id="ibf"
                  className="ib"
                  type="button"
                  title={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
                  onClick={toggleFullscreen}
                >
                  <PosIcon name="expand" size={18} />
                </button>
              )}

              <button
                id="ibm"
                className="ib"
                type="button"
                title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                onClick={toggleTheme}
              >
                <PosIcon name={isDark ? 'sun' : 'moon'} size={18} />
              </button>

              <button
                id="ibb"
                className="ib"
                type="button"
                title="Live Orders"
                onClick={() => navigate('/orders')}
              >
                <PosIcon name="bell" size={18} />
              </button>

              <div className="dd" id="acc" ref={accRef}>
                <button
                  type="button"
                  className="ib"
                  onClick={() => setAccOpen((prev) => !prev)}
                  style={{
                    background: '#e5251b',
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: 13,
                  }}
                  title="Account menu"
                >
                  {initials}
                </button>
                <div id="am" className={`dm ${accOpen ? 'open' : ''}`}>
                  <div className="who">
                    <b>{user?.role || 'Staff'} Account</b>
                    <small>Outlet: {user?.outletId ? user.outletId.slice(0, 12) : 'Active'}</small>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAccOpen(false)
                      navigate('/settings')
                    }}
                  >
                    Settings
                  </button>
                  <button
                    type="button"
                    style={{ color: 'var(--rd)' }}
                    onClick={() => {
                      setAccOpen(false)
                      logout()
                      navigate('/provision')
                    }}
                  >
                    Sign Out
                  </button>
                </div>
              </div>
            </div>
          </header>

          <main id="m" data-p={meta.key}>
            <Outlet />
          </main>
        </section>
      </div>
      <div id="bk2" className={navOpen ? 'on' : ''} onClick={() => setNavOpen(false)} />
    </>
  )
}
