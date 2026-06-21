/**
 * 内置字段体系
 * 用于字段映射的标准化字段库
 */

// 字段分组
export interface FieldGroup {
  name: string          // 分组名称（英文）
  displayName: string   // 分组显示名称（中文）
}

export const FIELD_GROUPS: FieldGroup[] = [
  { name: 'LeadBasicInfo', displayName: '基础信息' },
  { name: 'LeadInfo', displayName: '线索信息' },
  { name: 'ActivitiesAnalytics', displayName: '行为分析' },
  { name: 'SystemFields', displayName: '系统字段' },
]

// 选项值定义
export interface FieldOption {
  label: string   // 显示文本
  value: string   // 存储值
}

// 字段类型
export type FieldType = 
  | 'Text'           // 单行文本
  | 'TextArea'       // 多行文本
  | 'PhoneNumber'    // 手机号
  | 'Email'          // 邮箱
  | 'Company'        // 公司
  | 'Address'        // 地址（地区）
  | 'Radio'          // 单选
  | 'Select'         // 下拉选择
  | 'Lookup'         // 关联查询
  | 'DateTime'       // 日期时间
  | 'RollUpSummary'   // 汇总字段

// 内置字段定义
export interface BuiltInField {
  displayName: string      // 字段显示名称（中文）
  fieldName: string        // 字段名称（英文ID）
  fieldType: FieldType     // 字段类型
  groupName: string        // 分组名称
  options?: FieldOption[]   // 选项值（用于Select/Radio类型）
}

// 中文类型名称到英文类型的映射
export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  Text: '单行文本',
  TextArea: '多行文本',
  PhoneNumber: '手机号',
  Email: '邮箱',
  Company: '公司',
  Address: '地址',
  Radio: '单选',
  Select: '下拉选择',
  Lookup: '关联查询',
  DateTime: '日期时间',
  RollUpSummary: '汇总字段',
}

