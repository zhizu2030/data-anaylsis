import * as XLSX from 'xlsx'
import { getDatabase, saveDatabase } from './database.js'

export type ExportFormat = 'json' | 'xlsx' | 'csv' | 'sql'

// CSV 字段转义（处理逗号、引号、换行）
export function escapeCsvField(field: unknown): string {
  const str = String(field ?? '')
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return '"' + str.replace(/"/g, '""') + '"'
  }
  return str
}

export interface ExportOptions {
  taskId: string
  format: ExportFormat
  tableName?: string
  // 选项映射：{ [fieldName]: { [oldValue]: newValue } }
  fieldOptionMerges?: Record<string, Record<string, string>>
  // 字段映射关系（用于生成映射 sheet）
  mappings?: Array<{ sourceField: string; targetField: string; fieldId: string; fieldGroup: string; fieldType: string }>
  // 是否在导出中包含字段映射关系
  includeMappingSheet?: boolean
}

// 内置字段 ID 集合（用于判断字段是否为系统内置）
const BUILT_IN_FIELD_IDS = new Set([
  'FullName', 'MobilePhone', 'Email', 'Company', 'Address', 'Street',
  'Gender', 'EnterpriseScale', 'Industry', 'JobTitle', 'RelatedCompany', 'CountryCode',
  'LeadStage', 'LeadStatus', 'LeadOwner', 'LeadSalesOwner', 'LeadCreatedTime', 'LastAssignedTime',
  'ReturnReason', 'RejectReason', 'OriginalSource', 'OriginalSubSource', 'CreatedTime'
])

// 字段分组显示名称映射
const FIELD_GROUP_LABELS: Record<string, string> = {
  'LeadBasicInfo': '基础信息',
  'LeadInfo': '线索信息',
  'ActivitiesAnalytics': '行为分析',
  'SystemFields': '系统字段',
  'custom': '自定义字段'
}

// 分组排序优先级（数字越小越靠前）
const GROUP_SORT_ORDER: Record<string, number> = {
  'LeadBasicInfo': 1,
  'LeadInfo': 2,
  'ActivitiesAnalytics': 3,
  'SystemFields': 4,
  'custom': 5
}

// 应用选项映射到数据
function applyOptionMerges(
  data: Record<string, unknown>[],
  merges: Record<string, Record<string, string>>
): Record<string, unknown>[] {
  if (!merges || Object.keys(merges).length === 0) return data
  return data.map(row => {
    const newRow = { ...row }
    for (const [fieldName, mergeMap] of Object.entries(merges)) {
      const key = Object.keys(row).find(k => k.toLowerCase() === fieldName.toLowerCase())
      if (!key) continue
      const val = String(row[key] ?? '')
      if (mergeMap[val] !== undefined) {
        newRow[key] = mergeMap[val]
      }
    }
    return newRow
  })
}

// 生成字段映射 sheet 数据（内置字段置顶，按分组归类）
function buildMappingSheetData(mappings: ExportOptions['mappings']) {
  if (!mappings || mappings.length === 0) return []

  // 判断是否为内置字段
  const isBuiltIn = (m: NonNullable<ExportOptions['mappings']>[0]) =>
    m.fieldId && BUILT_IN_FIELD_IDS.has(m.fieldId)

  // 分离内置字段和非内置字段（保持原始顺序）
  const builtInMappings: NonNullable<ExportOptions['mappings']> = []
  const customMappings: NonNullable<ExportOptions['mappings']> = []
  for (const m of mappings) {
    if (isBuiltIn(m)) {
      builtInMappings.push(m)
    } else {
      customMappings.push(m)
    }
  }

  // 按分组归类（保持同分组内的原始顺序）
  const groupSortOrder = (group: string) => GROUP_SORT_ORDER[group] ?? 99

  const groupByFieldGroup = (items: NonNullable<ExportOptions['mappings']>) => {
    const grouped: Map<string, NonNullable<ExportOptions['mappings']>> = new Map()
    for (const m of items) {
      const groupKey = m.fieldGroup || 'custom'
      if (!grouped.has(groupKey)) {
        grouped.set(groupKey, [])
      }
      grouped.get(groupKey)!.push(m)
    }
    // 按分组排序优先级排序
    return new Map([...grouped.entries()].sort((a, b) => groupSortOrder(a[0]) - groupSortOrder(b[0])))
  }

  const builtInGrouped = groupByFieldGroup(builtInMappings)
  const customGrouped = groupByFieldGroup(customMappings)

  // 构建输出数据
  const result: (string | null)[][] = []
  result.push(['源字段（原始）', '目标字段', '字段 ID', '字段分组', '字段类型'])

  // 添加内置字段（按分组）
  for (const [groupKey, items] of builtInGrouped) {
    const groupLabel = FIELD_GROUP_LABELS[groupKey] || groupKey
    result.push([`── ${groupLabel} ──`, '', '', '', ''])
    for (const m of items) {
      result.push([m.sourceField, m.targetField, m.fieldId, m.fieldGroup, m.fieldType || ''])
    }
  }

  // 添加分隔 + 非内置字段（按分组）
  if (customMappings.length > 0) {
    result.push(['', '', '', '', '']) // 空行
    result.push(['═══ 自定义字段 ═══', '', '', '', ''])

    for (const [groupKey, items] of customGrouped) {
      const groupLabel = FIELD_GROUP_LABELS[groupKey] || groupKey
      result.push([`── ${groupLabel} ──`, '', '', '', ''])
      for (const m of items) {
        result.push([m.sourceField, m.targetField, m.fieldId, m.fieldGroup, m.fieldType || ''])
      }
    }
  }

  return result
}

