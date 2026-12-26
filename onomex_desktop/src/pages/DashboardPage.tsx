import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { OrderStatus, SocketEvents } from '@onomex/shared'
import { apiClient } from '../api/apiClient'
import socket from '../api/socket'
import { useAuth } from '../contexts/AuthContext'
import {
  analyticsApi,
  type CustomerInsights,
  type MenuAnalytics,
  type RevenueTrends,
} from '../api/analytics'
import { HexBadge, KpiCustomIcon, PosIcon } from '../components/PosIcons'

interface OrderRecord {
  id: string
  total?: number
  totalAmount?: number
  status?: string
  createdAt?: string
}

interface RobotRecord {
  id: string
  status?: string
  isOnline?: boolean
}

type RangeKey = 'today' | 'week' | 'month' | 'quarter' | 'year' | 'custom'

const CAT_COLORS = ['#2f8fd0', '#5a9a14', '#f06a1d', '#7c4dff', '#e5484d', '#0ea5e9']
const CAT_ICONS = ['cloche', 'cup', 'glass', 'bucket', 'pie', 'list']

function fmtCompact(val: number): string {
  if (val >= 100000) return `${(val / 100000).toFixed(1)}L`
  if (val >= 1000) return `${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}k`
  return `${Math.round(val)}`
}

function buildSmoothSvgPath(points: { x: number; y: number }[]) {
  if (points.length === 0) return { line: '', area: '' }
  if (points.length === 1) {
    const p = points[0]
    return {
      line: `M 0 ${p.y} L 1000 ${p.y}`,
      area: `M 0 300 L 0 ${p.y} L 1000 ${p.y} L 1000 300 Z`,
    }
  }
  let line = `M ${points[0].x} ${points[0].y}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i]
    const p1 = points[i + 1]
    const cx = (p0.x + p1.x) / 2
    line += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`
  }
  const area = `${line} L ${points[points.length - 1].x} 300 L ${points[0].x} 300 Z`
  return { line, area }
}

