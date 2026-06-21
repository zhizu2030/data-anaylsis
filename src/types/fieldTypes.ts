// 字段类型 - 与内置字段系统保持一致
export const TARGET_FIELD_TYPES = [
  '单行文本',    // Text
  '多行文本',    // TextArea
  '手机号',      // PhoneNumber
  '邮箱',        // Email
  '公司',        // Company
  '地址',        // Address
  '单选',        // Radio
  '下拉框',      // Select
  '查找',        // Lookup
  '日期及时间',  // DateTime
  '累计汇总',    // RollUpSummary
]

// 字段类型中英文映射
export const FIELD_TYPE_MAPPING: Record<string, string> = {
  // 中文 -> 英文
  '单行文本': 'Text',
  '多行文本': 'TextArea',
  '手机号': 'PhoneNumber',
  '邮箱': 'Email',
  '公司': 'Company',
  '地址': 'Address',
  '单选': 'Radio',
  '下拉框': 'Select',
  '查找': 'Lookup',
  '日期及时间': 'DateTime',
  '累计汇总': 'RollUpSummary',
  // 英文 -> 中文（兼容）
  'Text': '单行文本',
  'TextArea': '多行文本',
  'PhoneNumber': '手机号',
  'Email': '邮箱',
  'Company': '公司',
  'Address': '地址',
  'Radio': '单选',
  'Select': '下拉框',
  'Lookup': '查找',
  'DateTime': '日期及时间',
  'RollUpSummary': '累计汇总',
}

export interface FieldTypeChoice {
  fieldName: string
  targetType: string
}