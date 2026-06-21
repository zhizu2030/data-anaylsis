export interface FileInfo {
  fileId: string
  taskId: string
  filename: string
  size: number
  rowCount: number
  columns: string[]
}

export interface AiCompanyVerification {
  enabled: boolean
  verified: boolean
  ratio: number
  verifiedCount: number
  totalCount: number
  reason: string
}

export interface FieldAnalysis {
  name: string
  originalType: string
  aiDetectedType: string
  aiDetectedFormat: string
  confidence: number
  sampleValues: string[]
  // 统计字段
  totalCount: number
  uniqueCount: number
  uniquePercent: number
  nullCount: number
  allUniqueValues: string[]
  aiCompanyVerification?: AiCompanyVerification
}

export interface FieldMapping {
  id?: number
  taskId: string
  sourceField: string
  targetField: string
  fieldType: string
  fieldId?: string       // AI生成的英文字段ID（用于数据库字段名）
  fieldGroup?: string     // 字段分组
  isAIGenerated?: boolean // 该 fieldId 是否由 AI 生成
  createdAt?: string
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

export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
}

export type ExportFormat = 'json' | 'xlsx' | 'csv' | 'sql'

export interface PreviewData {
  fileId: string
  filename: string
  columns: string[]
  rowCount: number
  previewData: Record<string, unknown>[]
  taskId?: string
}

export interface RecentFile {
  fileId: string
  filename: string
  size: number
  rowCount: number
  columns: string[]
  previewData?: Record<string, unknown>[]
  taskId: string | null
  createdAt?: string
}