// 内置字段列表
export const BUILT_IN_FIELDS: BuiltInField[] = [
  // ==================== 基础信息 LeadBasicInfo ====================
  {
    displayName: '姓名',
    fieldName: 'FullName',
    fieldType: 'Text',
    groupName: 'LeadBasicInfo',
  },
  {
    displayName: '手机号',
    fieldName: 'MobilePhone',
    fieldType: 'PhoneNumber',
    groupName: 'LeadBasicInfo',
  },
  {
    displayName: '邮箱',
    fieldName: 'Email',
    fieldType: 'Email',
    groupName: 'LeadBasicInfo',
  },
  {
    displayName: '公司',
    fieldName: 'Company',
    fieldType: 'Company',
    groupName: 'LeadBasicInfo',
  },
  {
    displayName: '地区',
    fieldName: 'Address',
    fieldType: 'Address',
    groupName: 'LeadBasicInfo',
  },
  {
    displayName: '地址',
    fieldName: 'Street',
    fieldType: 'Text',
    groupName: 'LeadBasicInfo',
  },
  {
    displayName: '性别',
    fieldName: 'Gender',
    fieldType: 'Radio',
    groupName: 'LeadBasicInfo',
    options: [
      { label: '男', value: '1' },
      { label: '女', value: '2' },
      { label: '保密', value: '3' },
    ],
  },
  {
    displayName: '公司规模',
    fieldName: 'EnterpriseScale',
    fieldType: 'Select',
    groupName: 'LeadBasicInfo',
    options: [
      { label: '小于100', value: '1' },
      { label: '100-200', value: '2' },
      { label: '200以上', value: '3' },
    ],
  },
  {
    displayName: '行业',
    fieldName: 'Industry',
    fieldType: 'Select',
    groupName: 'LeadBasicInfo',
    options: [
      { label: '工业品', value: '1' },
      { label: '医疗', value: '2' },
      { label: '科技', value: '3' },
      { label: '其他', value: '4' },
    ],
  },
  {
    displayName: '职位',
    fieldName: 'JobTitle',
    fieldType: 'Select',
    groupName: 'LeadBasicInfo',
    options: [
      { label: '市场经理', value: '1' },
      { label: '销售经理', value: '2' },
      { label: '采购经理', value: '3' },
      { label: '其他', value: '4' },
      { label: '主任医师', value: '61447' },
      { label: '副主任医师', value: '61448' },
      { label: '主治医师', value: '61449' },
      { label: '住院医师', value: '61450' },
      { label: '主管技师', value: '61602' },
      { label: '技师', value: '61603' },
      { label: '主任护师', value: '61604' },
      { label: '主管护师', value: '61605' },
      { label: '护师', value: '61606' },
      { label: '护士', value: '61607' },
      { label: '院长', value: '61608' },
      { label: '书记', value: '61609' },
      { label: '设备科', value: '61610' },
      { label: '信息科', value: '61611' },
      { label: '医务处', value: '61612' },
      { label: '科研处', value: '61613' },
      { label: '其他管理人员', value: '61614' },
    ],
  },
  {
    displayName: '关联公司',
    fieldName: 'RelatedCompany',
    fieldType: 'Lookup',
    groupName: 'LeadBasicInfo',
  },
  {
    displayName: '国家代码',
    fieldName: 'CountryCode',
    fieldType: 'Select',
    groupName: 'LeadBasicInfo',
  },

  // ==================== 线索信息 LeadInfo ====================
  {
    displayName: '线索阶段',
    fieldName: 'LeadStage',
    fieldType: 'Select',
    groupName: 'LeadInfo',
    options: [
      { label: 'TQL', value: '3' },
      { label: 'MQL', value: '1' },
      { label: 'SQL', value: '2' },
      { label: 'Opportunity', value: '4' },
      { label: '原始线索', value: '5' },
    ],
  },
  {
    displayName: '线索状态',
    fieldName: 'LeadStatus',
    fieldType: 'Select',
    groupName: 'LeadInfo',
    options: [
      { label: '培育中', value: 'Nuturing' },
      { label: '待接收', value: 'Pending' },
      { label: '已接收', value: 'Qualified' },
      { label: '已拒收', value: 'Rejected' },
      { label: '已退回', value: 'Returned' },
    ],
  },
  {
    displayName: 'SDR',
    fieldName: 'LeadOwner',
    fieldType: 'Select',
    groupName: 'LeadInfo',
  },
  {
    displayName: '销售负责人',
    fieldName: 'LeadSalesOwner',
    fieldType: 'Select',
    groupName: 'LeadInfo',
  },
  {
    displayName: '成为线索时间',
    fieldName: 'LeadCreatedTime',
    fieldType: 'DateTime',
    groupName: 'LeadInfo',
  },
  {
    displayName: '最近分派时间',
    fieldName: 'LastAssignedTime',
    fieldType: 'DateTime',
    groupName: 'LeadInfo',
  },
  {
    displayName: '退回原因',
    fieldName: 'ReturnReason',
    fieldType: 'Select',
    groupName: 'LeadInfo',
    options: [
      { label: '联系不上', value: 'CanNotBeReached' },
      { label: '场景不匹配', value: 'Unmatched' },
      { label: '预算不足', value: 'NoBudget' },
    ],
  },
  {
    displayName: '拒收原因',
    fieldName: 'RejectReason',
    fieldType: 'Select',
    groupName: 'LeadInfo',
    options: [
      { label: '联系不上', value: 'CanNotBeReached' },
      { label: '场景不匹配', value: 'Unmatched' },
      { label: '预算不足', value: 'NoBudget' },
    ],
  },

  // ==================== 行为分析 ActivitiesAnalytics ====================
  {
    displayName: '初始一级来源',
    fieldName: 'OriginalSource',
    fieldType: 'Select',
    groupName: 'ActivitiesAnalytics',
  },
  {
    displayName: '初始二级来源',
    fieldName: 'OriginalSubSource',
    fieldType: 'Select',
    groupName: 'ActivitiesAnalytics',
  },

  // ==================== 系统字段 SystemFields ====================
  {
    displayName: '创建时间',
    fieldName: 'CreatedTime',
    fieldType: 'DateTime',
    groupName: 'SystemFields',
  },
]

// 按分组组织字段
export const BUILT_IN_FIELDS_BY_GROUP = FIELD_GROUPS.reduce((acc, group) => {
  acc[group.name] = BUILT_IN_FIELDS.filter(f => f.groupName === group.name)
  return acc
}, {} as Record<string, BuiltInField[]>)

