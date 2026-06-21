/**
 * Agnes AI Service - 封装 Agnes AI API 调用
 * 用于辅助验证字段类型（如公司名称识别）
 */

const API_BASE_URL = process.env.AGNES_AI_API_URL || 'https://apihub.agnes-ai.com/v1'
const API_KEY = process.env.AGNES_AI_API_KEY || ''
const DEFAULT_MODEL = process.env.AGNES_AI_MODEL || 'agnes-2.0-flash'

interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string
    }
  }>
  error?: string | Record<string, unknown>
}

/**
 * 调用 Agnes AI API 获取模型响应
 * 不设置硬性超时：大数据分析可能需要较长时间
 */
async function callAgnesAI(messages: ChatMessage[], timeoutMs = 120000): Promise<string> {
  if (!API_KEY) {
    console.log('[WARN] AGNES_AI_API_KEY not configured, skipping AI verification')
    return ''
  }

  try {
    // 默认 120 秒超时，足够处理大量数据
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

    const response = await fetch(`${API_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${API_KEY}`
      },
      body: JSON.stringify({
        model: DEFAULT_MODEL,
        messages,
        temperature: 0.3,
        max_tokens: 4000
      }),
      signal: controller.signal
    })

    clearTimeout(timeoutId)

    if (!response.ok) {
      const errorText = await response.text().catch(() => '')
      console.error(`[AI] API error: ${response.status} ${errorText.slice(0, 200)}`)
      return ''
    }

    const data = (await response.json()) as ChatCompletionResponse
    const content = data?.choices?.[0]?.message?.content || ''
    return content.trim()
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      console.log('[AI] API call timeout (120s)')
    } else {
      console.error('[AI] API call failed:', error instanceof Error ? error.message : String(error))
    }
    return ''
  }
}

/**
 * 验证值是否为公司/机构名称
 * 返回一个 0-1 之间的置信度分数：
 *   - 1.0：确定是公司/机构
 *   - 0.0：确定不是公司/机构
 *   - 0.5：不确定
 */
export async function verifyCompanyName(value: string): Promise<{ isCompany: boolean; confidence: number; reasoning: string }> {
  const cleanedValue = value?.trim()
  if (!cleanedValue) {
    return { isCompany: false, confidence: 0, reasoning: '空值' }
  }

  // 启发式快速判断：如果是 UUID/纯数字/非常短的字符串，直接跳过 AI
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanedValue)) {
    return { isCompany: false, confidence: 0, reasoning: 'UUID' }
  }
  if (/^\d+$/.test(cleanedValue)) {
    return { isCompany: false, confidence: 0, reasoning: '纯数字' }
  }
  if (cleanedValue.length < 2) {
    return { isCompany: false, confidence: 0, reasoning: '太短' }
  }

  // 启发式关键词预判断：如果值包含明显的公司/机构关键词，直接判定为公司
  const companyKeywords = [
    '有限公司', '股份有限公司', '有限责任', '集团', '总公司', '分公司',
    '医院', '卫生院', '诊所', '门诊部', '医', '疗',
    '学校', '学院', '大学', '中学', '小学',
    '局', '委员会', '办公室', '中心', '处', '科',
    '协会', '学会', '研究会', '商会', '联合会',
    '银行', '保险', '证券', '基金', '信托',
    '厂', '矿', '社', '队', '所', '站',
    'Provider', 'Hospital', 'Clinic', 'School', 'University', 'College',
    'Corp', 'Inc', 'Ltd', 'Company', 'Group', 'Enterprise',
  ]
  if (companyKeywords.some(kw => cleanedValue.includes(kw))) {
    return { isCompany: true, confidence: 0.9, reasoning: '关键词命中' }
  }

  // AI 验证
  const prompt =
    `请判断以下文本是否是一个公司、机构、企业、医院、学校或其他组织的名称。\n\n` +
    `文本: "${cleanedValue}"\n\n` +
    `请只回答一个数字：1 表示是公司/机构名称，0 表示不是。`

  const result = await callAgnesAI([
    {
      role: 'system',
      content: '你是一个文本分类助手。请只回答数字 0 或 1，不要回答任何其他内容。\n判断规则：\n- 回答 1：文本是公司、企业、机构、医院、学校、政府部门、事业单位、社会团体等任何组织/实体的名称\n- 回答 0：文本是个人姓名、地址、普通描述性文字、编码、数字、空值等\n\n注意：医院名称、集团名称、单位名称都属于"1"的范畴。'
    },
    {
      role: 'user',
      content: prompt
    }
  ])

  if (!result) {
    return { isCompany: false, confidence: 0, reasoning: 'AI 无响应' }
  }

  // 提取数字
  const match = result.match(/[01]/)
  if (match) {
    const isCompany = match[0] === '1'
    return { isCompany, confidence: isCompany ? 0.85 : 0.15, reasoning: isCompany ? 'AI 识别为公司/机构' : 'AI 识别为非公司/机构' }
  }

  // 模糊匹配
  const lower = result.toLowerCase()
  if (lower.includes('是') || lower.includes('yes') || lower.includes('true')) {
    return { isCompany: true, confidence: 0.8, reasoning: 'AI 识别为公司/机构' }
  }
  if (lower.includes('不是') || lower.includes('否') || lower.includes('no') || lower.includes('false')) {
    return { isCompany: false, confidence: 0.2, reasoning: 'AI 识别为非公司/机构' }
  }

  return { isCompany: false, confidence: 0.5, reasoning: `AI 回复: ${result.slice(0, 50)}` }
}

