import { useEffect, useRef, useCallback } from 'react'

export interface UseBarcodeScannerOptions {
  /**
   * Callback fired when a barcode is scanned.
   */
  onScan: (barcode: string) => void
  /**
   * Whether barcode scanning is enabled. Defaults to true.
   */
  enabled?: boolean
  /**
   * Maximum interval in milliseconds between keystrokes to be considered barcode scanner input.
   * Default: 70ms (human typing is typically > 100ms per char).
   */
  maxIntervalMs?: number
  /**
   * Minimum length for a scanned barcode. Default: 4.
   */
  minLength?: number
  /**
   * If true, also intercepts `Enter` inside input elements when the content looks like a barcode/order code.
   * Default: true.
   */
  allowInInputs?: boolean
}

export function useBarcodeScanner({
  onScan,
  enabled = true,
  maxIntervalMs = 70,
  minLength = 4,
  allowInInputs = true
}: UseBarcodeScannerOptions) {
  const bufferRef = useRef<string>('')
  const lastKeyTimeRef = useRef<number>(0)
  const isScannerStreamRef = useRef<boolean>(false)

  const handleScanComplete = useCallback((code: string) => {
    const trimmed = code.trim()
    if (trimmed.length >= minLength) {
      onScan(trimmed)
    }
    bufferRef.current = ''
    isScannerStreamRef.current = false
  }, [minLength, onScan])

  useEffect(() => {
    if (!enabled) return

    const handleKeyDown = (e: KeyboardEvent) => {
      const now = Date.now()
      const diff = now - lastKeyTimeRef.current
      lastKeyTimeRef.current = now

      const isInput =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement

      // 1. Check for Terminator key (Enter)
      if (e.key === 'Enter') {
        // If keystrokes arrived at scanner speed or buffer has length >= minLength
        if (bufferRef.current.length >= minLength) {
          e.preventDefault()
          e.stopPropagation()
          handleScanComplete(bufferRef.current)
          return
        }

        // If inside an input element and user hit Enter with a barcode-like string (e.g. #ABC12345 or cuid)
        if (isInput && allowInInputs) {
          const inputVal = (e.target as HTMLInputElement).value?.trim() || ''
          if (inputVal.length >= minLength && /^[#]?[a-zA-Z0-9_-]{4,}$/.test(inputVal)) {
            e.preventDefault()
            e.stopPropagation()
            handleScanComplete(inputVal)
            return
          }
        }

        bufferRef.current = ''
        isScannerStreamRef.current = false
        return
      }

      // Ignore non-printable keys (like Shift, Alt, Control, Tab, etc.)
      if (e.key.length > 1) {
        return
      }

      // If delay between keys was too long, reset buffer unless starting a new scan
      if (diff > maxIntervalMs) {
        bufferRef.current = ''
        isScannerStreamRef.current = false
      } else if (bufferRef.current.length > 0) {
        // Detected rapid consecutive keystrokes characteristic of hardware barcode scanner
        isScannerStreamRef.current = true
      }

      // Append character to buffer
      bufferRef.current += e.key

      // If typing inside an input and it is definitely a fast scanner stream, we can prevent default
      // to avoid polluting the focused input with trailing characters
      if (isInput && isScannerStreamRef.current && bufferRef.current.length > 3) {
        // Allow scanner to finish
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [enabled, maxIntervalMs, minLength, allowInInputs, handleScanComplete])

  return {
    triggerScan: handleScanComplete
  }
}
