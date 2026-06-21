export interface AiCompanyVerification {
  enabled: boolean           // 是否已执行 AI 验证
  verified: boolean          // AI 是否验证为公司
  ratio: number           // AI 验证为公司的比例 0-1
  verifiedCount: number   // 被 AI 识别为公司的样本数
  totalCount: number    // AI 验证的总样本数
  reason: string        // 验证说明
}

export interface FieldAnalysis {
  name: string
  originalType: string
  aiDetectedType: string
  aiDetectedFormat: string
  confidence: number
  sampleValues: string[]
  // 新增统计字段
  totalCount: number        // 该字段非空值总数
  uniqueCount: number       // 唯一值数量
  uniquePercent: number     // 唯一值占比 (0-100)
  nullCount: number         // 空值数量
  allUniqueValues: string[] // 全部唯一值（当 uniquePercent < 1 时填充）
  aiCompanyVerification?: AiCompanyVerification // AI 对公司字段的验证结果
}

export interface AnalyzeResult {
  fields: FieldAnalysis[]
}

// —— 分析进度管理 ——
interface AnalysisProgress {
  taskId: string
  totalFields: number
  processedFields: number
  currentField: string
  fields: FieldAnalysis[]
  status: 'processing' | 'completed' | 'error'
  error?: string
  startTime: number
}

const progressMap: Map<string, AnalysisProgress> = new Map()

export function getAnalysisProgress(taskId: string): AnalysisProgress | undefined {
  return progressMap.get(taskId)
}

export function cleanupAnalysisProgress(taskId: string): void {
  progressMap.delete(taskId)
}

// 公司/机构名称启发式关键词（更全面的覆盖）
const COMPANY_KEYWORDS = [
  // 医疗系统
  '医院', '卫生院', '诊所', '门诊部', '疾控', '防治', '保健', '疗养院', '养护院', '福利院', '妇幼', '卫生站', '人民医院', '中医院', '附属医院', '医疗',
  // 政府/公共机构
  '政府', '局', '厅', '部', '委员会', '办公室', '办事处', '中心', '人民政府', '县委', '市委', '省委', '监狱', '看守所', '拘留所',
  // 公司/企业核心关键词
  '有限公司', '股份有限公司', '有限责任公司', '集团', '公司', '企业', '股份', '控股', '实业',
  // 教育/科研
  '学校', '学院', '大学', '中学', '小学', '幼儿园', '培训', '研究院', '研究所',
  // 社团/机构
  '协会', '学会', '研究会', '联合会', '商会',
  // 金融
  '银行', '保险', '证券', '基金', '信托',
  // 供应商/厂商/客户
  '供应商', '厂家', '厂商', '客户',
  // 通用后缀/修饰
  '单位', '机构', '组织', '科技', '技术', '咨询', '服务', '管理', '责任', '有限', '贸易', '投资', '发展', '健康'
]

// 判断字段是否可能是公司名称字段（启发式）——触发 AI 验证的判断标准
// 核心原则：优先依赖值内容判断，而非仅靠字段名
function isLikelyCompanyField(fieldName: string, values: string[]): boolean {
  const lowerName = fieldName.toLowerCase()

  // —— 排除明显非公司字段：备注、描述、说明等自由文本字段 ——
  const excludedKeywords = ['备注', '描述', '说明', '内容', '注释', '评论', '意见', '反馈', 'remark', 'note', 'description', 'comment']
  if (excludedKeywords.some((k) => lowerName.includes(k))) {
    return false
  }

  // 字段名中的公司相关关键词（用于计算权重而非直接判断）
  const companyNameKeywords = [
    '公司', '客户', '单位', '机构', '医院', '组织', '企业', '供应商', '厂家', '厂商',
    'company', 'customer', 'organization', 'org', 'hospital', 'supplier', 'vendor',
    '曾用名', '主院', '分院', '所属', '心血管', '诊疗', 'medical', 'clinic'
  ]

  // 字段名是否包含公司关键词（只加分，不单独作为判断依据）
  const hasCompanyNameKeyword = companyNameKeywords.some((k) => lowerName.includes(k))

  // 值启发式判断：检查值是否包含典型公司关键词
  // 例如：值中包含"有限公司"、"医院"、"集团"等
  let valueMatchCount = 0
  let nonEmptyValues = 0
  if (values.length > 0) {
    for (const v of values) {
      if (!v || !v.trim()) continue
      nonEmptyValues++
      if (COMPANY_KEYWORDS.some((k) => v.includes(k))) {
        valueMatchCount++
      }
    }
  }

  // 公司名称典型特征：
  // 1. 有较多值包含公司关键词（>=20%）
  // 2. 字段名包含公司类关键词 或 值中关键词比例很高（>=30%）
  if (nonEmptyValues > 0) {
    const matchRatio = valueMatchCount / nonEmptyValues

    // 字段名有公司关键词 + 至少10%值匹配 → 高概率
    if (hasCompanyNameKeyword && matchRatio >= 0.1) {
      return true
    }

    // 字段名没有公司关键词，但值中关键词比例非常高（>=30%）→ 很可能是公司字段
    if (matchRatio >= 0.3) {
      return true
    }

    // 字段名包含"名称" 或 "名"，且值中有一定比例包含公司关键词
    const isNameField = lowerName.includes('名称') || lowerName.includes('name') || lowerName.includes('名')
    if (isNameField && matchRatio >= 0.15) {
      return true
    }
  }

  // 特殊处理：字段名明确就是公司字段的典型名称
  const explicitCompanyFieldNames = [
    '公司名称', '公司名', '企业名称', '客户名称', '客户名',
    '单位名称', '机构名称', '医院名称', '医院名',
    '供应商名称', '供应商', '所属公司', '所属机构',
    '曾用名', '主院名称', '主院名', '分院名称', '分院名',
    'company', 'companyname', 'companyname', 'hospitalname'
  ]
  if (explicitCompanyFieldNames.some((name) => lowerName === name || lowerName.includes(name))) {
    return true
  }

  return false
}

