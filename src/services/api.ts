import type { ApiResponse, FileInfo, FieldAnalysis, FieldMapping, LogEntry, PreviewData, ExportFormat, RecentFile } from '@/types'

const API_BASE_URL = '/api'

async function fetchApi<T>(
  endpoint: string,
  options?: RequestInit
): Promise<ApiResponse<T>> {
  try {
    // 5 minute timeout for all API calls via AbortController
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 300000)

    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      signal: controller.signal,
      headers: {
        ...options?.headers
      }
    })

    clearTimeout(timeoutId)

    // 先读取原始文本，避免空响应导致 json() 报错
    const text = await response.text()
    let data: unknown = {}
    try {
      data = text ? JSON.parse(text) : {}
    } catch {
      return {
        success: false,
        error: `服务器返回了非 JSON 响应（状态码 ${response.status}），请检查后端日志`
      }
    }

    if (!response.ok) {
      return {
        success: false,
        error: (data && typeof data === 'object' && 'error' in data)
          ? (data as { error: string }).error
          : `请求失败（状态码 ${response.status}）`
      }
    }

    // If the returned data has nested success/data, extract it
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const d = data as Record<string, unknown>
      if ('success' in d && 'data' in d && d.data !== undefined) {
        return {
          success: !!d.success,
          data: d.data as T,
          error: d.error as string | undefined
        }
      }
    }

    const d = (data && typeof data === 'object' && !Array.isArray(data))
      ? data as Record<string, unknown>
      : {} as Record<string, unknown>

    return {
      success: d.success !== undefined ? !!d.success : true,
      data: d.data !== undefined ? d.data as T : data as T,
      error: d.error as string | undefined
    }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Network error'
    }
  }
}

export async function uploadFile(file: File): Promise<ApiResponse<{ fileId: string; taskId: string } & FileInfo>> {
  const formData = new FormData()
  formData.append('file', file)

  const response = await fetch(`${API_BASE_URL}/data/upload`, {
    method: 'POST',
    body: formData
  })

  const data = await response.json()

  if (!response.ok) {
    return {
      success: false,
      error: data.error || 'Upload failed'
    }
  }

  return {
    success: true,
    data: data.data
  }
}

export async function analyzeFields(fileId: string, taskId: string): Promise<ApiResponse<{ fields: FieldAnalysis[]; taskId: string; totalFields?: number; status?: string }>> {
  return fetchApi('/data/analyze', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ fileId, taskId })
  })
}

// 查询字段分析进度
export async function getAnalyzeProgress(taskId: string): Promise<ApiResponse<{
  taskId: string
  totalFields: number
  processedFields: number
  currentField: string
  status: string
  fields: FieldAnalysis[]
  error?: string
  percent: number
  elapsedSeconds: number
}>> {
  return fetchApi(`/data/analyze-progress/${taskId}`)
}

// 清理分析进度
export async function cleanupAnalyzeProgress(taskId: string): Promise<ApiResponse<any>> {
  return fetchApi(`/data/analyze-progress/${taskId}`, { method: 'DELETE' })
}

export async function getFields(fileId: string): Promise<ApiResponse<PreviewData>> {
  return fetchApi<PreviewData>(`/data/fields/${fileId}`)
}

export async function saveMappings(taskId: string, mappings: Omit<FieldMapping, 'id' | 'taskId' | 'createdAt'>[]): Promise<ApiResponse<{ mappings: FieldMapping[] }>> {
  return fetchApi('/data/mapping', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ taskId, mappings })
  })
}

// 生成字段ID
export async function generateFieldIds(fields: { name: string; type: string; sampleValues?: string[] }[], systemPrompt?: string): Promise<ApiResponse<{
  fieldIds: Array<{ fieldName: string; fieldId: string; reasoning: string }>
}>> {
  return fetchApi('/data/generate-field-ids', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ fields, systemPrompt })
  })
}

export async function getMappings(taskId: string): Promise<ApiResponse<{ mappings: FieldMapping[] }>> {
  return fetchApi<{ mappings: FieldMapping[] }>(`/data/mapping/${taskId}`)
}

