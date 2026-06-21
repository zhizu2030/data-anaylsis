import { getDatabase, saveDatabase } from './database.js'
import { v4 as uuidv4 } from 'uuid'
import type { Server as SocketIOServer } from 'socket.io'

let io: SocketIOServer | null = null

export function setSocketIO(socketIO: SocketIOServer): void {
  io = socketIO
}

export interface LogEntry {
  id?: number
  taskId: string
  step: string
  status: 'pending' | 'success' | 'error' | 'info'
  message: string
  details?: Record<string, unknown>
  timestamp?: string
}

export async function createLog(entry: LogEntry): Promise<LogEntry> {
  const db = getDatabase()
  if (!db) throw new Error('Database not initialized')

  const id = uuidv4()
  const timestamp = new Date().toISOString()

  db.run(
    `INSERT INTO logs (task_id, step, status, message, details, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    [entry.taskId, entry.step, entry.status, entry.message, JSON.stringify(entry.details || {}), timestamp]
  )
  saveDatabase()

  const result: LogEntry = {
    ...entry,
    id: db.exec('SELECT last_insert_rowid() as id')[0]?.values[0]?.[0] as number,
    timestamp
  }

  // Broadcast to WebSocket clients
  if (io) {
    io.emit('log', result)
  }

  return result
}

export async function getLogsByTaskId(taskId: string): Promise<LogEntry[]> {
  const db = getDatabase()
  if (!db) throw new Error('Database not initialized')

  const result = db.exec(
    `SELECT id, task_id, step, status, message, details, created_at FROM logs WHERE task_id = ? ORDER BY created_at ASC`,
    [taskId]
  )

  if (!result.length || !result[0].values.length) return []

  return result[0].values.map((row) => ({
    id: row[0] as number,
    taskId: row[1] as string,
    step: row[2] as string,
    status: row[3] as 'pending' | 'success' | 'error' | 'info',
    message: row[4] as string,
    details: JSON.parse(row[5] as string || '{}'),
    timestamp: row[6] as string
  }))
}

export async function getAllLogs(limit = 100): Promise<LogEntry[]> {
  const db = getDatabase()
  if (!db) throw new Error('Database not initialized')

  const result = db.exec(
    `SELECT id, task_id, step, status, message, details, created_at FROM logs ORDER BY created_at DESC LIMIT ?`,
    [limit]
  )

  if (!result.length || !result[0].values.length) return []

  return result[0].values.map((row) => ({
    id: row[0] as number,
    taskId: row[1] as string,
    step: row[2] as string,
    status: row[3] as 'pending' | 'success' | 'error' | 'info',
    message: row[4] as string,
    details: JSON.parse(row[5] as string || '{}'),
    timestamp: row[6] as string
  }))
}
