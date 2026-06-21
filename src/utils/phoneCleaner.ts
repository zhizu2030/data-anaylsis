/**
 * 手机号清洗引擎
 * 
 * 功能：诊断、自动修复、半自动建议、人工兜底
 * 
 * 诊断分类（按优先级）：
 * 1. missing       - 完全缺失（空、null、无、- 等）
 * 2. valid         - 合法手机号（11位 + 合法号段）
 * 3. format_messy  - 格式混乱（含分隔符/空格/国家码，但核心数字正确）
 * 4. illegal_char  - 含非法字符（字母、汉字，且无法自动提取11位号码）
 * 5. wrong_length  - 位数不对（去除非数字后长度 ≠ 11）
 * 6. invalid_prefix - 号段非法（11位数字但前3位不在合法号段表内）
 * 7. duplicate     - 疑似重复（同一号码在多条记录出现）
 */

// ── 合法手机号段表（工信部已分配，可维护更新） ──
const VALID_PREFIXES = new Set([
  // 中国移动
  '134', '135', '136', '137', '138', '139',
  '147', '148', '150', '151', '152', '157', '158', '159',
  '172', '178', '182', '183', '184', '187', '188',
  '195', '197', '198',
  // 中国联通
  '130', '131', '132', '145', '146', '155', '156',
  '166', '167', '171', '175', '176', '185', '186', '196',
  // 中国电信
  '133', '149', '153', '173', '174', '177', '180', '181',
  '189', '190', '191', '193', '199',
  // 虚拟运营商 / MVNO
  '162', '165', '170',
])

// ── 问题类型定义 ──
export type PhoneIssueType =
  | 'missing'
  | 'wrong_length'
  | 'illegal_char'
  | 'invalid_prefix'
  | 'format_messy'
  | 'duplicate'
  | 'valid'

export interface PhoneDiagnosisItem {
  value: string
  issueType: PhoneIssueType
  issueDescription: string
  suggestedFix: string | null
  autoFixable: boolean
}

export interface PhoneDiagnosisReport {
  items: PhoneDiagnosisItem[]
  summary: Array<{
    type: PhoneIssueType
    count: number
    percentage: number
  }>
  totalCount: number
  validCount: number
  problemCount: number
}

// ── 问题类型标签与颜色 ──
export const ISSUE_TYPE_LABELS: Record<PhoneIssueType, string> = {
  missing: '完全缺失',
  wrong_length: '位数不对',
  illegal_char: '非法字符',
  invalid_prefix: '号段非法',
  format_messy: '格式混乱',
  duplicate: '疑似重复',
  valid: '有效号码',
}

export const ISSUE_TYPE_COLORS: Record<PhoneIssueType, { bg: string; text: string; border: string; dot: string }> = {
  missing:        { bg: 'bg-slate-100',   text: 'text-slate-600',   border: 'border-slate-300',   dot: 'bg-slate-400' },
  wrong_length:   { bg: 'bg-amber-50',    text: 'text-amber-700',   border: 'border-amber-300',   dot: 'bg-amber-500' },
  illegal_char:   { bg: 'bg-red-50',      text: 'text-red-700',     border: 'border-red-300',     dot: 'bg-red-500' },
  invalid_prefix: { bg: 'bg-orange-50',   text: 'text-orange-700',  border: 'border-orange-300',  dot: 'bg-orange-500' },
  format_messy:   { bg: 'bg-blue-50',     text: 'text-blue-700',    border: 'border-blue-300',    dot: 'bg-blue-500' },
  duplicate:      { bg: 'bg-purple-50',   text: 'text-purple-700',  border: 'border-purple-300',  dot: 'bg-purple-500' },
  valid:          { bg: 'bg-emerald-50',  text: 'text-emerald-700', border: 'border-emerald-300', dot: 'bg-emerald-500' },
}

// ── 问题类型排序（诊断仪表板展示顺序） ──
export const ISSUE_TYPE_ORDER: PhoneIssueType[] = [
  'valid', 'format_messy', 'wrong_length', 'invalid_prefix', 'illegal_char', 'missing', 'duplicate',
]