// 流式导出数据（直接返回 Blob，避免 base64 编码导致浏览器内存溢出）
// 适用于大数据量（1万+行）的文件导出
export async function exportDataStreaming(
  fileId: string,
  taskId: string,
  format: ExportFormat,
  tableName?: string,
  options?: {
    fieldOptionMerges?: Record<string, Record<string, string>>
    mappings?: Array<{ sourceField: string; targetField: string; fieldId: string; fieldGroup: string; fieldType: string }>
    includeMappingSheet?: boolean
  },
  onProgress?: (message: string) => void
): Promise<{ success: boolean; blob?: Blob; filename?: string; error?: string }> {
  try {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 300000) // 5 分钟超时

    onProgress?.('正在生成导出文件...')

    const response = await fetch(`${API_BASE_URL}/data/export/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        fileId,
        taskId,
        format,
        tableName,
        fieldOptionMerges: options?.fieldOptionMerges,
        mappings: options?.mappings,
        includeMappingSheet: options?.includeMappingSheet
      })
    })

    clearTimeout(timeoutId)

    if (!response.ok) {
      // 后端可能返回 JSON 错误
      const errText = await response.text()
      let errorMsg = `导出失败（状态码 ${response.status}）`
      try {
        const errJson = JSON.parse(errText)
        if (errJson.error) errorMsg = errJson.error
      } catch { /* ignore */ }
      return { success: false, error: errorMsg }
    }

    // 从 Content-Disposition header 提取文件名
    const contentDisp = response.headers.get('Content-Disposition') || ''
    let filename = `${tableName || 'data'}.${format}`
    const match = contentDisp.match(/filename\*?=(?:UTF-8''|"?)([^";]+)/)
    if (match) {
      filename = decodeURIComponent(match[1])
    } else {
      const simpleMatch = contentDisp.match(/filename="?([^";]+)"?/)
      if (simpleMatch) filename = simpleMatch[1]
    }

    onProgress?.('正在接收文件...')

    // 直接获取 Blob（流式，不会一次性占满内存）
    const blob = await response.blob()

    return { success: true, blob, filename }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { success: false, error: '导出超时（超过5分钟），请尝试减少数据量或更换格式' }
    }
    return { success: false, error: error instanceof Error ? error.message : '导出请求失败' }
  }
}

export async function exportData(
  fileId: string,
  taskId: string,
  format: ExportFormat,
  tableName?: string,
  options?: {
    fieldOptionMerges?: Record<string, Record<string, string>>
    mappings?: Array<{ sourceField: string; targetField: string; fieldId: string; fieldGroup: string; fieldType: string }>
    includeMappingSheet?: boolean
  }
): Promise<ApiResponse<{
  filename: string
  mimeType: string
  content: string
  isBase64: boolean
  mappingFilename?: string
  mappingContent?: string
  hasMappingFile?: boolean
}>> {
  return fetchApi('/data/export', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      fileId,
      taskId,
      format,
      tableName,
      fieldOptionMerges: options?.fieldOptionMerges,
      mappings: options?.mappings,
      includeMappingSheet: options?.includeMappingSheet
    })
  })
}

export async function getLogs(taskId?: string, limit?: number): Promise<ApiResponse<{ logs: LogEntry[] }>> {
  const params = new URLSearchParams()
  if (taskId) params.append('taskId', taskId)
  if (limit) params.append('limit', String(limit))

  const query = params.toString() ? `?${params.toString()}` : ''
  return fetchApi<{ logs: LogEntry[] }>(`/data/logs${query}`)
}

export async function getRecentFiles(limit: number = 5): Promise<ApiResponse<{ files: RecentFile[] }>> {
  return fetchApi<{ files: RecentFile[] }>(`/data/files/recent?limit=${limit}`)
}

export async function deleteRecentFile(fileId: string): Promise<ApiResponse<{ message: string }>> {
  return fetchApi<{ message: string }>(`/data/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE'
  })
}
