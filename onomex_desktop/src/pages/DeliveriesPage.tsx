import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import {
  DeliveryStatus,
  OrderStatus,
  RobotMode,
  RobotStatus,
  SocketEvents,
  type RobotCabinet,
} from '@onomex/shared'
import { apiClient } from '../api/apiClient'
import socket from '../api/socket'
import { useAuth } from '../contexts/AuthContext'
import { PosIcon } from '../components/PosIcons'

interface RobotRow {
  id: string
  name: string
  status: string
  mode: string
  isOnline: boolean
  battery: number
  speed?: number
  currentDeliveryId?: string | null
  cabinets: RobotCabinet[]
}

interface ReadyOrderRow {
  id: string
  tableId: string
  table?: { id: string; table_number: string } | null
  total: number
  status: string
}

interface DeliveryStopRow {
  orderId: string
  tableId: string
  cabinets: string[]
  sequence: number
  status: string
}

interface DeliveryRow {
  id: string
  robotId: string
  status: string
  stops: DeliveryStopRow[]
  createdAt: string
}

export default function DeliveriesPage() {
  const { user } = useAuth()
  const [robots, setRobots] = useState<RobotRow[]>([])
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([])
  const [readyOrders, setReadyOrders] = useState<ReadyOrderRow[]>([])
  const [loading, setLoading] = useState(true)

  const [selectedRobotId, setSelectedRobotId] = useState('')
  const [selectedOrderId, setSelectedOrderId] = useState('')
  const [selectedCabinets, setSelectedCabinets] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)

  const loadData = useCallback(async () => {
    if (!user?.restaurantId) return
    setLoading(true)
    try {
      const params = {
        restaurantId: user.restaurantId,
        ...(user.outletId ? { outletId: user.outletId } : {}),
      }
      const [robRes, delRes, ordRes] = await Promise.allSettled([
        apiClient.get('/robots', { params }),
        apiClient.get('/deliveries', { params }),
        apiClient.get('/orders', { params: { ...params, status: OrderStatus.Ready } }),
      ])
      if (robRes.status === 'fulfilled') setRobots(robRes.value.data || [])
      if (delRes.status === 'fulfilled') setDeliveries(delRes.value.data || [])
      if (ordRes.status === 'fulfilled') setReadyOrders(ordRes.value.data || [])
    } catch {
      toast.error('Failed to load robot dispatches')
    } finally {
      setLoading(false)
    }
  }, [user?.restaurantId, user?.outletId])

  useEffect(() => {
    loadData()
  }, [loadData])

  useEffect(() => {
    const rId = user?.restaurantId
    if (!rId) return
    const events = [
      `${SocketEvents.DeliveryStarted}:${rId}`,
      `${SocketEvents.DeliveryUpdated}:${rId}`,
      `${SocketEvents.DeliveryCancelled}:${rId}`,
      `${SocketEvents.OrderUpdated}:${rId}`,
    ]
    const handleRobotUpdated = (updated: Partial<RobotRow> & { id: string }) => {
      if (!updated?.id) return
      setRobots((prev) =>
        prev.some((r) => r.id === updated.id)
          ? prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r))
          : [...prev, updated as RobotRow]
      )
    }
    const robotEvt = `${SocketEvents.RobotUpdated}:${rId}`
    events.forEach((evt) => socket.on(evt, loadData))
    socket.on(robotEvt, handleRobotUpdated)
    return () => {
      events.forEach((evt) => socket.off(evt, loadData))
      socket.off(robotEvt, handleRobotUpdated)
    }
  }, [user?.restaurantId, loadData])

  const selectedRobot = robots.find((r) => r.id === selectedRobotId)

  const toggleCabinet = (cabId: string) => {
    setSelectedCabinets((prev) =>
      prev.includes(cabId) ? prev.filter((c) => c !== cabId) : [...prev, cabId]
    )
  }

  const handleDispatch = async () => {
    const order = readyOrders.find((o) => o.id === selectedOrderId)
    if (!selectedRobot || !order || selectedCabinets.length === 0) {
      toast.error('Select an online idle robot, a Ready order, and at least one cabinet')
      return
    }
    setSubmitting(true)
    try {
      await apiClient.post('/deliveries', {
        restaurantId: user?.restaurantId,
        outletId: user?.outletId || undefined,
        robotId: selectedRobot.id,
        stops: [
          {
            orderId: order.id,
            tableId: order.tableId,
            cabinets: selectedCabinets,
            sequence: 1,
          },
        ],
      })
      toast.success(`Dispatched ${selectedRobot.name}`)
      setSelectedRobotId('')
      setSelectedOrderId('')
      setSelectedCabinets([])
      loadData()
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Dispatch failed')
    } finally {
      setSubmitting(false)
    }
  }

  const handleConfirmStop = async (deliveryId: string, idx: number) => {
    try {
      await apiClient.patch(`/deliveries/${deliveryId}/stops/${idx}/confirm`)
      toast.success('Stop confirmed delivered')
      loadData()
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to confirm stop')
    }
  }

  const handleCancelDispatch = async (deliveryId: string) => {
    try {
      await apiClient.patch(`/deliveries/${deliveryId}/cancel`, { reason: 'OPERATOR_ABORT' })
      toast.success('Dispatch cancelled; cabinets freed and orders returned to Ready')
      loadData()
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to cancel dispatch')
    }
  }

  const handleCompleteReturn = async (robotId: string) => {
    try {
      await apiClient.patch(`/robots/${robotId}/complete-return`)
      toast.success('Robot marked Idle at dock')
      loadData()
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to mark robot Idle')
    }
  }

  const eligibleRobots = robots.filter(
    (r) => r.isOnline && r.mode === RobotMode.Automatic && r.status === RobotStatus.Idle
  )
  const activeDispatches = deliveries.filter((d) => d.status === DeliveryStatus.InTransit)

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* Dispatch Creator */}
      <div className="card">
        <div className="bar" style={{ marginBottom: 14 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16 }}>New RobotDispatch</h2>
            <small style={{ color: 'var(--mu)' }}>
              Requires an online Automatic Idle robot and Ready orders
            </small>
          </div>
          <button type="button" className="btn o" onClick={loadData}>
            <PosIcon name="refresh" size={16} /> Refresh
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, color: 'var(--mu)', marginBottom: 6 }}>
              Eligible Robot ({eligibleRobots.length} available)
            </label>
            <select
              className="inp"
              value={selectedRobotId}
              onChange={(e) => {
                setSelectedRobotId(e.target.value)
                setSelectedCabinets([])
              }}
              style={{ width: '100%', padding: '10px 12px' }}
            >
              <option value="">Select robot...</option>
              {eligibleRobots.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} (Battery {Math.round(r.battery)}%)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12, color: 'var(--mu)', marginBottom: 6 }}>
              Ready Order ({readyOrders.length})
            </label>
            <select
              className="inp"
              value={selectedOrderId}
              onChange={(e) => setSelectedOrderId(e.target.value)}
              style={{ width: '100%', padding: '10px 12px' }}
            >
              <option value="">Select Ready order...</option>
              {readyOrders.map((o) => (
                <option key={o.id} value={o.id}>
                  #{o.id.slice(-6).toUpperCase()} · {o.table?.table_number ? `Table ${o.table.table_number}` : 'Takeaway'} · ₹{Math.round(o.total)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12, color: 'var(--mu)', marginBottom: 6 }}>
              Cabinets
            </label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(selectedRobot?.cabinets || []).map((cab) => {
                const disabled = cab.status === 'Occupied'
                const active = selectedCabinets.includes(cab.id)
                return (
                  <button
                    key={cab.id}
                    type="button"
                    disabled={disabled}
                    className={`btn ${active ? '' : 'o'}`}
                    onClick={() => toggleCabinet(cab.id)}
                  >
                    {cab.id} ({cab.status})
                  </button>
                )
              })}
              {!selectedRobot && <span style={{ fontSize: 12, color: 'var(--mu)' }}>Select a robot</span>}
            </div>
          </div>
        </div>

        <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn"
            disabled={submitting || !selectedRobotId || !selectedOrderId || selectedCabinets.length === 0}
            onClick={handleDispatch}
          >
            {submitting ? 'Dispatching...' : 'Dispatch Robot'}
          </button>
        </div>
      </div>

      {/* Robot Fleet */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Robot Fleet</h3>
        {loading ? (
          <p style={{ color: 'var(--mu)' }}>Loading fleet...</p>
        ) : robots.length === 0 ? (
          <p style={{ color: 'var(--mu)' }}>No robots registered for this outlet.</p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
            {robots.map((r) => (
              <div key={r.id} className="li" style={{ display: 'grid', gap: 8, padding: 14, borderRadius: 10 }}>
                <div className="bar">
                  <b>{r.name}</b>
                  <span className={`pl ${r.status === RobotStatus.Idle ? '' : r.status === RobotStatus.Error ? 'r' : 'b'}`}>
                    {r.status}
                  </span>
                </div>
                <small style={{ color: 'var(--mu)' }}>
                  {r.isOnline ? 'Online' : 'Offline'} · Mode: {r.mode} · Battery: {Math.round(r.battery)}% · Speed: {(r.speed ?? 0).toFixed(2)} m/s
                </small>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(r.cabinets || []).map((c) => (
                    <span key={c.id} className={`pl ${c.status === 'Free' ? '' : 'o'}`}>
                      {c.id}: {c.status}
                    </span>
                  ))}
                </div>
                {r.status === RobotStatus.Returning && (
                  <button
                    type="button"
                    className="btn o"
                    onClick={() => handleCompleteReturn(r.id)}
                  >
                    Mark Returned to Dock
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Active Dispatches */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Active RobotDispatches ({activeDispatches.length})</h3>
        {activeDispatches.length === 0 ? (
          <p style={{ color: 'var(--mu)' }}>No active dispatches in transit.</p>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {activeDispatches.map((d) => {
              const robotName = robots.find((r) => r.id === d.robotId)?.name || d.robotId.slice(-6)
              return (
                <div key={d.id} className="li" style={{ display: 'grid', gap: 10, padding: 14, borderRadius: 10 }}>
                  <div className="bar">
                    <div>
                      <b>Dispatch #{d.id.slice(-6).toUpperCase()}</b> · Robot: {robotName}
                    </div>
                    <button
                      type="button"
                      className="btn o"
                      style={{ color: 'var(--rd)' }}
                      onClick={() => handleCancelDispatch(d.id)}
                    >
                      Abort Dispatch
                    </button>
                  </div>
                  {(d.stops || []).map((s, idx) => (
                    <div key={`${d.id}-${idx}`} className="bar" style={{ paddingLeft: 10 }}>
                      <span>
                        Stop {s.sequence}: Order #{s.orderId.slice(-6).toUpperCase()} · Cabinets [{(s.cabinets || []).join(', ')}] · <b>{s.status}</b>
                      </span>
                      {s.status === 'Pending' && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => handleConfirmStop(d.id, idx)}
                        >
                          Confirm Delivered
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
