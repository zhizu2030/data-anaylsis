import { v4 as uuidv4 } from 'uuid'
import { getDatabase, saveDatabase } from './database.js'

export interface FieldMapping {
  id?: number
  taskId: string
  sourceField: string
  targetField: string
  fieldType: string
  fieldId?: string       // AI生成的英文字段ID（用于数据库字段名）
  fieldGroup?: string    // 字段分组
  isAIGenerated?: boolean // 该 fieldId 是否由 AI 生成
  createdAt?: string
}

export interface MappingConfig {
  taskId: string
  mappings: FieldMapping[]
}

export async function saveMappings(config: MappingConfig): Promise<FieldMapping[]> {
  const db = getDatabase()
  if (!db) throw new Error('Database not initialized')

  const { taskId, mappings } = config

  // Delete existing mappings for this task
  db.run(`DELETE FROM mappings WHERE task_id = ?`, [taskId])

  // Insert new mappings
  const savedMappings: FieldMapping[] = []
  for (const mapping of mappings) {
    const id = uuidv4()
    const createdAt = new Date().toISOString()
    const fieldId = mapping.fieldId || null
    const fieldGroup = mapping.fieldGroup || null
    const isAIGenerated = mapping.isAIGenerated ? 1 : 0

    db.run(
      `INSERT INTO mappings (task_id, source_field, target_field, field_type, field_id, field_group, is_ai_generated, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [taskId, mapping.sourceField, mapping.targetField, mapping.fieldType, fieldId, fieldGroup, isAIGenerated, createdAt]
    )

    savedMappings.push({
      ...mapping,
      id: db.exec('SELECT last_insert_rowid() as id')[0]?.values[0]?.[0] as number,
      taskId,
      createdAt
    })
  }

  saveDatabase()
  return savedMappings
}

export async function getMappingsByTaskId(taskId: string): Promise<FieldMapping[]> {
  const db = getDatabase()
  if (!db) return []

  const result = db.exec(
    `SELECT id, task_id, source_field, target_field, field_type, field_id, field_group, is_ai_generated, created_at FROM mappings WHERE task_id = ?`,
    [taskId]
  )

  if (!result.length || !result[0].values.length) return []

  return result[0].values.map((row) => ({
    id: row[0] as number,
    taskId: row[1] as string,
    sourceField: row[2] as string,
    targetField: row[3] as string,
    fieldType: row[4] as string,
    fieldId: row[5] as string | undefined,
    fieldGroup: row[6] as string | undefined,
    isAIGenerated: row[7] === 1,  // SQLite stores boolean as 0/1
    createdAt: row[8] as string
  }))
}

export function applyMappings(
  data: Record<string, unknown>[],
  mappings: FieldMapping[]
): Record<string, unknown>[] {
  return data.map((row) => {
    const newRow: Record<string, unknown> = {}
    for (const mapping of mappings) {
      newRow[mapping.targetField] = row[mapping.sourceField]
    }
    return newRow
  })
}
