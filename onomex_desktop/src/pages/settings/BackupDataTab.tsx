import { useState, type CSSProperties } from 'react'
import { apiClient } from '../../api/apiClient'
import { useAuth } from '../../contexts/AuthContext'
import toast from 'react-hot-toast'
import * as XLSX from 'xlsx'
import { jsPDF } from 'jspdf'
import 'jspdf-autotable'
import { PosIcon } from '../../components/PosIcons'

export default function BackupDataTab() {
  const { user } = useAuth()
  const restaurantId = user?.restaurantId ?? ''
  const [exporting, setExporting] = useState(false)

  const exportData = async (type: 'staff' | 'outlets', format: 'excel' | 'pdf') => {
    try {
      setExporting(true)
      toast.loading(`Exporting ${type}...`, { id: 'export' })

      const endpoint = type === 'staff' ? '/users' : `/settings/restaurant/${restaurantId}/outlets`
      const res = await apiClient.get(endpoint)
      const data = res.data

      if (!data || data.length === 0) {
        toast.error(`No ${type} records available to export`, { id: 'export' })
        return
      }

      if (format === 'excel') {
        const ws = XLSX.utils.json_to_sheet(data)
        const wb = XLSX.utils.book_new()
        XLSX.utils.book_append_sheet(wb, ws, type)
        XLSX.writeFile(wb, `${type}-export.xlsx`)
      } else {
        const doc = new jsPDF()
        doc.text(`${type.toUpperCase()} Export`, 14, 15)
        const headers = Object.keys(data[0] || {}).filter((k) => typeof data[0][k] !== 'object')
        const rows = data.map((item: any) => headers.map((h) => String(item[h] || '')))
        // @ts-ignore
        doc.autoTable({
          head: [headers],
          body: rows,
          startY: 20,
        })
        doc.save(`${type}-export.pdf`)
      }
      toast.success('Export downloaded', { id: 'export' })
    } catch {
      toast.error('Could not export data', { id: 'export' })
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="fl">
      <div className="sg first">
        <h3>Backup &amp; Data Export</h3>
        <small>Download offline copies of your staff roster and outlet locations</small>
      </div>

      <div className="cards" style={{ marginTop: 14 }}>
        <div className="card">
          <div className="sh" style={{ marginBottom: 10 }}>
            <span className="ti" style={{ '--c': '#5a9a14' } as CSSProperties}>
              <PosIcon name="users" size={20} />
            </span>
            <div>
              <b>Staff &amp; Roles</b>
              <div style={{ fontSize: 12, color: 'var(--mu)', fontWeight: 400 }}>
                Employee directory and role assignments
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button
              type="button"
              onClick={() => exportData('staff', 'excel')}
              disabled={exporting}
              className="btn o"
              style={{ flex: 1 }}
            >
              Export Excel
            </button>
            <button
              type="button"
              onClick={() => exportData('staff', 'pdf')}
              disabled={exporting}
              className="btn o"
              style={{ flex: 1 }}
            >
              Export PDF
            </button>
          </div>
        </div>

        <div className="card">
          <div className="sh" style={{ marginBottom: 10 }}>
            <span className="ti" style={{ '--c': '#2f8fd0' } as CSSProperties}>
              <PosIcon name="store" size={20} />
            </span>
            <div>
              <b>Outlets &amp; Branches</b>
              <div style={{ fontSize: 12, color: 'var(--mu)', fontWeight: 400 }}>
                Branch names, phones, and addresses
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button
              type="button"
              onClick={() => exportData('outlets', 'excel')}
              disabled={exporting}
              className="btn o"
              style={{ flex: 1 }}
            >
              Export Excel
            </button>
            <button
              type="button"
              onClick={() => exportData('outlets', 'pdf')}
              disabled={exporting}
              className="btn o"
              style={{ flex: 1 }}
            >
              Export PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
