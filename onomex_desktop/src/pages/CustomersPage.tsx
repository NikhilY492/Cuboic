import { useEffect, useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import toast from 'react-hot-toast'
import { apiClient } from '../api/apiClient'
import { useAuth } from '../contexts/AuthContext'
import { HexBadge, PosIcon } from '../components/PosIcons'

interface CustomerRecord {
  id: string
  name?: string
  phone?: string
  email?: string
  visitCount?: number
  ordersCount?: number
  totalSpent?: number
  createdAt?: string
  lastVisitAt?: string
}

type CustTab = 'all' | 'today' | 'week'

export default function CustomersPage() {
  const { user } = useAuth()
  const [customers, setCustomers] = useState<CustomerRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<CustTab>('all')
  const [search, setSearch] = useState('')
  const [exportOpen, setExportOpen] = useState(false)
  const [sortAsc, setSortAsc] = useState(false)
  const [page, setPage] = useState(1)
  const pageSize = 10

  useEffect(() => {
    const load = async () => {
      setLoading(true)
      try {
        const res = await apiClient.get('/customers', {
          params: { restaurantId: user?.restaurantId, outletId: user?.outletId },
        })
        setCustomers(res.data || [])
      } catch (err) {
        console.error('CRM load error', err)
        toast.error('Failed to load customers')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [user?.restaurantId, user?.outletId])

  const todayStr = new Date().toISOString().split('T')[0]
  const weekAgo = useMemo(() => {
    const d = new Date()
    d.setDate(d.getDate() - 7)
    return d.getTime()
  }, [])

  const todayCount = useMemo(
    () => customers.filter((c) => c.createdAt?.startsWith(todayStr)).length,
    [customers, todayStr]
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = customers.filter((c) => {
      if (tab === 'today' && !c.createdAt?.startsWith(todayStr)) return false
      if (tab === 'week') {
        const ts = c.createdAt ? new Date(c.createdAt).getTime() : 0
        if (ts < weekAgo) return false
      }
      if (q) {
        return (
          (c.name || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q)
        )
      }
      return true
    })
    return [...list].sort((a, b) => {
      const av = Number(a.totalSpent || 0)
      const bv = Number(b.totalSpent || 0)
      return sortAsc ? av - bv : bv - av
    })
  }, [customers, tab, search, todayStr, weekAgo, sortAsc])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize)

  const exportCsv = () => {
    const header = ['Name', 'Phone', 'Email', 'Visits', 'TotalSpent', 'Joined']
    const lines = [
      header.join(','),
      ...filtered.map((c) =>
        [
          `"${(c.name || 'Guest').replace(/"/g, '""')}"`,
          `"${c.phone || ''}"`,
          `"${c.email || ''}"`,
          c.visitCount ?? c.ordersCount ?? 1,
          Math.round(Number(c.totalSpent || 0)),
          c.createdAt ? c.createdAt.split('T')[0] : '',
        ].join(',')
      ),
    ]
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `onomex-customers-${todayStr}.csv`
    a.click()
    URL.revokeObjectURL(url)
    setExportOpen(false)
    toast.success('Exported CSV')
  }

  const exportExcel = () => {
    const rows = filtered.map((c) => ({
      Name: c.name || 'Guest',
      Phone: c.phone || '',
      Email: c.email || '',
      Visits: c.visitCount ?? c.ordersCount ?? 1,
      TotalSpent: Math.round(Number(c.totalSpent || 0)),
      Joined: c.createdAt ? c.createdAt.split('T')[0] : '',
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Customers')
    XLSX.writeFile(wb, `onomex-customers-${todayStr}.xlsx`)
    setExportOpen(false)
    toast.success('Exported Excel')
  }

  return (
    <div className="pm">
      <div className="ptb">
        <div className="chs" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div className="chp">
            <HexBadge color="#5a9a14" />
            <span>Total Customer Pool</span>
            <b>{customers.length}</b>
          </div>
          <div className="chp">
            <HexBadge color="#2f8fd0" />
            <span>New Signups Today</span>
            <b>{todayCount}</b>
          </div>
        </div>

        <div className="srch">
          <PosIcon name="search" size={16} />
          <input
            type="text"
            placeholder="Search name, phone, email..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
        </div>

        <div className="dd">
          <button
            type="button"
            className="btn"
            onClick={() => setExportOpen((o) => !o)}
          >
            <PosIcon name="download" size={16} />
            <span>Export File ⌄</span>
          </button>
          {exportOpen && (
            <div className="dm">
              <button type="button" onClick={exportCsv}>
                Export CSV
              </button>
              <button type="button" onClick={exportExcel}>
                Export Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false)
                  toast.success(`Prepared broadcast list (${filtered.length} contacts)`)
                }}
              >
                WhatsApp List
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="pbody">
        <div className="vn" aria-label="Customer Cohorts">
          <button
            type="button"
            className={tab === 'all' ? 'on' : ''}
            onClick={() => {
              setTab('all')
              setPage(1)
            }}
          >
            <PosIcon name="users" size={20} />
            <span>All</span>
          </button>
          <button
            type="button"
            className={tab === 'today' ? 'on' : ''}
            onClick={() => {
              setTab('today')
              setPage(1)
            }}
          >
            <PosIcon name="day" size={20} />
            <span>Today</span>
          </button>
          <button
            type="button"
            className={tab === 'week' ? 'on' : ''}
            onClick={() => {
              setTab('week')
              setPage(1)
            }}
          >
            <PosIcon name="clock" size={20} />
            <span>This Week</span>
          </button>
        </div>

        <div className="oc">
          <div className="scr">
            <table>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Email</th>
                  <th>Visits</th>
                  <th className="so" onClick={() => setSortAsc((a) => !a)}>
                    Total Spent {sortAsc ? '↑' : '↓'}
                  </th>
                  <th>Joined</th>
                  <th>Tag</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7}>
                      <div className="empty">Loading customers...</div>
                    </td>
                  </tr>
                ) : paged.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <div className="empty">No customers found.</div>
                    </td>
                  </tr>
                ) : (
                  paged.map((c) => {
                    const name = c.name || 'Guest Diner'
                    const init = name
                      .split(' ')
                      .map((w) => w[0])
                      .join('')
                      .slice(0, 2)
                      .toUpperCase()
                    const isNewToday = c.createdAt?.startsWith(todayStr)
                    return (
                      <tr key={c.id}>
                        <td className="c1" data-l="Customer">
                          <span className="av">{init || 'GD'}</span>
                          <div className="nm">
                            <b>{name}</b>
                          </div>
                        </td>
                        <td data-l="Phone">{c.phone || '—'}</td>
                        <td data-l="Email" style={{ color: 'var(--mu)' }}>
                          {c.email || '—'}
                        </td>
                        <td data-l="Visits">{c.visitCount ?? c.ordersCount ?? 1}</td>
                        <td data-l="Spent">
                          <b>₹{Math.round(Number(c.totalSpent || 0)).toLocaleString('en-IN')}</b>
                        </td>
                        <td data-l="Joined" style={{ color: 'var(--mu)' }}>
                          {c.createdAt ? new Date(c.createdAt).toLocaleDateString() : '—'}
                        </td>
                        <td data-l="Tag">
                          {isNewToday ? (
                            <span className="pl b">Today</span>
                          ) : (
                            <span className="pl">Regular</span>
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="pg">
            <span>
              Page {page} of {totalPages} ({filtered.length} total)
            </span>
            <div>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                ‹
              </button>
              <button type="button" className="on">
                {page}
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                ›
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