export default function DashboardPage() {
  const { user } = useAuth()
  const [orders, setOrders] = useState<OrderRecord[]>([])
  const [robots, setRobots] = useState<RobotRecord[]>([])
  const [revenueTrends, setRevenueTrends] = useState<RevenueTrends | null>(null)
  const [menuAnalytics, setMenuAnalytics] = useState<MenuAnalytics | null>(null)
  const [customerInsights, setCustomerInsights] = useState<CustomerInsights | null>(null)
  const [loading, setLoading] = useState(true)

  const [range, setRange] = useState<RangeKey>('week')
  const [customOpen, setCustomOpen] = useState(false)
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() - 14)
    return d.toISOString().split('T')[0]
  })
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().split('T')[0])
  const [appliedCustom, setAppliedCustom] = useState<{ start: string; end: string } | null>(null)

  const [hoverBarIdx, setHoverBarIdx] = useState<number | null>(null)
  const [hoverPeakIdx, setHoverPeakIdx] = useState<number | null>(null)
  const [catView, setCatView] = useState<'bubble' | 'list'>('bubble')

  const getDateRange = (key: RangeKey) => {
    const end = new Date()
    const start = new Date()
    let timeframe: 'daily' | 'weekly' | 'monthly' = 'daily'
    if (key === 'today') {
      start.setHours(0, 0, 0, 0)
    } else if (key === 'week') {
      start.setDate(end.getDate() - 6)
    } else if (key === 'month') {
      start.setDate(end.getDate() - 29)
    } else if (key === 'quarter') {
      start.setDate(end.getDate() - 89)
      timeframe = 'weekly'
    } else if (key === 'year') {
      start.setFullYear(end.getFullYear() - 1)
      timeframe = 'monthly'
    } else if (key === 'custom' && appliedCustom) {
      return { start: appliedCustom.start, end: appliedCustom.end, timeframe: 'daily' as const }
    }
    return {
      start: start.toISOString().split('T')[0],
      end: end.toISOString().split('T')[0],
      timeframe,
    }
  }

  useEffect(() => {
    const fetchLiveOps = async () => {
      try {
        const outletQuery = user?.outletId ? `?outletId=${user.outletId}` : ''
        const [ordersRes, robotsRes] = await Promise.allSettled([
          apiClient.get(`/orders${outletQuery}`),
          apiClient.get('/robots'),
        ])
        if (ordersRes.status === 'fulfilled') setOrders(ordersRes.value.data || [])
        if (robotsRes.status === 'fulfilled') setRobots(robotsRes.value.data || [])
      } catch (err) {
        console.error('Failed to load live dashboard data', err)
      }
    }

    fetchLiveOps()

    const rId = user?.restaurantId
    if (!rId) return
    const onNewOrder = (newOrder: OrderRecord) => {
      setOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== newOrder.id)])
    }
    const onOrderUpdate = (updatedOrder: OrderRecord) => {
      setOrders((prev) => prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o)))
    }
    const newEvt = `${SocketEvents.OrderNew}:${rId}`
    const updEvt = `${SocketEvents.OrderUpdated}:${rId}`
    socket.on(newEvt, onNewOrder)
    socket.on(updEvt, onOrderUpdate)
    return () => {
      socket.off(newEvt, onNewOrder)
      socket.off(updEvt, onOrderUpdate)
    }
  }, [user?.outletId, user?.restaurantId])

  useEffect(() => {
    const rId = user?.restaurantId
    if (!rId) {
      setLoading(false)
      return
    }
    const fetchAnalytics = async () => {
      setLoading(true)
      const { start, end, timeframe } = getDateRange(range)
      try {
        const [revRes, menuRes, custRes] = await Promise.allSettled([
          analyticsApi.getRevenueTrends(rId, start, end, timeframe),
          analyticsApi.getMenuAnalytics(rId, start, end),
          analyticsApi.getCustomerInsights(rId, start, end),
        ])
        if (revRes.status === 'fulfilled') setRevenueTrends(revRes.value)
        if (menuRes.status === 'fulfilled') setMenuAnalytics(menuRes.value)
        if (custRes.status === 'fulfilled') setCustomerInsights(custRes.value)
      } catch (err) {
        console.error('Analytics fetch error:', err)
      } finally {
        setLoading(false)
      }
    }
    fetchAnalytics()
  }, [user?.restaurantId, range, appliedCustom])

  // KPI computations
  const todayStr = new Date().toISOString().split('T')[0]
  const yesterdayDate = new Date()
  yesterdayDate.setDate(yesterdayDate.getDate() - 1)
  const yesterdayStr = yesterdayDate.toISOString().split('T')[0]

  const todayOrders = orders.filter((o) => o.createdAt?.startsWith(todayStr) && o.status !== 'Cancelled')
  const yesterdayOrders = orders.filter(
    (o) => o.createdAt?.startsWith(yesterdayStr) && o.status !== 'Cancelled'
  )

  const todayRevenue = todayOrders.reduce((s, o) => s + Number(o.total ?? o.totalAmount ?? 0), 0)
  const yesterdayRevenue = yesterdayOrders.reduce((s, o) => s + Number(o.total ?? o.totalAmount ?? 0), 0)

  const growthPct =
    yesterdayRevenue > 0
      ? Math.round(((todayRevenue - yesterdayRevenue) / yesterdayRevenue) * 100)
      : todayRevenue > 0
      ? 100
      : 0

  const completedToday = todayOrders.filter((o) =>
    o.status === OrderStatus.Delivered
  ).length
  const pendingToday = Math.max(0, todayOrders.length - completedToday)

  const activeOrders = orders.filter((o) =>
    [
      OrderStatus.Pending,
      OrderStatus.Confirmed,
      OrderStatus.Preparing,
      OrderStatus.Ready,
      OrderStatus.Assigned,
    ].includes((o.status || '') as any)
  )
  const inKitchenCount = activeOrders.filter((o) =>
    [OrderStatus.Pending, OrderStatus.Confirmed, OrderStatus.Preparing].includes((o.status || '') as any)
  ).length
  const readyCount = activeOrders.filter((o) => o.status === OrderStatus.Ready).length
  const onlineRobots = robots.filter((r) => Boolean(r.isOnline)).length

  // Revenue bar points
  const bars = useMemo(() => {
    const raw = revenueTrends?.trends || []
    if (raw.length > 0) {
      return raw.map((pt) => ({
        label: pt.date.length >= 10 ? pt.date.slice(5) : pt.date,
        fullLabel: pt.date,
        revenue: Number(pt.revenue || 0),
        orders: Number(pt.volume || 0),
      }))
    }
    return []
  }, [revenueTrends])

  const maxRev = useMemo(() => {
    const m = Math.max(...bars.map((b) => b.revenue), 1000)
    return Math.ceil(m / 1000) * 1000
  }, [bars])

  const activeBarIdx = hoverBarIdx !== null && bars[hoverBarIdx] ? hoverBarIdx : bars.length - 1

  // Peak hours curve
  const peakHours = useMemo(() => {
    const rawPeak = revenueTrends?.peakHours || []
    if (rawPeak.length > 0) {
      return rawPeak.map((p) => {
        const h = p.hour % 24
        return {
          hour: h,
          label: `${h === 0 ? 12 : h > 12 ? h - 12 : h}${h >= 12 ? 'p' : 'a'}`,
          orders: Number(p.count || 0),
        }
      })
    }
    const weekday = revenueTrends?.hourlyDemand?.weekday || []
    if (weekday.length > 0) {
      return weekday.map((p) => {
        const h = p.hour % 24
        return {
          hour: h,
          label: `${h === 0 ? 12 : h > 12 ? h - 12 : h}${h >= 12 ? 'p' : 'a'}`,
          orders: Math.round(Number(p.avgOrders || 0)),
        }
      })
    }
    return Array.from({ length: 12 }, (_, idx) => {
      const hour = (idx * 2) % 24
      return { hour, label: `${hour === 0 ? 12 : hour > 12 ? hour - 12 : hour}${hour >= 12 ? 'p' : 'a'}`, orders: 0 }
    })
  }, [revenueTrends])

  const peakSvg = useMemo(() => {
    const maxOrders = Math.max(...peakHours.map((p) => p.orders), 5)
    const pts = peakHours.map((p, i) => ({
      x: peakHours.length > 1 ? (i / (peakHours.length - 1)) * 1000 : 500,
      y: Math.max(24, 280 - (p.orders / maxOrders) * 235),
    }))
    return { pts, ...buildSmoothSvgPath(pts), maxOrders }
  }, [peakHours])

  const activePeakIdx =
    hoverPeakIdx !== null && peakHours[hoverPeakIdx]
      ? hoverPeakIdx
      : peakHours.reduce((best, p, i, arr) => (p.orders > arr[best].orders ? i : best), 0)

  const categories = useMemo(() => {
    const rawCats = menuAnalytics?.categoryPerformance || []
    const totalRev = rawCats.reduce((s, c) => s + Number(c.revenue || 0), 0)
    return rawCats.map((c) => ({
      id: c.id,
      name: c.name,
      orders: Number(c.volume || 0),
      revenue: Number(c.revenue || 0),
      percentage: totalRev > 0 ? (Number(c.revenue || 0) / totalRev) * 100 : 0,
    }))
  }, [menuAnalytics])
  const totalCatOrders = categories.reduce((s, c) => s + c.orders, 0)
  const topItems = (menuAnalytics?.popularItems || []).slice(0, 6).map((item) => ({
    id: item.id,
    name: item.name,
    orders: Number(item.quantity || 0),
    revenue: Number(item.revenue || 0),
  }))

  // Customer segmentation
  const newCnt = Number(customerInsights?.newCustomers || 0)
  const retCnt = Number(customerInsights?.returningCustomers || 0)
  const regCnt = (customerInsights?.topSpenders || []).filter((s) => s.orderCount >= 5).length
  const segTotal = newCnt + retCnt + regCnt
  const newPct = segTotal > 0 ? Math.round((newCnt / segTotal) * 100) : 45
  const retPct = segTotal > 0 ? Math.round((retCnt / segTotal) * 100) : 35
  const regPct = segTotal > 0 ? Math.max(0, 100 - newPct - retPct) : 20
  const spenders = (customerInsights?.topSpenders || []).slice(0, 5)

  return (
    <div>
      {/* 4 KPI Cards */}
      <div className="g4 kd" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="sh">
            <span className="ti" style={{ '--c': '#5a9a14' } as CSSProperties}>
              <KpiCustomIcon title="Today's Revenue" fallback="cash" />
            </span>
            <span>Today&apos;s Revenue</span>
          </div>
          <div className="sv">₹{Math.round(todayRevenue).toLocaleString('en-IN')}</div>
          <div className="sd">
            <span className={growthPct >= 0 ? 'up' : 'dn'}>
              {growthPct >= 0 ? '▲' : '▼'} {Math.abs(growthPct)}%
            </span>
            <span>vs yesterday</span>
          </div>
        </div>

        <div className="card">
          <div className="sh">
            <span className="ti" style={{ '--c': '#2f8fd0' } as CSSProperties}>
              <KpiCustomIcon title="Today's Orders" fallback="orders" />
            </span>
            <span>Today&apos;s Orders</span>
          </div>
          <div className="sv">{todayOrders.length}</div>
          <div className="sd">
            <span className="up">{completedToday} done</span>
            <span>· {pendingToday} pending</span>
          </div>
        </div>

        <div className="card">
          <div className="sh">
            <span className="ti" style={{ '--c': '#f06a1d' } as CSSProperties}>
              <KpiCustomIcon title="Active Orders" fallback="pos" />
            </span>
            <span>Active Orders</span>
          </div>
          <div className="sv">{activeOrders.length}</div>
          <div className="sd">
            <span>{inKitchenCount} kitchen · {readyCount} ready</span>
          </div>
        </div>

        <div className="card">
          <div className="sh">
            <span className="ti" style={{ '--c': '#7c4dff' } as CSSProperties}>
              <KpiCustomIcon title="Robots Online" fallback="bot" />
            </span>
            <span>Robots Online</span>
          </div>
          <div className="sv">
            {onlineRobots}
            <small style={{ fontSize: 18, color: 'var(--mu)', fontWeight: 500 }}>
              /{robots.length}
            </small>
          </div>
          <div className="sd">
            <span className="up">{robots.length > 0 ? 'All operational' : 'Standard floor'}</span>
          </div>
        </div>
      </div>

      {/* Revenue Trends Card */}
      <div className="card">
        <div className="bar">
          <div>
            <h3>
              Revenue Trends <small>{loading ? 'Updating...' : 'Overview'}</small>
            </h3>
          </div>
          <div className="tr hx">
            <div className="tabs">
              {(['today', 'week', 'month', 'quarter', 'year'] as RangeKey[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={range === k ? 'on' : ''}
                  onClick={() => {
                    setRange(k)
                    setCustomOpen(false)
                    setHoverBarIdx(null)
                  }}
                >
                  {k.charAt(0).toUpperCase() + k.slice(1)}
                </button>
              ))}
            </div>
            <div className="dd">
              <button
                type="button"
                className={`btn o ${range === 'custom' ? 'on' : ''}`}
                onClick={() => setCustomOpen((o) => !o)}
              >
                <PosIcon name="day" size={16} />
                <span>Custom</span>
              </button>
              {customOpen && (
                <div className="dm" style={{ padding: 14, minWidth: 240 }}>
                  <div style={{ marginBottom: 8, fontWeight: 600 }}>Select Date Range</div>
                  <label style={{ display: 'block', fontSize: 12, color: 'var(--mu)', marginBottom: 4 }}>
                    From
                  </label>
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    style={{ width: '100%', padding: 8, marginBottom: 10 }}
                  />
                  <label style={{ display: 'block', fontSize: 12, color: 'var(--mu)', marginBottom: 4 }}>
                    To
                  </label>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    style={{ width: '100%', padding: 8, marginBottom: 12 }}
                  />
                  <button
                    type="button"
                    className="btn"
                    style={{ width: '100%' }}
                    onClick={() => {
                      setAppliedCustom({ start: customStart, end: customEnd })
                      setRange('custom')
                      setCustomOpen(false)
                    }}
                  >
                    Apply Range
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {bars.length === 0 ? (
          <div className="empty" style={{ margin: '12px 0' }}>
            {loading ? 'Loading revenue data...' : 'No revenue trend data recorded for this period.'}
          </div>
        ) : (
          <div className="rv">
            <div className="plot">
              {[1, 0.75, 0.5, 0.25, 0].map((ratio, idx) => (
                <div
                  key={idx}
                  className="gl"
                  style={{ top: `${(1 - ratio) * 100}%` }}
                >
                  <span>₹{fmtCompact(maxRev * ratio)}</span>
                </div>
              ))}

              <div className="cols">
                {bars.map((b, i) => {
                  const pct = Math.max(2, Math.round((b.revenue / maxRev) * 100))
                  const isActive = i === activeBarIdx
                  return (
                    <div
                      key={b.fullLabel + i}
                      className="cc"
                      onMouseEnter={() => setHoverBarIdx(i)}
                      onClick={() => setHoverBarIdx(i)}
                    >
                      <i className={isActive ? 'on' : ''} style={{ height: `${pct}%` }} />
                    </div>
                  )
                })}
              </div>

              {bars[activeBarIdx] && (
                <div
                  className="tp"
                  style={{
                    left: `${Math.min(88, Math.max(12, ((activeBarIdx + 0.5) / bars.length) * 100))}%`,
                    top: 10,
                  }}
                >
                  <div>{bars[activeBarIdx].fullLabel}</div>
                  <b>₹{Math.round(bars[activeBarIdx].revenue).toLocaleString('en-IN')}</b>
                  <div style={{ color: 'var(--mu)' }}>{bars[activeBarIdx].orders} orders</div>
                </div>
              )}
            </div>
            <div className="xl">
              {bars.map((b, i) => {
                const skip = bars.length > 14 && i % Math.ceil(bars.length / 8) !== 0 && i !== bars.length - 1
                return (
                  <span key={i} className={skip ? 'h' : ''}>
                    {skip ? '' : b.label}
                  </span>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Peak Hours & Category Breakdown */}
      <div className="row rd">
        <div className="card w2">
          <div className="bar">
            <div>
              <h3>
                Peak Hours <small>Hourly order distribution</small>
              </h3>
            </div>
          </div>
          <div className="pk">
            <svg viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id="pkGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2f8fd0" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#2f8fd0" stopOpacity="0.01" />
                </linearGradient>
              </defs>
              <path d={peakSvg.area} fill="url(#pkGrad)" />
              <path d={peakSvg.line} fill="none" stroke="var(--bl)" strokeWidth="3.5" />
            </svg>

            {peakHours.map((p, i) => {
              const leftPct = peakHours.length > 1 ? (i / (peakHours.length - 1)) * 100 : 50
              return (
                <div
                  key={p.hour}
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `${Math.max(0, leftPct - 4)}%`,
                    width: `${Math.max(6, 100 / Math.max(peakHours.length, 1))}%`,
                    cursor: 'pointer',
                  }}
                  onMouseEnter={() => setHoverPeakIdx(i)}
                  onClick={() => setHoverPeakIdx(i)}
                />
              )
            })}

            {peakSvg.pts[activePeakIdx] && (
              <>
                <div
                  className="v"
                  style={{ left: `${peakSvg.pts[activePeakIdx].x / 10}%` }}
                />
                <div
                  className="pkd"
                  style={{
                    left: `${peakSvg.pts[activePeakIdx].x / 10}%`,
                    top: `${(peakSvg.pts[activePeakIdx].y / 300) * 100}%`,
                  }}
                >
                  <b>
                    {peakHours[activePeakIdx].orders} ({peakHours[activePeakIdx].label})
                  </b>
                </div>
              </>
            )}
          </div>
          <div className="xl2">
            {peakHours.map((p, i) => {
              const leftPct = peakHours.length > 1 ? (i / (peakHours.length - 1)) * 100 : 50
              const hide = peakHours.length > 8 && i % 2 !== 0
              return (
                <span key={p.hour} className={hide ? 'h' : ''} style={{ left: `${leftPct}%` }}>
                  {p.label}
                </span>
              )
            })}
          </div>
        </div>

        <div className="card">
          <div className="bar">
            <div>
              <h3>
                Category Breakdown <small>{totalCatOrders} items</small>
              </h3>
            </div>
            <div className="vt">
              <button
                type="button"
                className={catView === 'bubble' ? 'on' : ''}
                onClick={() => setCatView('bubble')}
                title="Bubble view"
              >
                <PosIcon name="bubbles" size={16} />
              </button>
              <button
                type="button"
                className={catView === 'list' ? 'on' : ''}
                onClick={() => setCatView('list')}
                title="List view"
              >
                <PosIcon name="listb" size={16} />
              </button>
            </div>
          </div>

          {categories.length === 0 ? (
            <div className="empty">No category breakdown data yet.</div>
          ) : catView === 'bubble' ? (
            <div className="bb2">
              {categories.slice(0, 6).map((cat, idx) => {
                const pct = Math.max(8, Math.round(cat.percentage || 0))
                const size = Math.min(148, Math.max(78, 66 + pct * 1.4))
                const color = CAT_COLORS[idx % CAT_COLORS.length]
                return (
                  <div
                    key={cat.name}
                    style={{ '--c': color, '--s': size } as CSSProperties}
                    title={`${cat.name}: ₹${Math.round(cat.revenue).toLocaleString('en-IN')}`}
                  >
                    <b>{pct}%</b>
                    <span>{cat.name}</span>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="cl cs">
              {categories.map((cat, idx) => {
                const color = CAT_COLORS[idx % CAT_COLORS.length]
                return (
                  <div key={cat.name} className="cgr">
                    <div className="cgi" style={{ color }}>
                      <PosIcon name={CAT_ICONS[idx % CAT_ICONS.length]} size={22} />
                    </div>
                    <div className="cgn">
                      <b>{cat.name}</b>
                      <small>{cat.orders} orders</small>
                    </div>
                    <div className="cga">
                      <b>{Math.round(cat.percentage)}%</b>
                      <small>₹{Math.round(cat.revenue).toLocaleString('en-IN')}</small>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Top Selling Items & Customer Insight */}
      <div className="row">
        <div className="card">
          <div className="bar">
            <h3>
              Top Selling Items <small>Best performers</small>
            </h3>
          </div>
          {topItems.length === 0 ? (
            <div className="empty">No menu item sales recorded for this period.</div>
          ) : (
            <div>
              {topItems.map((item, idx) => (
                <div key={item.id || item.name + idx} className="li">
                  <div className="em">🍽️</div>
                  <div>
                    <b>{item.name}</b>
                    <small>{item.orders} sold</small>
                  </div>
                  <b>₹{Math.round(item.revenue).toLocaleString('en-IN')}</b>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="bar">
            <h3>
              Customer Insight <small>Retention &amp; top spenders</small>
            </h3>
          </div>

          <div className="seg">
            <div style={{ width: `${newPct}%`, background: 'var(--pr)', color: '#fff' }}>
              {newPct > 12 ? `${newPct}%` : ''}
            </div>
            <div style={{ width: `${retPct}%`, background: 'var(--bl)', color: '#fff' }}>
              {retPct > 12 ? `${retPct}%` : ''}
            </div>
            <div style={{ width: `${regPct}%`, background: 'var(--or)', color: '#fff' }}>
              {regPct > 12 ? `${regPct}%` : ''}
            </div>
          </div>

          <div className="sp" style={{ flexWrap: 'wrap', gap: 14, marginBottom: 16 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <HexBadge color="#5a9a14" /> New ({newPct}%)
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <HexBadge color="#2f8fd0" /> Returning ({retPct}%)
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <HexBadge color="#f06a1d" /> Regular ({regPct}%)
            </span>
          </div>

          {spenders.length === 0 ? (
            <div className="empty">No customer spend data available yet.</div>
          ) : (
            <div>
              {spenders.map((c, idx) => {
                const initials = (c.name || 'GU')
                  .split(' ')
                  .map((w) => w[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()
                return (
                  <div key={c.id || c.phone || idx} className="li">
                    <div className="av" style={{ marginRight: 0 }}>
                      {initials || 'GU'}
                    </div>
                    <div>
                      <b>{c.name || c.phone || 'Guest'}</b>
                      <small>
                        {c.orderCount || 1} visits
                      </small>
                    </div>
                    <b>₹{Math.round(c.totalSpent || 0).toLocaleString('en-IN')}</b>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