// 内置字段名称到字段定义的映射（用于快速查找）
export const BUILT_IN_FIELDS_MAP = BUILT_IN_FIELDS.reduce((acc, field) => {
  acc[field.fieldName] = field
  // 同时按显示名称建立索引
  acc[`_${field.displayName}`] = field
  return acc
}, {} as Record<string, BuiltInField>)

// 匹配函数：尝试将源字段名匹配到内置字段
export function matchBuiltInField(sourceFieldName: string): BuiltInField | null {
  const normalized = sourceFieldName.trim().toLowerCase()

  // 1. 精确匹配字段名称（英文）
  const byFieldName = BUILT_IN_FIELDS.find(f => 
    f.fieldName.toLowerCase() === normalized
  )
  if (byFieldName) return byFieldName

  // 2. 精确匹配显示名称（中文）
  const byDisplayName = BUILT_IN_FIELDS.find(f => 
    f.displayName.toLowerCase() === normalized
  )
  if (byDisplayName) return byDisplayName

  // 3. 包含匹配（中文）—— 双向检查
  const byContainsCN = BUILT_IN_FIELDS.find(f => 
    normalized.includes(f.displayName.toLowerCase()) || 
    f.displayName.toLowerCase().includes(normalized)
  )
  if (byContainsCN) return byContainsCN

  // 4. 模糊匹配（常见关键词）—— 按优先级排列，更具体的模式优先
  // 注意：如果源字段名同时命中了通用模式和更具体的子关键词，
  //       这里不做拦截（由 handleAutoMatchBuiltIn 的 usedFieldIds 去重处理）
  const fuzzyPatterns: Array<[string[], BuiltInField]> = [
    [['姓名', '名称', '名字', 'name'], BUILT_IN_FIELDS_MAP['FullName']],
    [['手机', '电话', 'mobile', 'phone'], BUILT_IN_FIELDS_MAP['MobilePhone']],
    [['邮箱', '邮件', 'email'], BUILT_IN_FIELDS_MAP['Email']],
    [['公司', '企业', 'company'], BUILT_IN_FIELDS_MAP['Company']],
    [['地区', '地址', '区域', 'address'], BUILT_IN_FIELDS_MAP['Address']],
    ['street', '街道', '详细'].some(k => normalized.includes(k)) ? ['street', BUILT_IN_FIELDS_MAP['Street']] : ['', null] as never,
    [['性别', 'gender'], BUILT_IN_FIELDS_MAP['Gender']],
    // 行业类特殊处理：纯"行业"才匹配 Industry，带 sub/middle/small 等子关键词的不匹配（避免重复）
    ...(normalized === '行业' || normalized === 'industry' || (!normalized.includes('sub') && !normalized.includes('middle') && !normalized.includes('small') && !normalized.includes('category') && !normalized.includes('_') && /行业|industry/.test(normalized)))
      ? [['行业', 'industry'], BUILT_IN_FIELDS_MAP['Industry']]
      : ([] as never),
    [['职位', '职务', 'title'], BUILT_IN_FIELDS_MAP['JobTitle']],
    [['规模', 'scale'], BUILT_IN_FIELDS_MAP['EnterpriseScale']],
  ]

  for (const [keywords, field] of fuzzyPatterns) {
    if (!field) continue
    if (Array.isArray(keywords) && keywords.some(k => normalized.includes(k.toLowerCase()))) {
      return field
    }
  }

  return null
}

/**
 * 获取匹配的精确度分数（用于智能匹配时排序/去重参考）
 * 分数越高说明匹配越精确，应该优先分配
 */
export function getMatchScore(sourceFieldName: string, field: BuiltInField): number {
  const normalized = sourceFieldName.trim().toLowerCase()
  let score = 0

  // 精确匹配得分最高
  if (normalized === field.fieldName.toLowerCase()) score += 100
  else if (normalized === field.displayName.toLowerCase()) score += 90
  // 完全包含显示名
  else if (normalized.includes(field.displayName.toLowerCase())) score += 70
  else if (field.displayName.toLowerCase().includes(normalized)) score += 60
  // 模糊关键词匹配
  else score += 30

  // 源字段名越短越精确（"行业" 比 "industry_subcategory" 更像是在直接描述这个行业字段）
  score -= Math.min(normalized.length * 0.5, 20)

  return score
}

// 获取字段类型对应的中文名称
export function getFieldTypeLabel(fieldType: FieldType): string {
  return FIELD_TYPE_LABELS[fieldType] || fieldType
}