/**
 * 批量验证多个值中公司名称的比例
 * 返回是公司名称的比例（0-1）以及综合评分
 */
export async function verifyCompanyNameBatch(values: string[], maxSample = 10): Promise<{
  isCompany: boolean
  ratio: number
  verifiedCount: number
  totalCount: number
  details: Array<{ value: string; isCompany: boolean }>
}> {
  const validValues = values.filter((v) => v && v.trim())
  if (validValues.length === 0) {
    return { isCompany: false, ratio: 0, verifiedCount: 0, totalCount: 0, details: [] }
  }

  // 采样：取前 N 个唯一值验证
  const uniqueValues = [...new Set(validValues)].slice(0, maxSample)
  const details: Array<{ value: string; isCompany: boolean }> = []

  // 并发调用 AI（限制并发数为 3）
  const concurrency = Math.min(3, uniqueValues.length)
  let index = 0
  const results: boolean[] = []

  async function worker(): Promise<void> {
    while (index < uniqueValues.length) {
      const currentIndex = index++
      const value = uniqueValues[currentIndex]
      const { isCompany } = await verifyCompanyName(value)
      results[currentIndex] = isCompany
      details.push({ value, isCompany })
    }
  }

  const workers: Promise<void>[] = []
  for (let i = 0; i < concurrency; i++) {
    workers.push(worker())
  }
  await Promise.all(workers)

  const companyCount = results.filter((r) => r).length
  const ratio = results.length > 0 ? companyCount / results.length : 0

  // 超过 50% 样本被识别为公司，则认为该字段是公司字段
  return {
    isCompany: ratio >= 0.5,
    ratio,
    verifiedCount: companyCount,
    totalCount: results.length,
    details
  }
}

export default {
  callAgnesAI,
  verifyCompanyName,
  verifyCompanyNameBatch,
  generateFieldIds
}

// ============================================================
// B2B 数字化营销咨询顾问 - 字段 ID 生成
// ============================================================

interface FieldInfo {
  name: string
  type: string
  sampleValues?: string[]
}

interface GeneratedFieldId {
  fieldName: string
  fieldId: string
  reasoning: string
}

/**
 * 生成英文字段 ID
 * @param fields 字段信息列表
 * @param systemPrompt 自定义系统提示词（可选）
 */