// ── 工具函数 ──

/** 检查11位号码的前3位是否为合法号段 */
export function isValidPrefix(phone: string): boolean {
  if (phone.length < 3) return false
  return VALID_PREFIXES.has(phone.substring(0, 3))
}

/** 判断是否为标准合法手机号 */
export function isValidPhone(phone: string): boolean {
  return /^1[3-9]\d{9}$/.test(phone) && isValidPrefix(phone)
}

/** 判断值是否为"缺失"类 */
function isMissingValue(value: string): boolean {
  if (!value) return true
  const trimmed = value.trim()
  if (trimmed === '') return true
  // 常见的"无"值表示
  return /^(无|null|none|nil|na|n\/a|未知|没有|空|\-|—|\/|。|\.)$/i.test(trimmed)
}

/**
 * 自动修复手机号（层1：完全可自动修复）
 * 
 * 处理逻辑：
 * 1. 去除首尾空格、换行符、制表符
 * 2. 去除常见标签文字（"手机:"、"电话" 等）
 * 3. 提取所有连续数字
 * 4. 处理国家码（86、0086、+86）
 * 5. 校验11位 + 合法号段
 * 
 * @returns 修复后的11位手机号，或 null（无法自动修复）
 */
export function autoFixPhone(value: string): string | null {
  if (!value) return null

  // Step 1: trim
  let trimmed = value.trim().replace(/^[\s\t\n\r]+|[\s\t\n\r]+$/g, '')
  if (!trimmed) return null

  // Step 2: 去除常见标签前缀（"手机："/"电话"/"联系方式:" 等）
  const labelMatch = trimmed.match(/^(?:手机号?|电话|联系方式|联系电话|手机|tel|phone|mobile|contact)\s*[:：\s]*\s*(.+)/i)
  if (labelMatch) {
    trimmed = labelMatch[1].trim()
  }

  // Step 3: 提取所有数字
  const digits = trimmed.replace(/\D/g, '')
  if (digits.length === 0) return null

  // Step 4: 处理国家码
  // 0086开头（15位）→ 去掉0086
  if (digits.length === 15 && digits.startsWith('0086')) {
    const phone = digits.substring(4)
    if (phone.length === 11 && isValidPrefix(phone)) return phone
  }
  // 86开头（13位）→ 去掉86
  if (digits.length === 13 && digits.startsWith('86')) {
    const phone = digits.substring(2)
    if (phone.length === 11 && isValidPrefix(phone)) return phone
  }

  // Step 5: 恰好11位 + 合法号段
  if (digits.length === 11 && isValidPrefix(digits)) {
    return digits
  }

  // 无法自动修复
  return null
}

/**
 * 诊断单个手机号值
 */
