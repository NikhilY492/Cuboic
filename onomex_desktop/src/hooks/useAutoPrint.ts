import { useEffect, useRef } from 'react'
import { SocketEvents } from '@onomex/shared'
import socket from '../api/socket'
import { apiClient } from '../api/apiClient'
import { useAuth } from '../contexts/AuthContext'
import { printKOT, type Order } from '../utils/printKOT'
import { printReceipt } from '../utils/printReceipt'
import toast from 'react-hot-toast'

type PrintableOrderWithFlags = Order & {
  kotPrinted?: boolean
  receiptPrinted?: boolean
}

export function useAutoPrint() {
  const { user } = useAuth()
  const printedOrdersRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (!user?.restaurantId) return
    const rId = user.restaurantId

    const getTargetPrinter = async (type: 'receipt' | 'kot') => {
      const explicit =
        type === 'receipt'
          ? localStorage.getItem('onomex_receipt_printer')
          : localStorage.getItem('onomex_kot_printer')

      const general =
        localStorage.getItem('onomex_kot_printer') ||
        localStorage.getItem('onomex_receipt_printer')
      const target = explicit || general

      if (window.ipcRenderer) {
        try {
          const printers = await window.ipcRenderer.invoke('print:get-printers')
          if (Array.isArray(printers) && printers.length > 0) {
            if (target && printers.some((p: any) => p.name === target)) {
              return target
            }

            const posPrinter = printers.find((p: any) =>
              /pos|kpc|caysn|thermal|receipt/i.test(p.name)
            )
            if (posPrinter) {
              localStorage.setItem('onomex_receipt_printer', posPrinter.name)
              localStorage.setItem('onomex_kot_printer', posPrinter.name)
              return posPrinter.name
            }

            const defaultPrinter = printers.find((p: any) => p.isDefault)
            if (defaultPrinter) return defaultPrinter.name
            return printers[0].name
          }
        } catch {
          // ignore error
        }
      }
      return target || null
    }

    // KOT prints when order enters Preparing (gated by kotPrinted idempotency)
    const handlePrintKOTEvent = async (order: PrintableOrderWithFlags) => {
      const isAutoPrintEnabled = localStorage.getItem('onomex_auto_print_enabled') !== 'false'
      if (!isAutoPrintEnabled || order.kotPrinted) return

      const dedupeKey = `kot:${order.id}`
      if (printedOrdersRef.current.has(dedupeKey)) return
      printedOrdersRef.current.add(dedupeKey)

      try {
        const printerName = await getTargetPrinter('kot')
        if (printerName) {
          const paperWidth = (localStorage.getItem('onomex_paper_width') || '80mm') as '80mm' | '58mm'
          await printKOT(order, printerName, { paperWidth, includeBarcode: true })
          await apiClient.patch(`/printers/order/${order.id}/mark-printed`, { printType: 'KOT' }).catch(() => {})
          toast.success(`KOT printed for Order #${order.id.slice(-8).toUpperCase()}`)
        }
      } catch (err: any) {
        printedOrdersRef.current.delete(dedupeKey)
        console.error('KOT Print failed:', err)
        toast.error(`KOT print failed: ${err.message}`)
      }
    }

    // Receipt prints ONLY on payment settlement (ADR 0002, gated by receiptPrinted idempotency)
    const handlePrintReceiptEvent = async (order: PrintableOrderWithFlags) => {
      const isAutoPrintEnabled = localStorage.getItem('onomex_auto_print_enabled') !== 'false'
      if (!isAutoPrintEnabled || order.receiptPrinted) return

      const dedupeKey = `receipt:${order.id}`
      if (printedOrdersRef.current.has(dedupeKey)) return
      printedOrdersRef.current.add(dedupeKey)

      try {
        const printerName = await getTargetPrinter('receipt')
        if (printerName) {
          const paperWidth = (localStorage.getItem('onomex_paper_width') || '80mm') as '80mm' | '58mm'
          await printReceipt(order, printerName, { paperWidth, includeBarcode: true })
          await apiClient.patch(`/printers/order/${order.id}/mark-printed`, { printType: 'RECEIPT' }).catch(() => {})
          toast.success(`Receipt printed for Order #${order.id.slice(-8).toUpperCase()}`)
        }
      } catch (err: any) {
        printedOrdersRef.current.delete(dedupeKey)
        console.error('Receipt Print failed:', err)
        toast.error(`Receipt print failed: ${err.message}`)
      }
    }

    const kotEvent = `${SocketEvents.OrderPrintKot}:${rId}`
    const receiptEvent = `${SocketEvents.OrderPrintReceipt}:${rId}`
    socket.on(kotEvent, handlePrintKOTEvent)
    socket.on(receiptEvent, handlePrintReceiptEvent)

    return () => {
      socket.off(kotEvent, handlePrintKOTEvent)
      socket.off(receiptEvent, handlePrintReceiptEvent)
    }
  }, [user?.restaurantId])
}