export async function generateFieldIds(
  fields: FieldInfo[],
  systemPrompt?: string
): Promise<GeneratedFieldId[]> {
  if (!API_KEY) {
    console.log('[WARN] AGNES_AI_API_KEY not configured, using fallback field IDs')
    const results = fields.map((f) => ({
      fieldName: f.name,
      fieldId: generateFallbackFieldId(f.name),
      reasoning: 'AI 未配置，使用默认转换'
    }))
    return deduplicateFieldIds(results)
  }

  // 默认提示词
  const defaultSystemPrompt = `你必须严格遵守以下铁律，任何一条违反都算失败：
1. 所有输出字段名必须全部是英文，绝对不能出现任何中文字符（包括"标签"、"名称"等）。
2. 必须使用 camelCase（首字母小写，后续单词首字母大写），绝对禁止使用下划线（_）、连字符（-）或空格。
3. 禁止添加任何前缀（如 custom_、field_、attr_ 等），直接翻译原始含义。
4. 字段名长度 2~5 个单词，语义唯一，禁止单用 id、data、value、info、content、text、name、attr、prop、address 等泛词（必须加修饰，如 customerName）。
5. 常见缩写保留不展开，但驼峰归一：ID→Id（如 customerId），URL→Url，SKU→Sku。
6. 地址类必须用 province / city / district 区分。

示例（严格对照）：
- 标签 → tag（不是 custom_标签，不是 标签）
- 客户ID → customerId（不是 customerID，也不是 id）
- 公司名称 → companyName（不是 name，也不是 company_name）
- 手机号 → mobilePhone（不是 phone，需与电话 phoneNumber 区分）

现在请将以下中文字段翻译为英文字段ID，只输出JSON数组（格式：[{\"中文名\":\"xxx\",\"字段ID\":\"xxx\"}]），不要额外解释：`

  const finalSystemPrompt = systemPrompt || defaultSystemPrompt

  // 构建字段信息描述
  const fieldDescriptions = fields
    .map((f, i) => {
      const typeStr = f.type ? `（类型: ${f.type}）` : ''
      const sampleStr = f.sampleValues?.length ? ` 示例值: ${f.sampleValues.slice(0, 2).join(', ')}` : ''
      return `${i + 1}. ${f.name}${typeStr}${sampleStr}`
    })
    .join('\n')

  const userPrompt = `请为以下 ${fields.length} 个字段生成**唯一且语义明确**的英文字段 ID：

${fieldDescriptions}

⚠️ 极其重要的规则（必须严格遵守，逐一检查）：
1. 所有 ${fields.length} 个 fieldId 必须**完全不同**，一个都不能重复！生成完后必须逐行对比检查
2. 如果多个字段含义相近（如"手机号"和"电话号码"、"公司名"和"企业名称"），必须用不同的词根区分：
   例：phoneNumber / telNumber、companyName / enterpriseName、oldCustomerId / customerId
3. 禁止使用以下通用词：id、field、data、value、item、info、content、name、text、type、status、address、fullName（这些词无法表达业务含义）
4. 对于地址类字段（省/市/区），必须用 province / city / district 区分，绝不能用同一个词！
5. 每个 ID 不超过 4 个单词
6. ⚠️ 字段 ID 必须**全部使用英文字母**（a-z, A-Z）和下划线（_），**绝对禁止包含任何中文字符**！

⚠️ 自检：生成完毕后，请确认你的输出列表中没有任何两个 fieldId 相同（大小写忽略），且没有任何中文或非英文字符。如果发现问题，立即修正后再输出。

请以 JSON 数组格式返回，格式如下：
[
  {"fieldName": "原始字段名", "fieldId": "generatedFieldId", "reasoning": "命名理由"}
]`

  console.log(`[AI] Calling Agnes AI for ${fields.length} fields...`)
  const result = await callAgnesAI(
    [
      { role: 'system', content: finalSystemPrompt },
      { role: 'user', content: userPrompt }
    ],
    120000 // 120秒超时
  )
  console.log(`[AI] Agnes AI returned, result length: ${result.length}`)

  if (!result) {
    console.log('[AI] Field ID generation failed, using fallback')
    const results = fields.map((f) => ({
      fieldName: f.name,
      fieldId: generateFallbackFieldId(f.name),
      reasoning: 'AI 生成失败，使用默认转换'
    }))
    return deduplicateFieldIds(results)
  }

  try {
    // 尝试解析 JSON —— 按索引严格一一对应，避免模糊匹配导致错位
    const jsonMatch = result.match(/\[[\s\S]*\]/)
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as GeneratedFieldId[]

      // 按索引逐一映射：第 i 个输入字段 ↔ 第 i 个 AI 结果
      // 即使 AI 返回的 fieldName 不准确也不会错位
      const rawResults = fields.map((f, i) => {
        const generated = parsed[i]

        if (generated && generated.fieldId) {
          return {
            fieldName: f.name,  // 始终使用原始字段名，不使用 AI 返回的 fieldName
            fieldId: normalizeFieldId(generated.fieldId),
            reasoning: generated.reasoning || 'AI 生成'
          }
        }

        // AI 没有为该位置返回有效结果，使用 fallback
        return {
          fieldName: f.name,
          fieldId: generateFallbackFieldId(f.name),
          reasoning: 'AI 未返回有效结果，使用默认转换'
        }
      })

      console.log('[AI] Raw field IDs (before dedup):', rawResults.map(r => `${r.fieldName}→${r.fieldId}`).join(', '))
      const deduped = deduplicateFieldIds(rawResults)
      console.log('[AI] Deduplicated field IDs:', deduped.map(r => `${r.fieldName}→${r.fieldId}`).join(', '))
      return deduped
    }
  } catch (e) {
    console.error('[AI] Failed to parse field ID response:', e)
  }

  // 解析失败，使用 fallback
  const fallbackResults = fields.map((f) => ({
    fieldName: f.name,
    fieldId: generateFallbackFieldId(f.name),
    reasoning: 'JSON 解析失败，使用默认转换'
  }))
  return deduplicateFieldIds(fallbackResults)
}