export function diagnosePhone(value: string): PhoneDiagnosisItem {
  const originalValue = value || ''

  // 1. 完全缺失
  if (isMissingValue(originalValue)) {
    return {
      value: originalValue,
      issueType: 'missing',
      issueDescription: '字段为空或无效值',
      suggestedFix: null,
      autoFixable: false,
    }
  }

  // 2. 检查是否已经是标准格式（纯11位数字 + 合法号段，无多余字符）
  const trimmed = originalValue.trim()
  if (/^1[3-9]\d{9}$/.test(trimmed) && isValidPrefix(trimmed)) {
    return {
      value: originalValue,
      issueType: 'valid',
      issueDescription: '标准手机号格式',
      suggestedFix: null,
      autoFixable: false,
    }
  }

  // 3. 尝试自动修复（格式混乱类）
  const autoFixed = autoFixPhone(originalValue)
  if (autoFixed) {
    return {
      value: originalValue,
      issueType: 'format_messy',
      issueDescription: '含分隔符/空格/国家码/标签文字，核心数字正确',
      suggestedFix: autoFixed,
      autoFixable: true,
    }
  }

  // 4. 提取纯数字用于后续判断
  const digits = originalValue.replace(/\D/g, '')

  // 5. 含非法字符（字母、汉字等，且无法自动提取有效号码）
  const hasLetters = /[a-zA-Z]/.test(originalValue)
  const hasChinese = /[\u4e00-\u9fa5]/.test(originalValue)
  if (hasLetters || hasChinese) {
    // 如果有数字但不是11位，同时有非法字符
    let desc = '包含字母或汉字等非法字符'
    if (digits.length > 0 && digits.length !== 11) {
      desc += `（仅提取到${digits.length}位数字）`
    } else if (digits.length === 0) {
      desc = '未包含任何数字'
    }
    return {
      value: originalValue,
      issueType: 'illegal_char',
      issueDescription: desc,
      suggestedFix: null,
      autoFixable: false,
    }
  }

  // 6. 位数不对
  if (digits.length !== 11) {
    let desc = `位数不对（${digits.length}位，标准为11位）`
    if (digits.length === 10) {
      desc += '，可能首位被Excel吞掉（如0开头）'
    } else if (digits.length === 12) {
      desc += '，可能多余一位数字'
    } else if (digits.length === 13 && digits.startsWith('86')) {
      desc = '含国家码86（13位），建议去除86前缀'
    } else if (digits.length === 0) {
      desc = '未包含任何数字'
    } else if (digits.length < 10) {
      desc += '，号码过短，可能为残缺数据'
    } else if (digits.length > 13) {
      desc += '，号码过长，可能含其他信息'
    }
    return {
      value: originalValue,
      issueType: 'wrong_length',
      issueDescription: desc,
      suggestedFix: null,
      autoFixable: false,
    }
  }

  // 7. 11位数字但号段非法
  if (digits.length === 11 && !isValidPrefix(digits)) {
    return {
      value: originalValue,
      issueType: 'invalid_prefix',
      issueDescription: `号段非法（前3位 "${digits.substring(0, 3)}" 不在工信部合法号段表内）`,
      suggestedFix: null,
      autoFixable: false,
    }
  }

  // 8. 兜底：格式混乱（理论上不应到达，但作为安全网）
  return {
    value: originalValue,
    issueType: 'format_messy',
    issueDescription: '格式不规范',
    suggestedFix: null,
    autoFixable: false,
  }
}

/**
 * 批量诊断所有手机号值
 * @param values 所有唯一值列表
 */
export function diagnoseAllPhones(values: string[]): PhoneDiagnosisReport {
  const items = values.map(v => diagnosePhone(v))

  // 统计各问题类型数量
  const countMap = new Map<PhoneIssueType, number>()
  for (const item of items) {
    countMap.set(item.issueType, (countMap.get(item.issueType) || 0) + 1)
  }

  const totalCount = items.length
  const validCount = countMap.get('valid') || 0
  const problemCount = totalCount - validCount

  // 构建摘要（按 ISSUE_TYPE_ORDER 排序，只显示出现过的类型）
  const summary = ISSUE_TYPE_ORDER
    .filter(type => countMap.has(type) && countMap.get(type)! > 0)
    .map(type => ({
      type,
      count: countMap.get(type)!,
      percentage: totalCount > 0 ? Math.round((countMap.get(type)! / totalCount) * 1000) / 10 : 0,
    }))

  return {
    items,
    summary,
    totalCount,
    validCount,
    problemCount,
  }
}

/**
 * 批量自动修复（层1）
 * 返回 { 原始值: 修复后值 } 的映射
 */
export function batchAutoFix(items: PhoneDiagnosisItem[]): Record<string, string> {
  const rules: Record<string, string> = {}
  for (const item of items) {
    if (item.autoFixable && item.suggestedFix) {
      rules[item.value] = item.suggestedFix
    }
  }
  return rules
}

/**
 * 统计已设置清洗规则的效果
 */
export function getCleanStats(
  items: PhoneDiagnosisItem[],
  rules: Record<string, string>
): { totalFixed: number; remainingIssues: number; totalIssues: number } {
  let totalFixed = 0
  let totalIssues = 0

  for (const item of items) {
    if (item.issueType === 'valid') continue
    totalIssues++
    if (rules[item.value] !== undefined) {
      totalFixed++
    }
  }

  return {
    totalFixed,
    remainingIssues: totalIssues - totalFixed,
    totalIssues,
  }
}