export async function analyzeFields(
  columns: string[],
  sampleData: Record<string, unknown>[],
  taskId: string
): Promise<AnalyzeResult> {
  // Guard against undefined inputs
  const safeColumns = columns || []
  const safeData = sampleData || []
  const totalRows = safeData.length

  // 初始化进度
  progressMap.set(taskId, {
    taskId,
    totalFields: safeColumns.length,
    processedFields: 0,
    currentField: '',
    fields: [],
    status: 'processing',
    startTime: Date.now()
  })

  console.log(`[ANALYSIS] Starting analysis for task ${taskId}: ${safeColumns.length} columns, ${totalRows} rows`)

  const fields: FieldAnalysis[] = []

  try {
    // 顺序处理每个字段（避免 Promise.all 并发导致的 AI 超时）
    for (let colIndex = 0; colIndex < safeColumns.length; colIndex++) {
      const col = safeColumns[colIndex]

      // 更新进度：当前处理的字段
      const currentProgress = progressMap.get(taskId)
      if (currentProgress) {
        currentProgress.currentField = col
        progressMap.set(taskId, currentProgress)
      }

      // 提取该列所有值（转字符串，过滤空值）
      const allValues = safeData.map((row) => {
        const val = row[col]
        if (val === null || val === undefined || val === '') return null
        return String(val)
      })

      // 非空值数组
      const nonNullValues = allValues.filter((v) => v !== null) as string[]
      const totalCount = nonNullValues.length
      const nullCount = totalRows - totalCount

      // 唯一值
      const uniqueValues = [...new Set(nonNullValues)]
      const uniqueCount = uniqueValues.length
      const uniquePercent = totalCount > 0 ? (uniqueCount / totalCount) * 100 : 0

      // 类型推断
      let originalType = 'string'
      let aiDetectedType = 'string'
      let aiDetectedFormat = 'text'
      let confidence = 0.7

      if (totalCount === 0) {
        originalType = 'empty'
        aiDetectedType = 'unknown'
        aiDetectedFormat = 'N/A'
        confidence = 0
      } else {
        // 数值检测
        const numericCount = nonNullValues.filter(
          (v) => /^-?\d+\.?\d*$/.test(v.trim())
        ).length
        if (numericCount / totalCount > 0.9) {
          originalType = 'number'
          aiDetectedType = 'integer'
          aiDetectedFormat = 'int64'
          confidence = 0.95
          const floatCount = nonNullValues.filter((v) => /\.\d+$/.test(v.trim())).length
          if (floatCount / totalCount > 0.5) {
            aiDetectedType = 'float'
            aiDetectedFormat = 'double'
          }
        }

        // UUID 检测
        const uuidCount = nonNullValues.filter(
          (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim())
        ).length
        if (uuidCount / totalCount > 0.9) {
          aiDetectedType = 'string'
          aiDetectedFormat = 'UUID'
          confidence = 0.98
        }

        // Email 检测
        const emailCount = nonNullValues.filter(
          (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())
        ).length
        if (emailCount / totalCount > 0.9) {
          aiDetectedType = 'string'
          aiDetectedFormat = 'email'
          confidence = 0.97
        }

        // 日期检测
        const datePatterns = [
          /^\d{4}-\d{2}-\d{2}$/,
          /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/,
          /^\d{2}\/\d{2}\/\d{4}$/
        ]
        const dateCount = nonNullValues.filter((v) =>
          datePatterns.some((p) => p.test(v.trim()))
        ).length
        if (dateCount / totalCount > 0.9) {
          aiDetectedType = 'datetime'
          aiDetectedFormat = 'ISO8601'
          confidence = 0.96
        }

        // 布尔值检测
        const boolValues = ['true', 'false', '0', '1', 'yes', 'no']
        const boolCount = nonNullValues.filter((v) =>
          boolValues.includes(v.trim().toLowerCase())
        ).length
        if (boolCount / totalCount > 0.9) {
          aiDetectedType = 'boolean'
          aiDetectedFormat = 'bool'
          confidence = 0.94
        }

        // 电话号码检测
        const phoneCount = nonNullValues.filter(
          (v) =>
            /^[\d\s\-\+\(\)]{7,}$/.test(v.trim()) &&
            v.replace(/\D/g, '').length >= 10
        ).length
        if (phoneCount / totalCount > 0.9) {
          aiDetectedFormat = 'phone'
          confidence = 0.93
        }

        // URL 检测
        const urlCount = nonNullValues.filter((v) => /^https?:\/\//.test(v.trim())).length
        if (urlCount / totalCount > 0.9) {
          aiDetectedFormat = 'URL'
          confidence = 0.95
        }
      }

      // 示例值：取前5个唯一值
      const sampleValues = uniqueValues.slice(0, 5)

      // 唯一值占比 < 1% 时，列出全部唯一值
      const allUniqueValues = uniquePercent < 1 ? uniqueValues : []

      // AI 公司字段验证
      let aiCompanyVerification: AiCompanyVerification | undefined

      if (isLikelyCompanyField(col, nonNullValues.slice(0, 20)) || aiDetectedType === 'company') {
        try {
          // 动态导入以避免循环依赖
          const { verifyCompanyNameBatch } = await import('./aiService.js')

          // 从唯一值中取样验证（最多 10 个）
          const sampleForAI = uniqueValues.slice(0, 10)
          const verification = await verifyCompanyNameBatch(sampleForAI, 10)

          aiCompanyVerification = {
            enabled: true,
            verified: verification.isCompany,
            ratio: verification.ratio,
            verifiedCount: verification.verifiedCount,
            totalCount: verification.totalCount,
            reason: verification.isCompany
              ? `AI 验证：${verification.verifiedCount}/${verification.totalCount} 个样本被识别为公司/机构名称`
              : `AI 验证：该字段值不属于典型公司/机构名称`
          }

          console.log(
            `[AI] Company verification for field "${col}": ` +
            `${verification.verifiedCount}/${verification.totalCount} → ` +
            `${verification.isCompany ? 'YES' : 'NO'} (ratio=${verification.ratio.toFixed(2)})`
          )
        } catch (err) {
          console.error(`[AI] Company verification failed for "${col}":`, err)
          aiCompanyVerification = {
            enabled: false,
            verified: false,
            ratio: 0,
            verifiedCount: 0,
            totalCount: 0,
            reason: 'AI 验证调用失败'
          }
        }
      }

      const fieldAnalysis: FieldAnalysis = {
        name: col,
        originalType,
        aiDetectedType,
        aiDetectedFormat,
        confidence,
        sampleValues,
        totalCount,
        uniqueCount,
        uniquePercent: Math.round(uniquePercent * 100) / 100,
        nullCount,
        allUniqueValues,
        aiCompanyVerification
      }

      fields.push(fieldAnalysis)

      // 更新进度
      const progress = progressMap.get(taskId)
      if (progress) {
        progress.processedFields = colIndex + 1
        progress.fields = [...fields]
        progressMap.set(taskId, progress)

        // 每 5 个字段打印一次进度
        if ((colIndex + 1) % 5 === 0 || colIndex === safeColumns.length - 1) {
          console.log(`[ANALYSIS] Progress ${colIndex + 1}/${safeColumns.length} for task ${taskId}`)
        }
      }
    }

    // 完成
    const finalProgress = progressMap.get(taskId)
    if (finalProgress) {
      finalProgress.status = 'completed'
      finalProgress.fields = fields
      progressMap.set(taskId, finalProgress)
    }

    console.log(`[ANALYSIS] Completed analysis for task ${taskId}: ${fields.length} fields analyzed`)

    return { fields }
  } catch (error) {
    // 记录错误状态
    const errProgress = progressMap.get(taskId)
    if (errProgress) {
      errProgress.status = 'error'
      errProgress.error = error instanceof Error ? error.message : String(error)
      errProgress.fields = fields
      progressMap.set(taskId, errProgress)
    }
    console.error(`[ANALYSIS] Error for task ${taskId}:`, error)
    throw error
  }
}
