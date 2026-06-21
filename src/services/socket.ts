import { io, Socket } from 'socket.io-client'
import type { LogEntry } from '@/types'

let socket: Socket | null = null

type LogCallback = (log: LogEntry) => void

const listeners: Set<LogCallback> = new Set()

export function initSocket(): Socket {
  if (socket) return socket

  socket = io('/', {
    transports: ['websocket', 'polling']
  })

  socket.on('connect', () => {
    console.log('Socket connected:', socket?.id)
  })

  socket.on('disconnect', () => {
    console.log('Socket disconnected')
  })

  socket.on('log', (log: LogEntry) => {
    listeners.forEach((callback) => callback(log))
  })

  return socket
}

export function subscribeToLogs(callback: LogCallback): () => void {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect()
    socket = null
  }
}

export function getSocket(): Socket | null {
  return socket
}
