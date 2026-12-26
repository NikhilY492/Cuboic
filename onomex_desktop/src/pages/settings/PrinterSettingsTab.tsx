import { useState, useEffect, useCallback } from 'react'
import { apiClient } from '../../api/apiClient'
import { useAuth } from '../../contexts/AuthContext'
import toast from 'react-hot-toast'
import { PosIcon } from '../../components/PosIcons'
import { printTestReceipt } from '../../utils/printReceipt'
import { printKOT, type Order } from '../../utils/printKOT'
import { detectOrderFromBarcode } from '../../utils/orderDetector'
import { playScanBeep } from '../../utils/scanFeedback'

export default function PrinterSettingsTab() {
  const { user } = useAuth()
  const restaurantId = user?.restaurantId ?? ''

  // Local Desktop Printers state
  const [localPrinters, setLocalPrinters] = useState<{ name: string; isDefault: boolean }[]>([])
  const [selectedReceiptPrinter, setSelectedReceiptPrinter] = useState<string>('')
  const [selectedKotPrinter, setSelectedKotPrinter] = useState<string>('')
  const [autoPrintEnabled, setAutoPrintEnabled] = useState<boolean>(true)
  const [autoPrintMode, setAutoPrintMode] = useState<string>('receipt') // 'receipt' | 'kot' | 'both'
  const [paperWidth, setPaperWidth] = useState<'80mm' | '58mm'>('80mm')
  const [testingReceipt, setTestingReceipt] = useState(false)
  const [testingKot, setTestingKot] = useState(false)
  const [printBarcode, setPrintBarcode] = useState<boolean>(true)
  const [barcodeFormat, setBarcodeFormat] = useState<'short' | 'full'>('short')
  const [scannerTestInput, setScannerTestInput] = useState<string>('')
  const [lastScannedResult, setLastScannedResult] = useState<{
    code: string
    time: string
    found: boolean
    orderId?: string
    total?: number
    table?: string
  } | null>(null)

  // Network / LAN Printers state
  const [networkPrinters, setNetworkPrinters] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingPrinter, setEditingPrinter] = useState<any | null>(null)

  const [formData, setFormData] = useState({
    name: '',
    type: 'KITCHEN',
    connectionType: 'LAN',
    ipAddress: '',
    port: 9100,
    isEnabled: true
  })

  // Load local desktop printers via Electron
  const loadLocalPrinters = useCallback(async () => {
    if (window.ipcRenderer) {
      try {
        const printersList = await window.ipcRenderer.invoke('print:get-printers')
        setLocalPrinters(printersList)

        // Read saved preferences
        const savedReceipt = localStorage.getItem('onomex_receipt_printer')
        const savedKot = localStorage.getItem('onomex_kot_printer')
        const savedAuto = localStorage.getItem('onomex_auto_print_enabled')
        const savedMode = localStorage.getItem('onomex_auto_print_mode')
        const savedWidth = localStorage.getItem('onomex_paper_width') as '80mm' | '58mm'
        const savedBarcode = localStorage.getItem('onomex_print_barcode')
        const savedBarcodeFormat = localStorage.getItem('onomex_barcode_format')

        if (savedAuto !== null) setAutoPrintEnabled(savedAuto === 'true')
        if (savedMode) setAutoPrintMode(savedMode)
        if (savedWidth) setPaperWidth(savedWidth)
        if (savedBarcode !== null) setPrintBarcode(savedBarcode !== 'false')
        if (savedBarcodeFormat) setBarcodeFormat(savedBarcodeFormat as 'short' | 'full')

        // Find detected POS / Thermal printer
        const posPrinter = printersList.find((p: any) => /pos|kpc|caysn|thermal|receipt/i.test(p.name))
        const defaultPrinter = printersList.find((p: any) => p.isDefault)

        // Set Receipt printer
        if (savedReceipt && printersList.some((p: any) => p.name === savedReceipt)) {
          setSelectedReceiptPrinter(savedReceipt)
        } else if (posPrinter) {
          setSelectedReceiptPrinter(posPrinter.name)
          localStorage.setItem('onomex_receipt_printer', posPrinter.name)
        } else if (defaultPrinter) {
          setSelectedReceiptPrinter(defaultPrinter.name)
        } else if (printersList.length > 0) {
          setSelectedReceiptPrinter(printersList[0].name)
        }

        // Set KOT printer
        if (savedKot && printersList.some((p: any) => p.name === savedKot)) {
          setSelectedKotPrinter(savedKot)
        } else if (posPrinter) {
          setSelectedKotPrinter(posPrinter.name)
          localStorage.setItem('onomex_kot_printer', posPrinter.name)
        } else if (defaultPrinter) {
          setSelectedKotPrinter(defaultPrinter.name)
        } else if (printersList.length > 0) {
          setSelectedKotPrinter(printersList[0].name)
        }
      } catch (err) {
        console.error('Failed to load local printers:', err)
      }
    }
  }, [])

  // Load backend LAN printers
  const loadNetworkPrinters = useCallback(async () => {
    if (!restaurantId) return
    try {
      setLoading(true)
      const res = await apiClient.get('/printers', { params: { restaurantId } })
      setNetworkPrinters(res.data)
    } catch {
      toast.error('Failed to load network printers')
    } finally {
      setLoading(false)
    }
  }, [restaurantId])

  useEffect(() => {
    loadLocalPrinters()
    loadNetworkPrinters()
  }, [loadLocalPrinters, loadNetworkPrinters])

  // Save Local Desktop Preferences
  const handleReceiptPrinterChange = (name: string) => {
    setSelectedReceiptPrinter(name)
    localStorage.setItem('onomex_receipt_printer', name)
    toast.success(`Receipt printer set to ${name}`)
  }

  const handleKotPrinterChange = (name: string) => {
    setSelectedKotPrinter(name)
    localStorage.setItem('onomex_kot_printer', name)
    toast.success(`KOT printer set to ${name}`)
  }

  const handleAutoPrintToggle = (enabled: boolean) => {
    setAutoPrintEnabled(enabled)
    localStorage.setItem('onomex_auto_print_enabled', enabled ? 'true' : 'false')
    localStorage.setItem('onomex_auto_print_kot', enabled ? 'true' : 'false')
    toast.success(enabled ? 'Auto-print on new order enabled' : 'Auto-print disabled')
  }

  const handleModeChange = (mode: string) => {
    setAutoPrintMode(mode)
    localStorage.setItem('onomex_auto_print_mode', mode)
    toast.success(`Auto-print set to: ${mode === 'both' ? 'Receipt + KOT' : mode.toUpperCase()}`)
  }

  const handleWidthChange = (width: '80mm' | '58mm') => {
    setPaperWidth(width)
    localStorage.setItem('onomex_paper_width', width)
    toast.success(`Paper width set to ${width}`)
  }

  const handleBarcodeToggle = (enabled: boolean) => {
    setPrintBarcode(enabled)
    localStorage.setItem('onomex_print_barcode', enabled ? 'true' : 'false')
    toast.success(enabled ? 'Barcode enabled on receipts & KOT' : 'Barcode printing disabled')
  }

  const handleBarcodeFormatChange = (fmt: 'short' | 'full') => {
    setBarcodeFormat(fmt)
    localStorage.setItem('onomex_barcode_format', fmt)
    toast.success(`Barcode format set to ${fmt === 'short' ? 'Compact 8-char Code' : 'Full CUID'}`)
  }

  const handleTestScan = async (code: string) => {
    const clean = code.trim().replace(/^#/, '')
    if (!clean) return
    try {
      const res = await detectOrderFromBarcode(clean, [], restaurantId)
      if (res.found && res.order) {
        playScanBeep(true)
        setLastScannedResult({
          code: clean,
          time: new Date().toLocaleTimeString(),
          found: true,
          orderId: res.order.id,
          total: res.order.total,
          table: res.order.table?.table_number ? `Table ${res.order.table.table_number}` : res.order.orderType
        })
        toast.success(`🎯 Scanner verified! Order #${res.order.id.slice(-8).toUpperCase()} detected!`)
      } else {
        playScanBeep(false)
        setLastScannedResult({
          code: clean,
          time: new Date().toLocaleTimeString(),
          found: false
        })
        toast.error(`Scanner read "${clean}", but no matching order was found in system.`)
      }
    } catch {
      playScanBeep(false)
      setLastScannedResult({
        code: clean,
        time: new Date().toLocaleTimeString(),
        found: false
      })
    }
    setScannerTestInput('')
  }

  // Local Test Prints
  const handleTestLocalReceipt = async () => {
    if (!selectedReceiptPrinter) {
      toast.error('Please select a receipt printer first.')
      return
    }
    try {
      setTestingReceipt(true)
      toast.loading('Sending test receipt to printer...', { id: 'test-local-receipt' })
      await printTestReceipt(selectedReceiptPrinter, paperWidth, printBarcode)
      toast.success('Test receipt with Barcode printed successfully!', { id: 'test-local-receipt' })
    } catch (e: any) {
      toast.error(e.message || 'Failed to print test receipt', { id: 'test-local-receipt' })
    } finally {
      setTestingReceipt(false)
    }
  }

  const handleTestLocalKot = async () => {
    if (!selectedKotPrinter) {
      toast.error('Please select a KOT printer first.')
      return
    }
    try {
      setTestingKot(true)
      toast.loading('Sending test KOT to printer...', { id: 'test-local-kot' })
      const sampleOrder: Order = {
        id: 'kot' + Math.floor(100000 + Math.random() * 900000),
        orderType: 'DineIn',
        table: { id: 't1', table_number: '1' },
        items: [
          { name: 'Special Chicken Biryani', quantity: 2, unitPrice: 280 },
          { name: 'Butter Naan', quantity: 4, unitPrice: 45 }
        ],
        subtotal: 740,
        tax: 0,
        total: 740,
        status: 'Preparing',
        notes: 'Less spicy',
        createdAt: new Date().toISOString()
      }
      await printKOT(sampleOrder, selectedKotPrinter, { paperWidth, includeBarcode: printBarcode, barcodeFormat })
      toast.success('Test KOT with Barcode printed successfully!', { id: 'test-local-kot' })
    } catch (e: any) {
      toast.error(e.message || 'Failed to print test KOT', { id: 'test-local-kot' })
    } finally {
      setTestingKot(false)
    }
  }

  // Network printer modal handlers
  const handleSaveNetwork = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const payload = { ...formData, restaurantId, port: Number(formData.port) }
      if (editingPrinter) {
        await apiClient.patch(`/printers/${editingPrinter.id}`, payload)
        toast.success('Network printer updated')
      } else {
        await apiClient.post('/printers', payload)
        toast.success('Network printer added')
      }
      setShowModal(false)
      loadNetworkPrinters()
    } catch {
      toast.error('Failed to save network printer')
    }
  }

  const handleDeleteNetwork = async (id: string) => {
    if (!confirm('Are you sure you want to delete this network printer?')) return
    try {
      await apiClient.delete(`/printers/${id}`)
      toast.success('Network printer deleted')
      loadNetworkPrinters()
    } catch {
      toast.error('Failed to delete network printer')
    }
  }

  const handleTestNetworkPrint = async (id: string) => {
    try {
      toast.loading('Sending test print over LAN...', { id: 'test-network-print' })
      await apiClient.post(`/printers/${id}/test`)
      toast.success('LAN test print sent!', { id: 'test-network-print' })
    } catch (e: any) {
      toast.error(e.response?.data?.message || 'LAN test print failed', { id: 'test-network-print' })
    }
  }

  const openModal = (printer?: any) => {
    if (printer) {
      setEditingPrinter(printer)
      setFormData({
        name: printer.name,
        type: printer.type,
        connectionType: printer.connectionType,
        ipAddress: printer.ipAddress || '',
        port: printer.port || 9100,
        isEnabled: printer.isEnabled
      })
    } else {
      setEditingPrinter(null)
      setFormData({
        name: '',
        type: 'KITCHEN',
        connectionType: 'LAN',
        ipAddress: '',
        port: 9100,
        isEnabled: true
      })
    }
    setShowModal(true)
  }

  return (
    <div className="fl">
      {/* Section 1: Local Thermal Printer */}
      <div className="sg first" style={{ justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
        <div>
          <h3>Counter Thermal Printers (USB / Local)</h3>
          <small>Direct ESC/POS spooling for customer receipts and kitchen tickets</small>
        </div>
        <button type="button" onClick={loadLocalPrinters} className="btn o">
          Refresh Printers
        </button>
      </div>

      {localPrinters.length === 0 ? (
        <div className="empty" style={{ marginTop: 12 }}>
          No local thermal printers detected — turn on your USB printer and click Refresh Printers.
        </div>
      ) : (
        <div>
          <div className="tgl">
            <div>
              <b>Auto-Print on New Order</b>
              <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
                Automatically print incoming or counter orders without prompting
              </div>
            </div>
            <button
              type="button"
              className={`sw ${autoPrintEnabled ? 'on' : ''}`}
              aria-pressed={autoPrintEnabled}
              onClick={() => handleAutoPrintToggle(!autoPrintEnabled)}
            />
          </div>

          <div className="f2" style={{ marginTop: 12 }}>
            <div>
              <label htmlFor="rcpt-printer">Customer Receipt (Bill) Printer</label>
              <select
                id="rcpt-printer"
                value={selectedReceiptPrinter}
                onChange={(e) => handleReceiptPrinterChange(e.target.value)}
              >
                {localPrinters.map((p) => {
                  const isDetectedPOS = /pos|kpc|caysn|thermal|receipt/i.test(p.name)
                  return (
                    <option key={p.name} value={p.name}>
                      {p.name} {isDetectedPOS ? '★ (POS Thermal)' : ''} {p.isDefault ? '(Default)' : ''}
                    </option>
                  )
                })}
              </select>
              <button
                type="button"
                onClick={handleTestLocalReceipt}
                disabled={testingReceipt || !selectedReceiptPrinter}
                className="btn"
                style={{ marginTop: 10, width: '100%' }}
              >
                {testingReceipt ? 'Printing...' : 'Test Print Receipt'}
              </button>
            </div>

            <div>
              <label htmlFor="kot-printer">Kitchen Ticket (KOT) Printer</label>
              <select
                id="kot-printer"
                value={selectedKotPrinter}
                onChange={(e) => handleKotPrinterChange(e.target.value)}
              >
                {localPrinters.map((p) => {
                  const isDetectedPOS = /pos|kpc|caysn|thermal|receipt/i.test(p.name)
                  return (
                    <option key={p.name} value={p.name}>
                      {p.name} {isDetectedPOS ? '★ (POS Thermal)' : ''} {p.isDefault ? '(Default)' : ''}
                    </option>
                  )
                })}
              </select>
              <button
                type="button"
                onClick={handleTestLocalKot}
                disabled={testingKot || !selectedKotPrinter}
                className="btn o"
                style={{ marginTop: 10, width: '100%' }}
              >
                {testingKot ? 'Printing...' : 'Test Print KOT'}
              </button>
            </div>
          </div>

          <div className="f2">
            <div>
              <label htmlFor="auto-print-mode">Auto-Print Target</label>
              <select
                id="auto-print-mode"
                value={autoPrintMode}
                onChange={(e) => handleModeChange(e.target.value)}
              >
                <option value="receipt">Customer Receipt (Bill)</option>
                <option value="kot">Kitchen Ticket (KOT)</option>
                <option value="both">Both (Receipt + Kitchen Ticket)</option>
              </select>
            </div>

            <div>
              <label htmlFor="paper-width">Thermal Paper Width</label>
              <select
                id="paper-width"
                value={paperWidth}
                onChange={(e) => handleWidthChange(e.target.value as '80mm' | '58mm')}
              >
                <option value="80mm">80mm (Standard POS-80)</option>
                <option value="58mm">58mm (Compact 2-inch)</option>
              </select>
            </div>
          </div>

          <div className="sg">
            <h3>Barcode &amp; Handheld Scanner</h3>
            <small>Print scannable Code-128 order barcodes on receipts &amp; KOTs</small>
          </div>

          <div className="tgl">
            <div>
              <b>Print Barcode on Tickets</b>
              <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
                Scan printed tickets to open orders immediately in Orders
              </div>
            </div>
            <button
              type="button"
              className={`sw ${printBarcode ? 'on' : ''}`}
              aria-pressed={printBarcode}
              onClick={() => handleBarcodeToggle(!printBarcode)}
            />
          </div>

          {printBarcode && (
            <div className="f2">
              <div>
                <label htmlFor="bc-fmt">Barcode Format</label>
                <select
                  id="bc-fmt"
                  value={barcodeFormat}
                  onChange={(e) => handleBarcodeFormatChange(e.target.value as 'short' | 'full')}
                >
                  <option value="short">Compact 8-char Code (#ABC12345)</option>
                  <option value="full">Full Database Order ID</option>
                </select>
              </div>
              <div>
                <label>Audio Confirmation</label>
                <button
                  type="button"
                  onClick={() => playScanBeep(true)}
                  className="btn o"
                  style={{ width: '100%' }}
                >
                  Test Scan Beep
                </button>
              </div>
            </div>
          )}

          <div className="card" style={{ marginTop: 16 }}>
            <div className="bar" style={{ marginBottom: 10 }}>
              <b>Test Connected Barcode Scanner</b>
              <small style={{ color: 'var(--mu)' }}>Scan a receipt or type a code</small>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                placeholder="Pull scanner trigger or type order code (e.g. #ABC12345)..."
                value={scannerTestInput}
                onChange={(e) => setScannerTestInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && scannerTestInput.trim()) {
                    e.preventDefault()
                    handleTestScan(scannerTestInput)
                  }
                }}
              />
              <button
                type="button"
                onClick={() => handleTestScan(scannerTestInput)}
                disabled={!scannerTestInput.trim()}
                className="btn"
                style={{ flex: 'none' }}
              >
                Test Code
              </button>
            </div>
            {lastScannedResult && (
              <div
                className="tnote"
                style={{
                  marginTop: 12,
                  background: lastScannedResult.found ? 'var(--okb)' : 'var(--wnb)',
                  color: lastScannedResult.found ? 'var(--pr)' : 'var(--or)',
                }}
              >
                Scanned <b>#{lastScannedResult.code}</b> at {lastScannedResult.time} —{' '}
                {lastScannedResult.found
                  ? `Matched (${lastScannedResult.table} · ₹${lastScannedResult.total ?? 0})`
                  : 'No matching order found'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Section 2: Network / LAN Printers */}
      <div className="sg" style={{ justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
        <div>
          <h3>Network (LAN / Ethernet) Printers</h3>
          <small>Printers connected via router IP address on Port 9100</small>
        </div>
        <button type="button" onClick={() => openModal()} className="btn">
          + Add LAN Printer
        </button>
      </div>

      {loading ? (
        <div className="empty" style={{ marginTop: 12 }}>
          Loading network printers...
        </div>
      ) : networkPrinters.length === 0 ? (
        <div className="empty" style={{ marginTop: 12 }}>
          No LAN printers configured yet — click + Add LAN Printer to add a kitchen or bar IP printer.
        </div>
      ) : (
        <div className="cards" style={{ marginTop: 14 }}>
          {networkPrinters.map((p) => (
            <div key={p.id} className="card">
              <div className="bar" style={{ marginBottom: 10 }}>
                <div>
                  <b>{p.name}</b>
                  <div style={{ fontSize: 12, color: 'var(--mu)' }}>
                    {p.type} · {p.connectionType}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <span className={p.isEnabled ? 'pl' : 'pl r'}>
                    {p.isEnabled ? 'Enabled' : 'Off'}
                  </span>
                  <button type="button" onClick={() => openModal(p)} className="ib2" title="Edit">
                    <PosIcon name="pencil" size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteNetwork(p.id)}
                    className="ib2"
                    style={{ color: 'var(--rd)' }}
                    title="Delete"
                  >
                    <PosIcon name="trash" size={14} />
                  </button>
                </div>
              </div>

              {p.connectionType === 'LAN' && (
                <div className="cp" style={{ marginBottom: 12 }}>
                  <span>Endpoint</span>
                  <b>
                    {p.ipAddress}:{p.port}
                  </b>
                </div>
              )}

              <button
                type="button"
                onClick={() => handleTestNetworkPrint(p.id)}
                disabled={!p.isEnabled}
                className="btn o"
                style={{ width: '100%' }}
              >
                Test Print Over LAN
              </button>
            </div>
          ))}
        </div>
      )}

      {/* LAN Printer Modal */}
      {showModal && (
        <div className="mb2" onClick={() => setShowModal(false)}>
          <div className="md" onClick={(e) => e.stopPropagation()}>
            <div className="mh">
              <h3 style={{ margin: 0 }}>
                {editingPrinter ? 'Edit Network Printer' : 'Add Network Printer'}
              </h3>
              <button type="button" className="mx" onClick={() => setShowModal(false)}>
                ×
              </button>
            </div>
            <form onSubmit={handleSaveNetwork}>
              <div className="mbd fl">
                <label style={{ marginTop: 0 }}>Printer Name</label>
                <input
                  required
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="e.g. Kitchen Printer 1"
                />

                <div className="f2">
                  <div>
                    <label>Type</label>
                    <select
                      value={formData.type}
                      onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                    >
                      <option value="KITCHEN">Kitchen</option>
                      <option value="BILL">Bill / Receipt</option>
                      <option value="BAR">Bar</option>
                    </select>
                  </div>
                  <div>
                    <label>Connection</label>
                    <select
                      value={formData.connectionType}
                      onChange={(e) => setFormData({ ...formData, connectionType: e.target.value })}
                    >
                      <option value="LAN">LAN (TCP/IP)</option>
                      <option value="USB">USB (Local)</option>
                    </select>
                  </div>
                </div>

                {formData.connectionType === 'LAN' && (
                  <div className="f2">
                    <div>
                      <label>IP Address</label>
                      <input
                        required
                        type="text"
                        value={formData.ipAddress}
                        onChange={(e) => setFormData({ ...formData, ipAddress: e.target.value })}
                        placeholder="192.168.1.100"
                      />
                    </div>
                    <div>
                      <label>Port</label>
                      <input
                        required
                        type="number"
                        value={formData.port}
                        onChange={(e) => setFormData({ ...formData, port: Number(e.target.value) })}
                        placeholder="9100"
                      />
                    </div>
                  </div>
                )}

                <label className="ck2" htmlFor="isEnabled">
                  <input
                    type="checkbox"
                    id="isEnabled"
                    checked={formData.isEnabled}
                    onChange={(e) => setFormData({ ...formData, isEnabled: e.target.checked })}
                  />
                  <span>Printer is active and enabled</span>
                </label>
              </div>
              <div className="mf">
                <button type="button" className="btn o" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn">
                  Save Printer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
