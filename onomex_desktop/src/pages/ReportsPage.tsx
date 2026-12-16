import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import * as XLSX from 'xlsx'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import toast from 'react-hot-toast'
import { apiClient } from '../api/apiClient'
import { useAuth } from '../contexts/AuthContext'
import { PosIcon } from '../components/PosIcons'

interface ReportOrder {
  id: string
  orderType?: string
  total?: number
  totalAmount?: number
  tax?: number
  subtotal?: number
  status?: string
  paymentMethod?: string
  payment?: { method?: string; status?: string }
  createdAt: string
}

export default function ReportsPage() {
  const { user } = useAuth()
  const [orders, setOrders] = useState<ReportOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [exportOpen, setExportOpen] = useState(false)
  const [page, setPage] = useState(1)
  const pageSize = 12

  useEffect(() => {
    const load = async () => {
      setLoading(true)
      try {
        const res = await apiClient.get('/orders', {
          params: { outletId: user?.outletId },
        })
        setOrders(res.data || [])
      } catch (err) {
        console.error('Reports load error', err)
        toast.error('Failed to load orders for reports')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [user?.outletId])

  const validOrders = useMemo(
    () => orders.filter((o) => o.status !== 'Cancelled'),
    [orders]
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return validOrders.filter((o) => {
      if (!q) return true
      const method = (o.payment?.method || o.paymentMethod || '').toLowerCase()
      return (
        o.id.toLowerCase().includes(q) ||
        (o.orderType || '').toLowerCase().includes(q) ||
        method.includes(q) ||
        (o.status || '').toLowerCase().includes(q)
      )
    })
  }, [validOrders, search])

  const totalSales = filtered.reduce(
    (s, o) => s + Number(o.total ?? o.totalAmount ?? 0),
    0
  )
  const taxableValue = totalSales / 1.05
  const totalGst = totalSales - taxableValue
  const cgst = totalGst / 2

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize)

  const exportCsv = () => {
    const headers = ['OrderID', 'Date', 'Type', 'TaxableValue', 'CGST_2_5', 'SGST_2_5', 'Total', 'Method', 'Status']
    const lines = [
      headers.join(','),
      ...filtered.map((o) => {
        const tot = Number(o.total ?? o.totalAmount ?? 0)
        const taxBase = tot / 1.05
        const gstHalf = (tot - taxBase) / 2
        return [
          o.id,
          new Date(o.createdAt).toISOString(),
          o.orderType || 'DineIn',
          taxBase.toFixed(2),
          gstHalf.toFixed(2),
          gstHalf.toFixed(2),
          tot.toFixed(2),
          o.payment?.method || o.paymentMethod || 'Cash',
          o.status || 'Completed',
        ].join(',')
      }),
    ]
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `onomex-gst-report-${new Date().toISOString().split('T')[0]}.csv`
    a.click()
    URL.revokeObjectURL(url)
    setExportOpen(false)
    toast.success('GST Report exported as CSV')
  }

  const exportExcel = () => {
    const rows = filtered.map((o) => {
      const tot = Number(o.total ?? o.totalAmount ?? 0)
      const taxBase = tot / 1.05
      const gst = tot - taxBase
      return {
        OrderID: `#${o.id.slice(-8).toUpperCase()}`,
        Date: new Date(o.createdAt).toLocaleString(),
        Type: o.orderType || 'DineIn',
        TaxableValue: Number(taxBase.toFixed(2)),
        CGST: Number((gst / 2).toFixed(2)),
        SGST: Number((gst / 2).toFixed(2)),
        TotalAmount: Number(tot.toFixed(2)),
        PaymentMethod: o.payment?.method || o.paymentMethod || 'Cash',
        Status: o.status || 'Completed',
      }
    })
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Sales_GST')
    XLSX.writeFile(wb, `onomex-gst-report-${new Date().toISOString().split('T')[0]}.xlsx`)
    setExportOpen(false)
    toast.success('GST Report exported to Excel')
  }

  const exportPdf = () => {
    const doc = new jsPDF()
    doc.setFontSize(16)
    doc.text('Onomex POS — Sales & GST Compliance Report', 14, 18)
    doc.setFontSize(10)
    doc.text(
      `Generated: ${new Date().toLocaleString()} | Orders: ${filtered.length} | Gross: Rs. ${totalSales.toFixed(2)}`,
      14,
      26
    )

    autoTable(doc, {
      startY: 32,
      head: [['Order #', 'Date', 'Type', 'Taxable', 'GST (5%)', 'Total', 'Method']],
      body: filtered.slice(0, 100).map((o) => {
        const tot = Number(o.total ?? o.totalAmount ?? 0)
        const taxBase = tot / 1.05
        const gst = tot - taxBase
        return [
          `#${o.id.slice(-8).toUpperCase()}`,
          new Date(o.createdAt).toLocaleDateString(),
          o.orderType || 'DineIn',
          taxBase.toFixed(2),
          gst.toFixed(2),
          tot.toFixed(2),
          o.payment?.method || o.paymentMethod || 'Cash',
        ]
      }),
    })
    doc.save(`onomex-gst-report-${new Date().toISOString().split('T')[0]}.pdf`)
    setExportOpen(false)
    toast.success('GST PDF exported')
  }

  const exportGstr1Json = () => {
    const payload = {
      generatedAt: new Date().toISOString(),
      outletId: user?.outletId || 'default',
      summary: {
        totalOrders: filtered.length,
        totalSales: Number(totalSales.toFixed(2)),
        taxableValue: Number(taxableValue.toFixed(2)),
        cgst: Number(cgst.toFixed(2)),
        sgst: Number(cgst.toFixed(2)),
      },
      b2cs: [
        {
          rate: 5,
          txval: Number(taxableValue.toFixed(2)),
          camt: Number(cgst.toFixed(2)),
          samt: Number(cgst.toFixed(2)),
        },
      ],
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `gstr1-summary-${new Date().toISOString().split('T')[0]}.json`
    a.click()
    URL.revokeObjectURL(url)
    setExportOpen(false)
    toast.success('GSTR-1 JSON exported')
  }

  return (
    <div>
      {/* Top 4 KPI Cards */}
      <div className="g4 kd" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="sh">
            <span className="ti" style={{ '--c': '#5a9a14' } as CSSProperties}>
              <PosIcon name="cash" size={20} />
            </span>
            <span>Total Sales</span>
          </div>
          <div className="sv">₹{Math.round(totalSales).toLocaleString('en-IN')}</div>
          <div className="sd">
            <span>Gross bill value</span>
          </div>
        </div>

        <div className="card">
          <div className="sh">
            <span className="ti" style={{ '--c': '#2f8fd0' } as CSSProperties}>
              <PosIcon name="receipt" size={20} />
            </span>
            <span>Taxable Value</span>
          </div>
          <div className="sv">₹{Math.round(taxableValue).toLocaleString('en-IN')}</div>
          <div className="sd">
            <span>Net ex-tax revenue</span>
          </div>
        </div>

        <div className="card">
          <div className="sh">
            <span className="ti" style={{ '--c': '#f06a1d' } as CSSProperties}>
              <PosIcon name="pie" size={20} />
            </span>
            <span>GST Liability (5%)</span>
          </div>
          <div className="sv">₹{Math.round(totalGst).toLocaleString('en-IN')}</div>
          <div className="sd">
            <span>
              CGST ₹{Math.round(cgst)} + SGST ₹{Math.round(cgst)}
            </span>
          </div>
        </div>

        <div className="card">
          <div className="sh">
            <span className="ti" style={{ '--c': '#7c4dff' } as CSSProperties}>
              <PosIcon name="reports" size={20} />
            </span>
            <span>Billable Orders</span>
          </div>
          <div className="sv">{filtered.length}</div>
          <div className="sd">
            <span className="up">GST compliant</span>
          </div>
        </div>
      </div>

      {/* Recent Orders / Live Export Table */}
      <div className="card">
        <div className="bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h3>Recent Orders</h3>
            <span className="pl">● Live Preview</span>
          </div>

          <div className="tr">
            <div className="srch">
              <PosIcon name="search" size={16} />
              <input
                type="text"
                placeholder="Filter by ID, method, status..."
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
                <span>Export Sales &amp; Tax - GST ⌄</span>
              </button>
              {exportOpen && (
                <div className="dm">
                  <button type="button" onClick={exportCsv}>
                    CSV Report (.csv)
                  </button>
                  <button type="button" onClick={exportExcel}>
                    Excel Sheet (.xlsx)
                  </button>
                  <button type="button" onClick={exportPdf}>
                    PDF Tax Statement (.pdf)
                  </button>
                  <button type="button" onClick={exportGstr1Json}>
                    GSTR-1 Filing (.json)
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="scr">
          <table>
            <thead>
              <tr>
                <th>Order #</th>
                <th>Date</th>
                <th>Type</th>
                <th>Taxable (₹)</th>
                <th>GST 5% (₹)</th>
                <th>Total (₹)</th>
                <th>Method</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8}>
                    <div className="empty">Loading sales report data...</div>
                  </td>
                </tr>
              ) : paged.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <div className="empty">No matching transactions.</div>
                  </td>
                </tr>
              ) : (
                paged.map((o) => {
                  const tot = Number(o.total ?? o.totalAmount ?? 0)
                  const taxBase = tot / 1.05
                  const gst = tot - taxBase
                  const method = o.payment?.method || o.paymentMethod || 'Cash'
                  return (
                    <tr key={o.id}>
                      <td className="c1" data-l="Order">
                        <b>#{o.id.slice(-8).toUpperCase()}</b>
                      </td>
                      <td data-l="Date" style={{ color: 'var(--mu)' }}>
                        {new Date(o.createdAt).toLocaleString()}
                      </td>
                      <td data-l="Type">{o.orderType || 'DineIn'}</td>
                      <td data-l="Taxable">₹{taxBase.toFixed(2)}</td>
                      <td data-l="GST">₹{gst.toFixed(2)}</td>
                      <td data-l="Total">
                        <b>₹{tot.toFixed(2)}</b>
                      </td>
                      <td data-l="Method">{method}</td>
                      <td data-l="Status">
                        <span className="pl">{o.status || 'Completed'}</span>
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
            Page {page} of {totalPages}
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
  )
}
