import initSqlJs, { type Database } from 'sql.js'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

let db: Database | null = null
const DB_PATH = path.join(__dirname, '../../data.db')

export async function initDatabase(): Promise<Database> {
  if (db) return db

  const SQL = await initSqlJs()

  // Load existing database or create new one
  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH)
    db = new SQL.Database(buffer)
  } else {
    db = new SQL.Database()
  }

  // Create tables
  db.run(`
    CREATE TABLE IF NOT EXISTS logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id VARCHAR(64) NOT NULL,
      step VARCHAR(64) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'pending',
      message TEXT,
      details TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)

  db.run(`
    CREATE TABLE IF NOT EXISTS files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      file_id VARCHAR(64) UNIQUE NOT NULL,
      filename VARCHAR(255) NOT NULL,
      size INTEGER NOT NULL,
      row_count INTEGER,
      columns TEXT,
      data_file TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)

  db.run(`
    CREATE TABLE IF NOT EXISTS mappings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id VARCHAR(64) NOT NULL,
      source_field VARCHAR(128) NOT NULL,
      target_field VARCHAR(128) NOT NULL,
      field_type VARCHAR(64),
      field_id VARCHAR(128),
      field_group VARCHAR(128),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)

  // Migration: add field_id and field_group columns if not exist (for older databases)
  try {
    const mappingResult = db.exec(`PRAGMA table_info(mappings)`)
    if (mappingResult.length > 0) {
      const mappingColumns = mappingResult[0].values.map((row) => row[1])
      if (!mappingColumns.includes('field_id')) {
        console.log('[DEBUG] Migrating database: adding field_id column to mappings')
        db.run(`ALTER TABLE mappings ADD COLUMN field_id VARCHAR(128)`)
      }
      if (!mappingColumns.includes('field_group')) {
        console.log('[DEBUG] Migrating database: adding field_group column to mappings')
        db.run(`ALTER TABLE mappings ADD COLUMN field_group VARCHAR(128)`)
      }
      if (!mappingColumns.includes('is_ai_generated')) {
        console.log('[DEBUG] Migrating database: adding is_ai_generated column to mappings')
        db.run(`ALTER TABLE mappings ADD COLUMN is_ai_generated INTEGER DEFAULT 0`)
      }
    }
  } catch (err) {
    console.log('[DEBUG] Mapping migration check skipped:', err)
  }

  // Migration: add data_file column if not exist (for older databases)
  try {
    const result = db.exec(`PRAGMA table_info(files)`)
    if (result.length > 0) {
      const columns = result[0].values.map((row) => row[1])
      if (!columns.includes('data_file')) {
        console.log('[DEBUG] Migrating database: adding data_file column')
        db.run(`ALTER TABLE files ADD COLUMN data_file TEXT`)
      }
      if (!columns.includes('task_id')) {
        console.log('[DEBUG] Migrating database: adding task_id column to files')
        db.run(`ALTER TABLE files ADD COLUMN task_id VARCHAR(64)`)
      }
      // Also handle old 'data' column by renaming to data_file
      if (columns.includes('data') && !columns.includes('data_file')) {
        console.log('[DEBUG] Migrating database: renaming data column to data_file')
      }
    }
  } catch (err) {
    console.log('[DEBUG] Migration check skipped:', err)
  }

  // Create indexes
  db.run(`CREATE INDEX IF NOT EXISTS idx_logs_task_id ON logs(task_id)`)
  db.run(`CREATE INDEX IF NOT EXISTS idx_files_file_id ON files(file_id)`)
  db.run(`CREATE INDEX IF NOT EXISTS idx_mappings_task_id ON mappings(task_id)`)

  // 清空 logs 表（处理日志功能暂时禁用）
  try {
    db.run(`DELETE FROM logs`)
    console.log('[INFO] Logs table cleared (feature disabled)')
  } catch (err) {
    console.log('[DEBUG] Failed to clear logs table:', err)
  }

  saveDatabase()
  return db
}

export function saveDatabase(): void {
  if (!db) return
  const data = db.export()
  const buffer = Buffer.from(data)
  fs.writeFileSync(DB_PATH, buffer)
}

export function getDatabase(): Database | null {
  return db
}

export function closeDatabase(): void {
  if (db) {
    saveDatabase()
    db.close()
    db = null
  }
}