/**
 * 生成 fallback 字段 ID（当 AI 不可用时）
 * 策略：使用中英文关键词映射表，生成真正有意义的英文 camelCase 命名
 * 绝对不返回 "field"、"data" 等无意义通用词作为前缀
 */
function generateFallbackFieldId(chineseName: string): string {
  // 中文到英文关键词映射（按关键词长度降序排列，更长更具体的放前面避免误匹配）
  const commonMappings: Record<string, string> = {
    // ==== 复合词优先（更长更具体的匹配在前面）====
    '电子邮箱': 'emailAddress', '手机号': 'mobilePhoneNumber', '座机号': 'landlineNumber',
    '电话号码': 'phoneNumber', '手机号码': 'mobilePhone',
    '生日': 'birthday', '出生日期': 'birthDate', '身份证号': 'idCardNumber',
    '身份证号码': 'idCardNumber', '动态分组': 'dynamicGroup', '静态分组': 'staticGroup',
    '隐私条款': 'privacyPolicyAgreement',
    '企业名称': 'enterpriseName', '公司名称': 'companyName',
    '客户名称': 'customerName', '联系人姓名': 'contactName',
    '销售负责人': 'salesOwner', '市场负责人': 'marketingOwner',
    '区域省': 'province', '区域市': 'city', '区域区': 'district',
    '区域县': 'county', '区域镇': 'town',
    '创建时间': 'createdAt', '更新时间': 'updatedAt', '注册时间': 'registeredAt',
    '修改时间': 'modifiedAt', '删除时间': 'deletedAt', '上传时间': 'uploadedAt',
    '首次接收时间': 'firstQualifiedTime', '最近接收时间': 'lastQualifiedTime',
    '首次拒收时间': 'firstRejectedTime', '最近拒收时间': 'lastRejectedTime',
    '首次跟进时间': 'firstFollowTime', '最近跟进时间': 'lastFollowTime',
    '首次跟进人': 'firstFollowedBy', '最近跟进人': 'lastFollowedBy',
    '首次变更销售归属人时间': 'firstAssignedSalesOwnerTime',
    '最近变更销售归属人时间': 'latestAssignedSalesOwnerTime',
    '首次变更销售归属人用户': 'firstAssignedSalesOwnerUser',
    '最近变更销售归属人用户': 'latestAssignedSalesOwnerUser',
    '归属人角色': 'ownerRole', '销售归属人角色': 'salesOwnerRole',
    '成为线索时间': 'leadCreatedTime', '首次分派时间': 'firstAssignedTime',
    '最近分派时间': 'lastAssignedTime', '首次转出时间': 'firstTransferredTime',
    '首次转出时间': 'firstTransferredTime',
    '最近转出时间': 'lastTransferredTime', '转出状态': 'transferStatus',
    '最近转出至': 'transferedTo', '销售负责人': 'salesOwner', '销售归属人': 'salesOwner',
    // ==== 状态类 ====
    '绑定状态': 'bindStatus', '解绑状态': 'unbindStatus', '冻结状态': 'freezeStatus',
    '激活状态': 'activationStatus', '启用状态': 'enableStatus', '禁用状态': 'disableStatus',
    '审核状态': 'reviewStatus', '审批状态': 'approvalStatus', '处理状态': 'processStatus',
    '发送状态': 'sendStatus', '接收状态': 'receiveStatus', '同步状态': 'syncStatus',
    '关注状态': 'followStatus', '订阅状态': 'subscribeStatus', '参与状态': 'participateStatus',
    '报名状态': 'registrationStatus', '签到状态': 'checkinStatus', '出席状态': 'attendanceStatus',
    '阅读状态': 'readStatus', '打开状态': 'openStatus', '点击状态': 'clickStatus',
    '回复状态': 'replyStatus', '支付状态': 'paymentStatus', '退款状态': 'refundStatus',
    '成交状态': 'dealStatus', '转化状态': 'conversionStatus', '退回状态': 'returnStatus',
    '分配状态': 'assignmentStatus', '归属状态': 'ownershipStatus', '有效状态': 'validStatus',
    '完成状态': 'completionStatus', '确认状态': 'confirmationStatus', '验证状态': 'verificationStatus',
    '认证状态': 'authStatus', '授权状态': 'authorizationStatus', '锁定状态': 'lockStatus',
    '关闭状态': 'closeStatus', '删除状态': 'deletionStatus', '归档状态': 'archiveStatus',
    '发布状态': 'publishStatus', '上架状态': 'listingStatus', '下架状态': 'delistingStatus',
    // ==== 数值统计类 ====
    '阅读完成率': 'readCompletionRate', '总阅读次数': 'totalReadCount',
    '打开次数': 'openCount', '点击次数': 'clickCount', '转发次数': 'forwardCount',
    '分享次数': 'shareCount', '点赞次数': 'likeCount', '评论次数': 'commentCount',
    '浏览量': 'pageView', '访问次数': 'visitCount', '曝光量': 'impressionCount',
    // ==== 时间类补充 ====
    '注册时间': 'registeredAt', '注册日期': 'registeredDate',
    '生效时间': 'effectiveTime', '失效时间': 'expiryTime', '到期时间': 'expirationDate',
    '签约时间': 'contractSignedAt', '续约时间': 'renewalAt', '解约时间': 'terminationAt',
    '跟进时间': 'followUpAt', '联系时间': 'contactedAt', '最后活跃时间': 'lastActiveAt',
    '首次打开时间': 'firstOpenedAt', '最近打开时间': 'lastOpenedAt',
    '首次点击时间': 'firstClickedAt', '最近点击时间': 'lastClickedAt',
    '导入时间': 'importedAt', '导出时间': 'exportedAt', '同步时间': 'syncedAt',
    '发布时间': 'publishedAt', '更新时间': 'updatedAt', '创建时间': 'createdAt',
    // ==== 标识类 ====
    '客户ID': 'customerId', '线索ID': 'leadId', '联系人ID': 'contactId',
    '公司ID': 'companyId', '企业ID': 'enterpriseId', '产品ID': 'productId',
    '订单ID': 'orderId', '合同ID': 'contractId', '活动ID': 'campaignId',
    '旧客户ID': 'oldCustomerId', '原始ID': 'originalId', '外部ID': 'externalId',
    '来源ID': 'sourceId', '主键ID': 'primaryKey', '记录ID': 'recordId',
    // ==== 其他常见B2B字段 ====
    '实施起飞': 'implementationLift', '脉络': 'contextThread',
    '客户匹配': 'customerMatch', '线索匹配': 'leadMatch',
    '线索状态': 'leadStatus', '线索阶段': 'leadStage',
    '退回原因': 'returnReason', '退回备注': 'returnDetails',
    '拒收原因': 'rejectReason', '拒收备注': 'rejectDetails',
    '初始一级来源': 'originalSource', '初始二级来源': 'originalSubSource',
    '曾用名': 'previousName', '主院名称': 'mainHospitalName',
    '心血管top 100': 'cardiovascularTop100', '心血管Top100': 'cardiovascularTop100',
    '医院名称': 'hospitalName', '医疗机构': 'medicalInstitution',
    '主院': 'mainHospital', '分院': 'branchHospital',
    // ==== 通用双字词 ====
    '英文': 'english', '中文': 'chinese',
    '公司': 'company', '企业': 'enterprise', '单位': 'organization', '机构': 'organization',
    '客户': 'customer', '供应商': 'supplier', '厂商': 'vendor', '厂家': 'manufacturer',
    '全称': 'fullName', '简称': 'shortName', '姓名': 'fullName', '名称': 'name',
    '邮箱': 'email', '邮件': 'email', '电话': 'phone', '手机': 'mobile',
    '地址': 'address', '城市': 'city', '省份': 'province', '地区': 'region',
    '国家': 'country', '国别': 'country', '邮编': 'zipCode', '邮政编码': 'postalCode',
    '身份证': 'idCardNumber', '证件': 'certificateNumber', '证件号': 'certificateNumber',
    '日期': 'date', '时间': 'time', '年份': 'year', '月份': 'month',
    '状态': 'status', '类型': 'type', '等级': 'level', '评分': 'score',
    '金额': 'amount', '数量': 'quantity', '总额': 'totalAmount', '收入': 'revenue',
    '编号': 'code', '编码': 'code', '标识': 'identifier', '序号': 'serialNumber',
    '性别': 'gender', '年龄': 'age',
    '备注': 'remark', '说明': 'description', '描述': 'description',
    '备注信息': 'remarkInfo', '备注说明': 'remarkDescription',
    '网址': 'website', '链接': 'url', '来源': 'source', '渠道': 'channel',
    '标签': 'tag', '部门': 'department', '职位': 'jobTitle', '职务': 'jobTitle',
    '行业': 'industry', '规模': 'enterpriseScale', '员工数': 'employeeCount',
    '联系人': 'contactPerson', '主联系人': 'primaryContact',
    '传真': 'fax', '微信': 'wechat', 'QQ': 'qq', '微信账号': 'wechatAccount',
    '隐私': 'privacyPolicy', '隐私条款': 'privacyPolicyAgreement',
    '国家代码': 'countryCode', '国家编码': 'countryCode', '国家号': 'countryCode',
    '关联公司': 'relatedCompany', '关联机构': 'relatedOrganization',
    '所在地区': 'region', '所在省市': 'provinceCity',
    // ==== 单字词（放在最后，防止覆盖前面的复合词）====
    '名': 'name', '新': 'new', '旧': 'old', '主': 'primary', '次': 'secondary',
    '省': 'province', '市': 'city', '区': 'district', '县': 'county',
    '街': 'street', '路': 'road', '号': 'number', '楼': 'building',
  }

  let result = chineseName.trim()

  // 第一步：按关键词长度从长到短进行替换，确保复合词优先被匹配
  const sortedEntries = Object.entries(commonMappings).sort(
    (a, b) => b[0].length - a[0].length
  )
  sortedEntries.forEach(([key, value]) => {
    result = result.replace(new RegExp(key, 'gi'), ' ' + value + ' ')
  })

  // 移除非字母数字字符，提取所有英文单词
  const words = result.split(/[^a-zA-Z0-9]+/).filter(
    (w) => w && w.length > 0 && /^[a-zA-Z0-9]/.test(w)
  )

  if (words.length === 0) {
    // 如果中文映射没有成功，使用中文的首字母作拼音前缀的缩写方式
    const cleanName = chineseName.trim().replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '')
    // 用中文首字作简单编码，例如 "备注" → remark，这里用哈希后加固定业务前缀
    if (!cleanName) {
      return 'customUnknown'
    }
    // 取前4个中文字符的Unicode作简短编码
    const charCodes = cleanName.slice(0, 4).split('').map(ch => ch.charCodeAt(0).toString(36)).join('')
    return 'custom_' + charCodes
  }

  // 转换为 camelCase：第一个词小写，后续词首字母大写
  const camelCase = words
    .map((word, i) => {
      const lower = word.toLowerCase()
      if (i === 0) {
        return lower.charAt(0).toLowerCase() + lower.slice(1)
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
    .join('')

  // 最终兜底：如果仍然是无意义的通用词，加上业务前缀
  const genericWords = new Set([
    'field', 'data', 'value', 'item', 'info', 'text', 'name', 'content',
    'type', 'status', 'code', 'number', 'id'
  ])

  if (!camelCase || camelCase.length < 2 || genericWords.has(camelCase.toLowerCase())) {
    const cleanName = chineseName.trim().replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '')
    const charCodes = cleanName.slice(0, 4).split('').map(ch => ch.charCodeAt(0).toString(36)).join('')
    return 'custom_' + charCodes
  }

  return camelCase
}

/**
 * 规范化字段 ID
 */
function normalizeFieldId(id: string): string {
  // 移除非字母数字字符，转为 camelCase
  const words = id.split(/[^a-zA-Z0-9]+/).filter(Boolean)
  if (words.length === 0) return 'field'

  return words
    .map((word, i) => {
      if (i === 0) return word.charAt(0).toLowerCase() + word.slice(1).toLowerCase()
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
    })
    .join('')
}

/**
 * 无意义通用词列表 —— 如果 AI 返回了这些词，需要用 fallback 重生成
 */
const GENERIC_FIELD_IDS = new Set([
  'field', 'data', 'value', 'item', 'info', 'col', 'column',
  'attr', 'attribute', 'prop', 'property',
  // 补充更多常见无意义词
  'text', 'content', 'name', 'type', 'status', 'result',
  'input', 'output', 'param', 'setting', 'config', 'detail',
  // 极短通用词（几乎不含业务含义）
  'id', 'no', 'key', 'tag', 'url',
  // 过于宽泛的词
  'address', 'fullname', 'username', 'description', 'number', 'code',
  // AI 容易生成的无意义合成词（如把"创建时间"直接拼成 createtime）
  'createtime', 'createdate', 'update time', 'updatetime',
  'idstring', 'idstr', 'fieldname', 'fieldid',
  'datevalue', 'timevalue', 'namevalue',
])

/**
 * 去重 + 清洗字段 ID：
 * 1. 替换无意义的通用词为基于中文 fallback 的语义化 ID
 * 2. 多轮去重，保证绝对唯一
 * 3. 第1轮：检测通用词 + fallback；第2轮：重复检测 + 语义化备选；第3轮：绝对兜底
 */
function deduplicateFieldIds(results: GeneratedFieldId[]): GeneratedFieldId[] {
  // ── 第1轮：通用词检测 + 规范化 ──
  const round1 = results.map((item) => {
    let id = item.fieldId || ''

    // 规范化为 camelCase
    id = normalizeFieldId(id)

    // 如果是无意义的通用词或空值，用中文原始名重新生成
    if (GENERIC_FIELD_IDS.has(id.toLowerCase()) || !id || id.length < 3) {
      id = generateFallbackFieldId(item.fieldName)
      // fallback 也失败了，用 custom_ 前缀兜底
      if (GENERIC_FIELD_IDS.has(id.toLowerCase()) || id.length < 3) {
        id = 'custom_' + item.fieldName.replace(/[^a-zA-Z0-9\u4e00-\u9fff]/g, '').substring(0, 30)
      }
    }

    return { ...item, fieldId: id }
  })

  // ── 第2轮：去重 + 语义化备选 ──
  const usedIds = new Set<string>() // 小写，大小写不敏感
  const round2: GeneratedFieldId[] = []

  for (const item of round1) {
    let id = item.fieldId
    const lowerId = id.toLowerCase()

    if (usedIds.has(lowerId)) {
      // ⚠️ 已存在重复！尝试用中文名重新生成更有区分度的备选 ID
      // 优先用 generateFallbackFieldId（它能识别中文映射）
      let altId = generateFallbackFieldId(item.fieldName)
      altId = normalizeFieldId(altId)
      const altLower = altId.toLowerCase()

      if (!usedIds.has(altLower) && altId.length >= 3 && !GENERIC_FIELD_IDS.has(altLower)) {
        // 备选 ID 可用 → 使用它
        id = altId
      } else {
        // 备选也不可用，从原始中文名中提取关键词作为后缀
        // 例如 "区域省" → address_province, "区域市" → address_city
        const keyword = extractKeywordFromChinese(item.fieldName)
        let suffixedId = id
        if (keyword && keyword.length >= 2) {
          suffixedId = `${id}_${keyword}`
        }
        const suffixedLower = suffixedId.toLowerCase()
        if (!usedIds.has(suffixedLower) && suffixedId !== id && !GENERIC_FIELD_IDS.has(suffixedLower)) {
          id = suffixedId
        } else {
          // 最后兜底：数字后缀
          let counter = 2
          while (usedIds.has(`${id}_${counter}`.toLowerCase())) {
            counter++
          }
          id = `${id}_${counter}`
        }
      }
    }

    usedIds.add(id.toLowerCase())
    round2.push({ ...item, fieldId: id })
  }

  // ── 第3轮：绝对兜底 —— 再次检查，确保万无一失 ──
  const finalUsedIds = new Set<string>()
  return round2.map((item) => {
    let id = item.fieldId
    const lowerId = id.toLowerCase()

    if (finalUsedIds.has(lowerId)) {
      // 这是理论上不应该出现的情况，但做绝对兜底
      let counter = 2
      while (finalUsedIds.has(`${id}_${counter}`.toLowerCase())) {
        counter++
      }
      id = `${id}_${counter}`
    }

    finalUsedIds.add(id.toLowerCase())
    return { ...item, fieldId: id }
  })
}

/**
 * 从中文字段名中提取有区分度的英文关键词
 * 例如：区域省 → province，区域市 → city，英文名称 → englishName
 */
function extractKeywordFromChinese(chineseName: string): string {
  // 优先级从高到低的映射表（更具体的关键词放前面）
  const keywordMap: Record<string, string> = {
    '省': 'province', '市': 'city', '区': 'district',
    '县': 'county', '镇': 'town', '村': 'village',
    '英文': 'english', '中文': 'chinese', '主院': 'main',
    '新': 'new', '旧': 'old', '原': 'original', '修改': 'modified',
    '个人': 'personal', '公司': 'corporate', '企业': 'corporate',
    '主联系人': 'primaryContact', '次要': 'secondary',
    '手机': 'mobile', '座机': 'landline', '电话': 'phone',
    '家庭': 'home', '办公': 'office',
    '主': 'primary', '备用': 'backup', '临时': 'temp',
    '开始': 'start', '结束': 'end', '创建': 'created', '更新': 'updated',
    '首次': 'first', '最近': 'last', '最新': 'latest',
    '来源': 'source', '渠道': 'channel', '目标': 'target',
    '推广': 'promotion', '活动': 'campaign',
    '负责人': 'owner', '归属': 'assignment',
    '发票': 'invoice', '收货': 'shipping', '账单': 'billing',
    '备注': 'remark', '详细': 'detail', '简要': 'summary',
  }

  // 按关键词长度降序匹配，优先匹配更具体的关键词
  const entries = Object.entries(keywordMap).sort((a, b) => b[0].length - a[0].length)
  for (const [cn, en] of entries) {
    if (chineseName.includes(cn)) {
      return en
    }
  }

  // 没匹配到，返回空
  return ''
}