export async function exportData(
  data: Record<string, unknown>[],
  options: ExportOptions
): Promise<{ filename: string; content: string | Buffer; mimeType: string; mappingFilename?: string; mappingContent?: string }> {
  const { format, tableName = 'import_data', fieldOptionMerges, mappings, includeMappingSheet } = options

  // 先应用选项映射
  let processedData = applyOptionMerges(data, fieldOptionMerges || {})

  switch (format) {
    case 'json': {
      let content: string
      if (includeMappingSheet && mappings && mappings.length > 0) {
        // JSON 格式：把数据和映射关系放在一个对象里
        content = JSON.stringify({ data: processedData, fieldMappings: mappings }, null, 2)
      } else {
        content = JSON.stringify(processedData, null, 2)
      }
      return {
        filename: `${tableName}.json`,
        content,
        mimeType: 'application/json'
      }
    }

    case 'csv': {
      const worksheet = XLSX.utils.json_to_sheet(processedData)
      const csv = XLSX.utils.sheet_to_csv(worksheet)
      if (includeMappingSheet && mappings && mappings.length > 0) {
        // CSV 格式：额外返回映射文件
        const mappingCsv = buildMappingSheetData(mappings).map(row => row.join(',')).join('\n')
        return {
          filename: `${tableName}.csv`,
          content: csv,
          mimeType: 'text/csv',
          mappingFilename: `${tableName}_字段映射.csv`,
          mappingContent: mappingCsv
        }
      }
      return {
        filename: `${tableName}.csv`,
        content: csv,
        mimeType: 'text/csv'
      }
    }

    case 'xlsx': {
      const workbook = XLSX.utils.book_new()

      // 主数据 sheet
      const worksheet = XLSX.utils.json_to_sheet(processedData)
      XLSX.utils.book_append_sheet(workbook, worksheet, tableName || 'Data')

      // 字段映射 sheet（如果启用）
      if (includeMappingSheet && mappings && mappings.length > 0) {
        const mappingData = buildMappingSheetData(mappings)
        const mappingSheet = XLSX.utils.aoa_to_sheet(mappingData)
        // 设置列宽
        mappingSheet['!cols'] = [{ wch: 20 }, { wch: 20 }, { wch: 25 }, { wch: 20 }, { wch: 15 }]
        XLSX.utils.book_append_sheet(workbook, mappingSheet, '字段映射')
      }

      const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
      return {
        filename: `${tableName}.xlsx`,
        content: buffer,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      }
    }

    case 'sql': {
      let sql = generateSQL(processedData, tableName)
      if (includeMappingSheet && mappings && mappings.length > 0) {
        // SQL 格式：在文件末尾追加字段映射注释
        const mappingComment = `\n\n-- ========== 字段映射关系 ==========\n` +
          mappings.map(m => `-- ${m.sourceField} → ${m.targetField} (ID: ${m.fieldId}, 分组: ${m.fieldGroup})`).join('\n')
        sql += mappingComment
      }
      return {
        filename: `${tableName}.sql`,
        content: sql,
        mimeType: 'text/plain'
      }
    }

    default:
      throw new Error(`Unsupported export format: ${format}`)
  }
}

function generateSQL(data: Record<string, unknown>[], tableName: string): string {
  if (data.length === 0) return `-- Empty dataset`

  const columns = Object.keys(data[0])
  const statements: string[] = []

  // CREATE TABLE statement
  const columnDefs = columns.map((col) => `  \`${col}\` TEXT`).join(',\n')
  statements.push(`CREATE TABLE IF NOT EXISTS \`${tableName}\` (\n${columnDefs}\n);\n`)

  // INSERT statements
  for (const row of data) {
    const values = columns.map((col) => {
      const value = row[col]
      if (value === null || value === undefined) {
        return 'NULL'
      }
      if (typeof value === 'string') {
        return `'${value.replace(/'/g, "''")}'`
      }
      if (typeof value === 'boolean') {
        return value ? '1' : '0'
      }
      return String(value)
    })
    statements.push(`INSERT INTO \`${tableName}\` (\`${columns.join('`, `')}\`) VALUES (${values.join(', ')});`)
  }

  return statements.join('\n')
}

export async function saveExportRecord(
  taskId: string,
  filename: string,
  format: ExportFormat
): Promise<void> {
  // 处理日志功能暂时禁用，不再记录导出日志
  console.log(`[INFO] Export record skipped (feature disabled): ${filename}`)
}
