import { io } from 'socket.io-client'
import { SOCKET_BASE } from './apiClient'

const socket = io(SOCKET_BASE, {
  autoConnect: false,
  reconnection: true,
})

async function resolveSocketAuth(): Promise<{
  token?: string
  restaurantId?: string
  outletId?: string
}> {
  let token: string | undefined
  let outletId: string | undefined

  if (window.ipcRenderer) {
    try {
      const auth = await window.ipcRenderer.invoke('auth:get-token')
      token = auth?.token
      outletId = auth?.outletId
    } catch {
      // ignore IPC failure
    }
  }

  if (!token) {
    token = localStorage.getItem('token') || localStorage.getItem('onomex_token') || undefined
    outletId = outletId || localStorage.getItem('outletId') || undefined
  }

  let restaurantId: string | undefined
  if (token) {
    try {
      const payloadBase64 = token.split('.')[1]
      if (payloadBase64) {
        const decoded = JSON.parse(atob(payloadBase64))
        restaurantId = decoded.restaurantId
        outletId = outletId || decoded.outletId
      }
    } catch {
      // ignore JWT decode error
    }
  }

  return { token, restaurantId, outletId }
}

export const connectSocket = async () => {
  const { token, restaurantId, outletId } = await resolveSocketAuth()
  if (!token) return

  socket.auth = { token, outletId }
  socket.off('connect')
  socket.on('connect', () => {
    if (restaurantId || outletId) {
      socket.emit('join', { restaurantId, outletId })
    }
  })

  if (!socket.connected) {
    socket.connect()
  } else if (restaurantId || outletId) {
    socket.emit('join', { restaurantId, outletId })
  }
}

export const disconnectSocket = () => {
  socket.disconnect()
}

export default socket
