import { useEffect, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Loader2, Database, BarChart3, Sparkles, ChevronDown, X, Plus, Trash2, Check, AlertCircle, Filter } from 'lucide-react'
import { useStore } from '@/store'
import { analyzeFields, getAnalyzeProgress, cleanupAnalyzeProgress, getFields } from '@/services/api'
import DataTable from '@/components/DataTable'
import FieldCard from '@/components/FieldCard'
import LogList from '@/components/LogList'
import { TARGET_FIELD_TYPES, FieldTypeChoice } from '@/types/fieldTypes'

function formatFileSize(bytes: number): string {
  if (!bytes || bytes < 1024) return (bytes || 0) + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

export default function Analyze() {
  const navigate = useNavigate()
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [analyzeProgress, setAnalyzeProgress] = useState<{
    percent: number
    processedFields: number
    totalFields: number
    currentField: string
    status: string
    elapsedSeconds: number
  } | null>(null)
  const [activeTab, setActiveTab] = useState<'preview' | 'fields'>('fields')
  const [showOptionModal, setShowOptionModal] = useState(false)
  const [modalField, setModalField] = useState<string | null>(null)

  const [optionGroups, setOptionGroups] = useState<{ target: string; sources: string[] }[]>([])
  const [newGroupTarget, setNewGroupTarget] = useState('')
  const [selectedForNewGroup, setSelectedForNewGroup] = useState<Set<string>>(new Set())
  const [showDropdown, setShowDropdown] = useState(false)
  const [editingGroupIndex, setEditingGroupIndex] = useState<number | null>(null)

  // 字段类型筛选（单选模式：null = 全选，其他值 = 只显示该类型）
  const [selectedType, setSelectedType] = useState<string | null>(null)

  const {
    currentFile,
    currentTaskId,
    previewData,
    setPreviewData,
    fieldAnalyses,
    setFieldAnalyses,
    fieldTypeChoices,
    setFieldTypeChoices,
    lastAnalyzedFileId,
    setLastAnalyzedFileId,
    fieldOptionMerges,
    setFieldOptionMerge,
    logs,
    setLogs,
    setError,
    showToast
  } = useStore()

  useEffect(() => {
    if (fieldAnalyses.length > 0 && fieldTypeChoices.length === 0) {
      const initialChoices: FieldTypeChoice[] = fieldAnalyses.map(field => ({
        fieldName: field.name,
        targetType: getDefaultType(field)
      }))
      setFieldTypeChoices(initialChoices)
    }

    // 清理持久化 / getDefaultType 产生的非标准类型（如 '数字'、'单选项' 等）
    // 防止 select 的 value/option 不匹配导致渲染异常
    if (fieldTypeChoices.length > 0) {
      const validTypes = new Set(TARGET_FIELD_TYPES)
      const hasInvalid = fieldTypeChoices.some(c => !validTypes.has(c.targetType))
      if (hasInvalid) {
        const normalized = fieldTypeChoices.map(c => ({
          ...c,
          targetType: validTypes.has(c.targetType) ? c.targetType : '单行文本'
        }))
        setFieldTypeChoices(normalized)
      }
    }
  }, [fieldAnalyses, fieldTypeChoices.length])

  // —— 字段类型筛选（单选）：计算出现的类型 + 过滤后的字段列表 ——
  const { detectedTypes, typeCounts, filteredFieldAnalyses } = useMemo(() => {
    const counts: Record<string, number> = {}
    fieldTypeChoices.forEach(c => {
      counts[c.targetType] = (counts[c.targetType] || 0) + 1
    })
    const types = Object.keys(counts)

    // 以 TARGET_FIELD_TYPES 定义的顺序展示（保持统一的视觉顺序）
    // 只显示有效的字段类型，过滤掉历史遗留的无效类型
    const orderedTypes = TARGET_FIELD_TYPES.filter(t => counts[t] !== undefined)

    // 单选模式：null 或 '' 表示全选
    const filtered = fieldAnalyses.filter(field => {
      const choice = fieldTypeChoices.find(c => c.fieldName === field.name)
      const t = choice?.targetType || '单行文本'
      return selectedType === null || selectedType === '' || selectedType === t
    })

    return {
      detectedTypes: orderedTypes,
      typeCounts: counts,
      filteredFieldAnalyses: filtered
    }
  }, [fieldAnalyses, fieldTypeChoices, selectedType])

  const getDefaultType = (field: typeof fieldAnalyses[0]): string => {
    const name = field.name.toLowerCase()
    const type = field.aiDetectedType.toLowerCase()
    const sampleValues = Array.isArray(field.sampleValues) ? field.sampleValues : []
    const uniqueCount = field.uniqueCount ?? 0
    const totalCount = field.totalCount ?? 0

    // —— 值模式识别（优先级最高，比字段名更准确） ——
    // 日期时间：2023-11-05 13:00:03 / 2023-11-05T13:00:03 / 2023/11/05 13:00:03 / 2020-12-30 16:46:31.0
    const reDateTime = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}[ T]\d{1,2}:\d{2}(:\d{2})?(?:\.\d+)?$/
    // 仅日期：2023-11-05 / 2023/11/05 / 2023-11-5
    const reDateOnly = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/
    // 仅时间：13:00 / 13:00:03 / 13:00:03.500
    const reTimeOnly = /^\d{1,2}:\d{2}(:\d{2})?(?:\.\d+)?$/
    // 中国大陆手机号：1 开头，11 位
    const rePhone = /^1[3-9]\d{9}$/

    // 提取样本中的字符串值
    const stringValues = sampleValues.filter((v): v is string =>
      typeof v === 'string' && v.trim().length > 0
    )

    // 辅助函数：判断字段中匹配某正则的比例是否超过阈值
    const matchRatio = (regex: RegExp, values: string[]): number => {
      if (values.length === 0) return 0
      const matched = values.filter(v => regex.test(v.trim())).length
      return matched / values.length
    }

    // 1. 手机号识别（先判断名字，再用值模式兜底）
    if (name.includes('电话') || name.includes('手机') || name.includes('phone') || name.includes('tel')) {
      return '手机号'
    }
    if (stringValues.length > 0 && matchRatio(rePhone, stringValues) >= 0.5) {
      return '手机号'
    }

    // 2. 日期时间识别（优先级：日期时间 > 纯日期 > 纯时间）
    if (stringValues.length > 0) {
      const ratioDT = matchRatio(reDateTime, stringValues)
      if (ratioDT >= 0.5) return '日期及时间'

      const ratioDate = matchRatio(reDateOnly, stringValues)
      if (ratioDate >= 0.5) return '日期及时间'

      const ratioTime = matchRatio(reTimeOnly, stringValues)
      if (ratioTime >= 0.5) return '日期及时间'
    }

    // —— 字段名强规则（最高优先级，覆盖后续所有公司/类型推断） ——
    // 备注类字段：无论值内容如何，直接定义为多行文本
    if (name.includes('备注') || name.includes('描述') || name.includes('说明') || name.includes('内容') || name.includes('注释')) return '多行文本'

    // —— 字段名特征识别：下拉框/枚举关键词（优先级高于公司判断，避免"医院等级"被误判） ——
    // 如果字段名是枚举/分类类型，且唯一值不超过30个，识别为下拉框
    const dropdownKeywords = ['等级', '级别', '类型', '分类', '状态', '选项', '部门', '岗位', '职称', '性质', '类别',
                              'level', 'grade', 'type', 'category', 'class', 'option', 'status', 'state', 'dept', 'department', 'position', 'role', 'title']
    const isDropdownByName = dropdownKeywords.some(k => name.includes(k))
    if (isDropdownByName && uniqueCount > 0 && uniqueCount <= 30) {
      return '下拉框'
    }
    // 如果字段名是下拉框关键词，但唯一值超过30个 → 强制改为单行文本
    if (isDropdownByName && uniqueCount > 30) {
      return '单行文本'
    }

    // —— 小枚举字段优先判断：唯一值极少 → 直接判定为下拉框，跳过公司判断 ——
    // 避免"DI&IGT"这类只有十几个唯一值的枚举字段被公司关键词误判
    const isSmallEnum = (): boolean => {
      if (uniqueCount === 0) return false
      if (uniqueCount > 30) return false
      if (uniqueCount <= 5) return true
      if (totalCount > 0) {
        const uniquePercentCalc = (uniqueCount / totalCount) * 100
        return uniquePercentCalc < 1 && uniqueCount <= 20
      }
      return false
    }
    if (isSmallEnum()) return '下拉框'

    // —— 公司/机构字段识别 ——
    // 判断规则：
    //   1. 字段值是最可靠的判断依据，优先级最高
    //   2. 字段名作为辅助判断
    //   3. AI验证结果作为参考，不覆盖字段值的明确判断
    //   4. 只有当字段值不明确且AI明确否定时，才判定为非公司
    const isStrongCompanyFieldName = (): boolean => {
      const strongCompanyNames = [
        '公司', '企业', '客户', '单位', '机构', '医院', '组织', '供应商', '厂家', '厂商', '集团',
        '公司名称', '单位名称', '机构名称', '医院名称', '主院名称', '曾用名', '原名',
        'company', 'customer', 'organization', 'org', 'hospital', 'supplier', 'vendor', 'group'
      ]
      const lowerName = name.toLowerCase()
      return strongCompanyNames.some(n => lowerName.includes(n))
    }

    const isWeakCompanyFieldName = (): boolean => {
      const weakCompanyNames = [
        '名称', '名', '院', '中心', '所', '馆', '站', '社', '会', '联盟', '协会', '学会',
        'name', 'center', 'institute', 'college', 'university', 'union', 'association'
      ]
      const lowerName = name.toLowerCase()
      return weakCompanyNames.some(n => lowerName.includes(n))
    }

    // 公司/机构关键词（用于值内容分析）
    const companyNameKeywords = [
      // 中文公司关键词
      // 强公司关键词（明确的公司/机构后缀）
      '有限公司', '股份有限公司', '有限责任公司', '集团有限公司', '控股有限公司', '实业有限公司',
      '投资有限公司', '管理有限公司', '科技有限公司', '技术有限公司', '贸易有限公司',
      '股份公司', '集团公司', '公司', '企业', '集团', '控股', '实业',
      // 医疗机构
      '医院', '卫生院', '诊所', '门诊部', '医疗中心', '妇幼保健院', '疗养院', '康复医院',
      // 政府/公共机构
      '人民政府', '政府', '委员会', '办事处', '局', '厅', '部',
      // 教育机构
      '大学', '学院', '学校', '中学', '小学', '幼儿园', '培训中心',
      // 研究机构
      '研究院', '研究所', '实验室', '中心',
      // 其他机构
      '基金会', '协会', '学会', '联合会', '商会',
      '银行', '保险', '证券', '基金', '信托',
      '集团', '总公司', '分公司', '子公司',
      // 英文公司关键词
      // 公司类型
      'company', 'corporation', 'inc', 'incorporated', 'limited', 'llc', 'ltd',
      // 集团
      'group', 'holding', 'conglomerate',
      // 医疗机构
      'hospital', 'medical', 'health', 'clinic', 'center', 'institute',
      // 教育机构
      'university', 'college', 'school', 'academy',
      // 政府/公共机构
      'government', 'authority', 'ministry', 'department', 'bureau', 'agency',
      // 金融机构
      'bank', 'insurance', 'investment', 'fund', 'trust',
      // 其他机构
      'foundation', 'association', 'society', 'union', 'chamber', 'branch'
    ]

    const containsCompanyKeyword = (str: string): boolean => {
      const lowerStr = str.toLowerCase()
      return companyNameKeywords.some(keyword => lowerStr.includes(keyword))
    }

    const aiV = field.aiCompanyVerification
    const aiEnabled = aiV?.enabled === true
    const aiVerified = aiV?.verified === true
    const aiTotalCount = aiV?.totalCount ?? 0
    const aiVerifiedCount = aiV?.verifiedCount ?? 0
    const aiRatio = aiV?.ratio ?? 0

    // 计算字段值中公司关键词的比例
    const valueCompanyCount = stringValues.length > 0
      ? stringValues.filter(v => containsCompanyKeyword(v.trim())).length
      : 0
    const valueCompanyRatio = stringValues.length > 0
      ? valueCompanyCount / stringValues.length
      : 0

    // 计算字段值的平均长度（用于排除备注类字段）
    const avgValueLength = stringValues.length > 0
      ? stringValues.reduce((sum, v) => sum + v.length, 0) / stringValues.length
      : 0

    const hasStrongCompanyName = isStrongCompanyFieldName()
    const hasWeakCompanyName = isWeakCompanyFieldName()
    const hasHighCompanyValue = valueCompanyRatio >= 0.5
    const hasMediumCompanyValue = valueCompanyRatio >= 0.3
    const hasLowCompanyValue = valueCompanyRatio < 0.2
    const aiStronglyNegative = aiEnabled && !aiVerified && aiVerifiedCount === 0 && aiTotalCount > 0
    const isLongText = avgValueLength > 100

    // 规则0：字符串过长（超过100字符），不认定为公司（备注类字段）
    if (isLongText) {
      // 继续后续类型判断
    } else {
      // 规则1：字段值中公司关键词比例 >=50% → 直接识别为公司（优先级最高，不受AI影响）
      if (hasHighCompanyValue) {
        return '公司'
      }

      // 规则2：字段名是强公司信号 + 字段值有一定公司内容(>=30%) → 公司
      if (hasStrongCompanyName && hasMediumCompanyValue) {
        return '公司'
      }

      // 规则3：字段名是强公司信号，但字段值中公司内容很少(<20%) → 不是公司（可能是ID或其他）
      if (hasStrongCompanyName && hasLowCompanyValue) {
        // 继续后续类型判断
      } else if (hasStrongCompanyName) {
        // 字段名是强公司信号，字段值有一定公司内容 → 公司
        return '公司'
      }

      // 规则4：字段名是弱公司信号(如"名称"、"名") + 字段值公司比例较高(>=30%) → 公司
      if (hasWeakCompanyName && valueCompanyRatio >= 0.3) {
        return '公司'
      }

      // 规则5：字段值中公司比例中等(30%-50%)且AI不强烈否定 → 公司
      if (valueCompanyRatio >= 0.3 && valueCompanyRatio < 0.5 && !aiStronglyNegative) {
        return '公司'
      }

      // 规则6：AI 确认是公司 → 公司
      if (aiEnabled && aiVerified && aiRatio >= 0.5) {
        return '公司'
      }
    }

    if (name.includes('id')) return '单行文本'

    if (type === 'integer' || type === 'float') return '单行文本'
    if (type === 'datetime') return '日期及时间'
    if (name.includes('邮箱') || name.includes('email')) return '邮箱'
    if (name.includes('地址') || name.includes('address')) return '地址'

    // AI 明确否定公司：用于避免模糊字段误判为公司（已在策略1/2之后处理，不再影响强信号）

    // 状态/枚举类字段：也需要检查 uniqueCount，超过30个值时改为单行文本
    if (name.includes('状态') || name.includes('status') || name.includes('state')) {
      return uniqueCount <= 30 ? '单选' : '单行文本'
    }
    // 以下所有枚举类字段：唯一值超过30个 → 改为单行文本，不设为下拉框
    if (uniqueCount <= 30 && (name.includes('类型') || name.includes('type') || name.includes('category'))) return '下拉框'
    if (uniqueCount <= 30 && (name.includes('级别') || name.includes('等级') || name.includes('level') || name.includes('grade'))) return '下拉框'
    if (uniqueCount <= 30 && (name.includes('分类') || name.includes('class'))) return '下拉框'
    if (uniqueCount <= 30 && (name.includes('选项') || name.includes('option'))) return '下拉框'
    if (uniqueCount <= 30 && (name.includes('部门') || name.includes('dept') || name.includes('department'))) return '下拉框'
    if (uniqueCount <= 30 && (name.includes('岗位') || name.includes('position') || name.includes('role'))) return '下拉框'
    if (uniqueCount <= 30 && (name.includes('职称') || name.includes('title'))) return '下拉框'
    if (uniqueCount <= 30 && (name.includes('性质') || name.includes('类别'))) return '下拉框'
    if (uniqueCount <= 30 && (name.includes('区域') || name.includes('地区') || name.includes('省') || name.includes('市'))) return '下拉框'

    if (name.includes('姓名') || name.includes('name')) return '单行文本'
    // 备注类已移至函数顶部（优先级最高），此处不再重复
    if (name.includes('金额') || name.includes('price') || name.includes('amount')) return '单行文本'
    if (name.includes('百分比') || name.includes('percent')) return '单行文本'
    if (name.includes('url') || name.includes('链接')) return '单行文本'
    if (name.includes('日期') || name.includes('date')) return '日期及时间'
    if (name.includes('时间') || name.includes('time')) return '日期及时间'

    return '单行文本'
  }

  const handleTypeChange = (fieldName: string, targetType: string) => {
    // 确保只接受有效的字段类型
    const validType = TARGET_FIELD_TYPES.includes(targetType) ? targetType : '单行文本'
    setFieldTypeChoices(prev => {
      const existing = Array.isArray(prev) ? prev : []
      // 如果不存在该字段的选择，添加一条
      if (!existing.find(c => c.fieldName === fieldName)) {
        return [...existing, { fieldName, targetType: validType }]
      }
      return existing.map(choice =>
        choice.fieldName === fieldName ? { ...choice, targetType: validType } : choice
      )
    })
  }

  const [missingTaskIdLoading, setMissingTaskIdLoading] = useState(false)

  useEffect(() => {
    if (!currentFile) {
      showToast('请先上传文件，再进行数据分析', 'warning')
      return
    }

    // 有 currentFile 但缺少 currentTaskId → 自动补全（兼容旧数据 / recentFiles 无 taskId）
    if (!currentTaskId && !missingTaskIdLoading) {
      setMissingTaskIdLoading(true)
      getFields(currentFile.fileId)
        .then(res => {
          if (res.success && res.data) {
            const tid = res.data.taskId || ''
            if (tid) {
              useStore.getState().setCurrentTaskId(tid)
            }
          }
        })
        .catch(e => console.warn('补全 taskId 失败:', e))
        .finally(() => setMissingTaskIdLoading(false))
      return
    }

    // 还没补全完，等下一次 effect 触发
    if (!currentTaskId) return

    const loadData = async () => {
      const fieldsResponse = await getFields(currentFile.fileId)
      if (fieldsResponse.success && fieldsResponse.data) {
        const data = fieldsResponse.data
        setPreviewData({
          fileId: data.fileId,
          filename: data.filename,
          columns: Array.isArray(data.columns) ? data.columns : [],
          rowCount: typeof data.rowCount === 'number' ? data.rowCount : (Array.isArray(data.previewData) ? data.previewData.length : 0),
          previewData: Array.isArray(data.previewData) ? data.previewData : []
        })
      }

      // 只有当文件变化时才重新分析（避免重复分析）
      const currentFileId = currentFile?.fileId
      if (currentFileId !== lastAnalyzedFileId) {
        await performAnalysis()
        setLastAnalyzedFileId(currentFileId)
      }

      try {
        const logsResponse = await fetch(`/api/data/logs?taskId=${currentTaskId}`)
        const logsData = await logsResponse.json()
        if (logsData.success) {
          setLogs(Array.isArray(logsData.data?.logs) ? logsData.data.logs : [])
        }
      } catch (e) {
        console.warn('Failed to load logs', e)
      }
    }

    loadData()
  }, [currentFile, currentTaskId, navigate, setPreviewData, setLogs])

  const performAnalysis = async () => {
    if (!currentFile || !currentTaskId) return

    setIsAnalyzing(true)
    setError(null)
    setAnalyzeProgress({
      percent: 0,
      processedFields: 0,
      totalFields: 0,
      currentField: '',
      status: 'processing',
      elapsedSeconds: 0
    })

    try {
      // 启动分析（后台异步进行）
      const response = await analyzeFields(currentFile.fileId, currentTaskId)
      if (!response.success) {
        setError(response.error || '分析启动失败')
        setIsAnalyzing(false)
        setAnalyzeProgress(null)
        return
      }

      console.log('[Analyze] Analysis started, polling for progress...')

      // 轮询进度（1.5秒一次，最多等 30 分钟）
      let pollCount = 0
      const maxPolls = 1200 // 30 分钟 = 1200 * 1.5秒

      const pollTimer = setInterval(async () => {
        try {
          pollCount++
          const progressResp = await getAnalyzeProgress(currentTaskId)

          if (progressResp.success && progressResp.data) {
            const p = progressResp.data
            setAnalyzeProgress({
              percent: p.percent,
              processedFields: p.processedFields,
              totalFields: p.totalFields,
              currentField: p.currentField,
              status: p.status,
              elapsedSeconds: p.elapsedSeconds
            })

            // 分析完成
            if (p.status === 'completed') {
              clearInterval(pollTimer)

              const fields = Array.isArray(p.fields) ? p.fields : []
              setFieldAnalyses(fields)

              const newChoices: FieldTypeChoice[] = fields.map(field => ({
                fieldName: field.name,
                targetType: getDefaultType(field)
              }))
              setFieldTypeChoices(newChoices)

              // 清理后端的进度缓存
              try { await cleanupAnalyzeProgress(currentTaskId) } catch (e) {
                console.warn('Cleanup progress failed:', e)
              }

              setIsAnalyzing(false)
              console.log(`[Analyze] Completed! ${fields.length} fields, ${p.elapsedSeconds}s`)
              return
            }

            // 出现错误
            if (p.status === 'error') {
              clearInterval(pollTimer)
              setError(p.error || '分析失败')
              setIsAnalyzing(false)
              return
            }
          } else {
            // 进度查询失败（可能还没启动）
            if (pollCount > 10) {
              console.warn('[Analyze] Progress query returning empty for 10 polls')
            }
          }

          // 超过最大轮询次数
          if (pollCount >= maxPolls) {
            clearInterval(pollTimer)
            setError('分析超时')
            setIsAnalyzing(false)
          }
        } catch (err) {
          console.error('[Analyze] Polling error:', err)
        }
      }, 1500)

    } catch (err) {
      setError(err instanceof Error ? err.message : '分析启动失败')
      setIsAnalyzing(false)
      setAnalyzeProgress(null)
    }
  }

  const handleBack = () => {
    if (window.history.length > 1) {
      window.history.back()
    } else {
      navigate('/')
    }
  }

  const openOptionModal = (fieldName: string) => {
    setModalField(fieldName)
    const existingMerges = fieldOptionMerges[fieldName] || {}
    const groups: { target: string; sources: string[] }[] = []
    const targetToSources: Record<string, string[]> = {}
    Object.entries(existingMerges).forEach(([source, target]) => {
      if (!targetToSources[target]) targetToSources[target] = []
      targetToSources[target].push(source)
    })
    Object.entries(targetToSources).forEach(([target, sources]) => {
      groups.push({ target, sources })
    })
    setOptionGroups(groups)
    setNewGroupTarget('')
    setSelectedForNewGroup(new Set())
    setShowDropdown(false)
    setEditingGroupIndex(null)
    setShowOptionModal(true)
  }

  const closeOptionModal = () => {
    setShowOptionModal(false)
    setModalField(null)
    setShowDropdown(false)
  }

  const saveOptionMerges = () => {
    if (!modalField) return
    const mergeMap: Record<string, string> = {}
    optionGroups.forEach(group => {
      group.sources.forEach(source => {
        mergeMap[source] = group.target
      })
    })
    setFieldOptionMerge(modalField, mergeMap)
    setShowOptionModal(false)
    setModalField(null)
  }

  const fieldForModal = useMemo(() => {
    if (!modalField) return null
    return fieldAnalyses.find(f => f.name === modalField)
  }, [modalField, fieldAnalyses])

  const allValuesForField = useMemo(() => {
    if (!fieldForModal) return [] as string[]
    const vals = Array.isArray(fieldForModal.allUniqueValues) ? fieldForModal.allUniqueValues : []
    const samples = Array.isArray(fieldForModal.sampleValues) ? fieldForModal.sampleValues : []
    return vals.length > 0 ? vals : samples
  }, [fieldForModal])

  const isValueMerged = (value: string) => {
    return optionGroups.some(g => g.sources.includes(value))
  }

  const isValueTarget = (value: string) => {
    return optionGroups.some(g => g.target === value)
  }

  const toggleSelectForNewGroup = (value: string) => {
    setSelectedForNewGroup(prev => {
      const next = new Set(prev)
      if (next.has(value)) {
        next.delete(value)
      } else {
        next.add(value)
      }
      return next
    })
  }

  const addNewGroup = () => {
    if (!newGroupTarget.trim() || selectedForNewGroup.size === 0) return
    
    if (editingGroupIndex !== null) {
      setOptionGroups(prev => prev.map((g, idx) =>
        idx === editingGroupIndex
          ? { target: newGroupTarget.trim(), sources: Array.from(selectedForNewGroup) }
          : g
      ))
      setEditingGroupIndex(null)
    } else {
      const newGroup = {
        target: newGroupTarget.trim(),
        sources: Array.from(selectedForNewGroup)
      }
      setOptionGroups(prev => [...prev, newGroup])
    }
    
    setNewGroupTarget('')
    setSelectedForNewGroup(new Set())
  }

  const removeGroup = (index: number) => {
    setOptionGroups(prev => prev.filter((_, i) => i !== index))
  }

  const removeSourceFromGroup = (groupIndex: number, source: string) => {
    setOptionGroups(prev => prev.map((g, i) =>
      i === groupIndex ? { ...g, sources: g.sources.filter(s => s !== source) } : g
    ))
  }

  if (!currentFile) return null

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <button
            onClick={handleBack}
            className="p-2 rounded-lg bg-white/60 border border-slate-200 text-slate-700 hover:bg-white transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">数据分析</h1>
            <p className="text-sm text-slate-500 mt-1">
              文件: {currentFile.filename} · {(currentFile.rowCount ?? 0).toLocaleString()} 行 · {(currentFile.columns ?? []).length} 列 · {formatFileSize(currentFile.size ?? 0)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {isAnalyzing ? (
            <div className="flex items-center gap-2 px-4 py-2 text-blue-600">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span className="font-medium">
                {analyzeProgress && analyzeProgress.totalFields > 0
                  ? `正在分析字段统计数据... ${analyzeProgress.processedFields}/${analyzeProgress.totalFields}`
                  : '正在分析字段统计数据...'}
              </span>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 px-4 py-2 bg-green-500/10 border border-green-500/30 text-green-600 rounded-[20px]">
                <BarChart3 className="w-4 h-4" />
                <span>分析完成</span>
              </div>
              <button
                onClick={() => navigate('/mapping')}
                className="flex items-center gap-2 px-5 py-2.5 bg-[#007aff] text-white rounded-xl font-medium hover:opacity-90 transition-all shadow-[0_8px_20px_-4px_rgba(0,122,255,0.35)]"
              >
                配置字段映射
                <ArrowRight className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-4">
        {/* Tab 栏 */}
        <div className="flex gap-1 p-1 bg-white/50 rounded-xl border border-white/80">
          {(['preview', 'fields'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === tab
                  ? 'bg-white text-blue-600 shadow-md'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {tab === 'preview' ? '数据预览' : '字段统计'}
            </button>
          ))}
        </div>

        {/* 字段类型筛选器（单选模式）- 移动到 Tab 栏右侧 */}
        {activeTab === 'fields' && !isAnalyzing && detectedTypes.length > 0 && (
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-blue-600" />
              <span className="text-sm text-slate-600 font-medium">字段类型筛选：</span>
            </div>
            <button
              onClick={() => setSelectedType(null)}
              className={`px-3 py-1.5 text-xs rounded-full border transition-all ${
                selectedType === null
                  ? 'bg-[#007aff] text-white border-[#007aff] shadow-[0_6px_16px_-4px_rgba(0,122,255,0.3)]'
                  : 'bg-white/60 text-slate-600 border-slate-200 hover:bg-white hover:text-slate-900'
              }`}
            >
              全选
            </button>
            <div className="flex flex-wrap gap-2">
              {detectedTypes.map((type) => {
                const isSelected = selectedType === type
                const count = typeCounts[type] || 0
                return (
                  <button
                    key={type}
                    onClick={() => setSelectedType(type)}
                    className={`px-3 py-1.5 text-xs rounded-full border transition-all ${
                      isSelected
                        ? 'bg-[#007aff] text-white border-[#007aff] shadow-[0_6px_16px_-4px_rgba(0,122,255,0.3)]'
                        : 'bg-white/60 text-slate-600 border-slate-200 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    {type}
                    <span className={`ml-1 ${
                      isSelected ? 'text-white/90' : 'text-slate-500'
                    }`}>
                      ({count})
                    </span>
                  </button>
                )
              })}
            </div>
            {/* 选项处理状态汇总 */}
            {(() => {
              const processedFields = fieldAnalyses.filter(f => {
                const mm = fieldOptionMerges[f.name] || {}
                return Object.keys(mm).some(k => mm[k] !== k)
              })
              if (processedFields.length === 0) return null
              return (
                <>
                  <div className="w-px h-6 bg-slate-200 mx-1" />
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full bg-emerald-500/10 text-emerald-700 border border-emerald-500/30 font-medium">
                    <Check className="w-3 h-3" strokeWidth={2.5} />
                    已处理选项 {processedFields.length} / {fieldAnalyses.length} 个字段
                  </span>
                </>
              )
            })()}
          </div>
        )}
      </div>

      <div className="min-h-[400px]">
        {activeTab === 'preview' && previewData && (
          <div className="space-y-4">
            <div className="flex items-center gap-4 text-sm text-slate-500">
              <span>列数: {(previewData.columns ?? []).length}</span>
              <span>行数: {(previewData.rowCount ?? 0).toLocaleString()}</span>
              <span>文件大小: {formatFileSize(currentFile.size ?? 0)}</span>
            </div>
            <DataTable
              columns={previewData.columns ?? []}
              data={previewData.previewData ?? []}
              maxRows={50}
            />
          </div>
        )}

        {activeTab === 'fields' && (
          <div className="space-y-4">
            {isAnalyzing ? (
              <div className="flex flex-col items-center justify-center py-16 gap-4">
                <div className="flex items-center gap-3 text-blue-600">
                  <Loader2 className="w-6 h-6 animate-spin" />
                  <span className="text-lg font-medium">正在分析字段统计数据...</span>
                </div>
                {analyzeProgress && analyzeProgress.totalFields > 0 && (
                  <>
                    <div className="flex flex-col items-center gap-2 w-full max-w-md">
                      <div className="flex items-center justify-between w-full text-sm text-slate-600">
                        <span>当前字段：{analyzeProgress.currentField || '初始化中...'}</span>
                        <span>{analyzeProgress.processedFields} / {analyzeProgress.totalFields} 个字段</span>
                      </div>
                      <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#007aff] transition-all duration-500 ease-out"
                          style={{ width: `${analyzeProgress.percent}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between w-full text-xs text-slate-500">
                        <span>已耗时 {Math.floor(analyzeProgress.elapsedSeconds / 60)} 分 {analyzeProgress.elapsedSeconds % 60} 秒</span>
                        <span>{analyzeProgress.percent}%</span>
                      </div>
                    </div>
                    {analyzeProgress.processedFields > 0 && (
                      <div className="text-xs text-slate-500">
                        已分析 {analyzeProgress.processedFields} 个字段，AI 正在后台验证公司类型字段...
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : fieldAnalyses.length > 0 ? (
              <>
                {/* 表格容器：独立滚动区域，表头 sticky 固定（类似 Excel 冻结首行） */}
                <div className="bg-white/75 backdrop-blur-xl border border-white/80 rounded-[28px] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.04)] overflow-hidden">
                  <div className="overflow-x-auto max-h-[calc(100vh-280px)] overflow-y-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr>
                          <th className="px-6 py-4 text-left font-medium text-slate-600 border-b border-slate-100 w-64 bg-slate-50 sticky top-0 z-20 shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                            字段名称
                          </th>
                          <th className="px-6 py-4 text-left font-medium text-slate-600 border-b border-slate-100 w-24 bg-slate-50 sticky top-0 z-20 shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                            总记录
                          </th>
                          <th className="px-6 py-4 text-left font-medium text-slate-600 border-b border-slate-100 w-24 bg-slate-50 sticky top-0 z-20 shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                            唯一值
                          </th>
                          <th className="px-6 py-4 text-left font-medium text-slate-600 border-b border-slate-100 w-24 bg-slate-50 sticky top-0 z-20 shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                            唯一值占比
                          </th>
                          <th className="px-6 py-4 text-left font-medium text-slate-600 border-b border-slate-100 w-20 bg-slate-50 sticky top-0 z-20 shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                            空值
                          </th>
                          <th className="px-6 py-4 text-left font-medium text-slate-600 border-b border-slate-100 min-w-[180px] max-w-[220px] bg-slate-50 sticky top-0 z-20 shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                            推荐目标字段类型
                          </th>
                          <th className="px-6 py-4 text-left font-medium text-slate-600 border-b border-slate-100 bg-slate-50 sticky top-0 z-20 shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                            示例值
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredFieldAnalyses.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-6 py-12 text-center border-b border-slate-100 text-slate-500">
                            <div className="flex flex-col items-center gap-2">
                              <Filter className="w-8 h-8 text-slate-500" />
                              <span className="text-sm">当前筛选条件下没有匹配的字段</span>
                              <button
                                onClick={() => setSelectedType(null)}
                                className="mt-2 text-xs px-3 py-1.5 rounded-md bg-white/60 text-blue-600 hover:bg-white border border-slate-200 transition-colors"
                              >
                                全选恢复显示
                              </button>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        filteredFieldAnalyses.map((field) => {
                          const safeValues = Array.isArray(field.sampleValues) ? field.sampleValues : []
                          const selectedType = fieldTypeChoices.find(c => c.fieldName === field.name)?.targetType || '单行文本'
                          const mergeMap = fieldOptionMerges[field.name] || {}
                          const mergedCount = Object.keys(mergeMap).filter(k => mergeMap[k] !== k).length
                          const hasProcessedOptions = mergedCount > 0

                          return (
                            <tr key={field.name} className={`hover:bg-white/40 transition-colors ${hasProcessedOptions ? 'bg-emerald-50/40' : ''}`}>
                              <td className="px-6 py-4 border-b border-slate-100 relative">
                                {hasProcessedOptions && (
                                  <span className="absolute left-0 top-0 bottom-0 w-1 bg-emerald-500" />
                                )}
                                <div className="flex items-center gap-2 mb-1 flex-wrap">
                                  <Sparkles className="w-4 h-4 text-blue-600" />
                                  <span className="font-medium text-slate-900">{field.name}</span>
                                  {hasProcessedOptions && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 border border-emerald-500/30 text-xs font-medium">
                                      <Check className="w-3 h-3" strokeWidth={2.5} />
                                      已处理 {mergedCount} 项
                                    </span>
                                  )}
                                </div>
                                {field.aiCompanyVerification?.enabled && (
                                  <div className="flex items-center gap-1.5 ml-6 mt-1">
                                    {field.aiCompanyVerification.verified ? (
                                      <>
                                        <span className="text-xs px-2 py-0.5 rounded bg-green-500/10 text-green-600 border border-green-500/30 flex items-center gap-1">
                                          <Check className="w-3 h-3" />
                                          AI 确认公司 ({field.aiCompanyVerification.verifiedCount}/{field.aiCompanyVerification.totalCount})
                                        </span>
                                      </>
                                    ) : (
                                      <span className="text-xs px-2 py-0.5 rounded bg-amber-500/10 text-amber-600 border border-amber-500/30 flex items-center gap-1">
                                        <AlertCircle className="w-3 h-3" />
                                        AI 不认为是公司 ({field.aiCompanyVerification.verifiedCount}/{field.aiCompanyVerification.totalCount})
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="px-6 py-4 border-b border-slate-100 text-slate-900 font-bold">
                                {(field.totalCount ?? 0).toLocaleString()}
                              </td>
                              <td className="px-6 py-4 border-b border-slate-100 text-slate-900 font-bold">
                                {(field.uniqueCount ?? 0).toLocaleString()}
                              </td>
                              <td className="px-6 py-4 border-b border-slate-100 text-slate-900 font-bold">
                                {(field.uniquePercent ?? 0)}%
                              </td>
                              <td className="px-6 py-4 border-b border-slate-100">
                                {field.nullCount && field.nullCount > 0 ? (
                                  <span className="text-slate-500">{field.nullCount.toLocaleString()}</span>
                                ) : (
                                  <span className="text-green-600">0</span>
                                )}
                              </td>
                              <td className="px-6 py-4 border-b border-slate-100">
                                <div className="relative">
                                  <select
                                    value={selectedType}
                                    onChange={(e) => handleTypeChange(field.name, e.target.value)}
                                    className="w-full px-3 py-2 bg-white/60 border border-slate-200 rounded-lg text-slate-900 text-sm appearance-none cursor-pointer focus:outline-none focus:border-[#007aff] focus:ring-1 focus:ring-[#007aff]"
                                  >
                                    {TARGET_FIELD_TYPES.map((type) => (
                                      <option key={type} value={type}>
                                        {type}
                                      </option>
                                    ))}
                                  </select>
                                  <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
                                </div>
                              </td>
                              <td className="px-6 py-4 border-b border-slate-100">
                                <div className="flex flex-wrap gap-1.5 items-center">
                                  {safeValues.slice(0, 3).map((value, idx) => {
                                    const displayValue = mergeMap[value] || value
                                    const isMerged = mergeMap[value] && mergeMap[value] !== value
                                    return (
                                      <span
                                        key={idx}
                                        className={`px-2 py-0.5 rounded text-xs font-mono max-w-[180px] truncate ${
                                          isMerged
                                            ? 'bg-emerald-500/15 text-emerald-700 border border-emerald-500/40 font-medium'
                                            : 'bg-slate-50 text-slate-700'
                                        }`}
                                        title={isMerged ? `${value} → ${displayValue}` : displayValue}
                                      >
                                        {displayValue}
                                        {isMerged && <span className="ml-1 text-emerald-500">←</span>}
                                      </span>
                                    )
                                  })}
                                  {safeValues.length > 3 && (
                                    <span className="text-xs text-slate-500">+{safeValues.length - 3}</span>
                                  )}
                                  {(selectedType === '下拉框' || hasProcessedOptions) && (
                                    <button
                                      onClick={() => openOptionModal(field.name)}
                                      className={`ml-2 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors flex items-center gap-1 ${
                                        hasProcessedOptions
                                          ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30 hover:bg-emerald-500/20'
                                          : 'bg-blue-500/10 text-blue-600 border-blue-500/30 hover:bg-blue-500/20'
                                      }`}
                                    >
                                      {hasProcessedOptions ? (
                                        <>
                                          <Check className="w-3 h-3" />
                                          编辑选项 ({mergedCount})
                                        </>
                                      ) : (
                                        <>
                                          <Plus className="w-3 h-3" />
                                          处理选项
                                        </>
                                      )}
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )
                        }))
                      }
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-center py-12 text-slate-500">
                <Database className="w-12 h-12 mx-auto mb-4 opacity-50" />
                <p>暂无分析数据</p>
              </div>
            )}
          </div>
        )}
      </div>

      {fieldAnalyses.length > 0 && (
        <div className="flex justify-end pt-6 border-t border-slate-100">
          <button
            onClick={() => navigate('/mapping')}
            className="flex items-center gap-2 px-6 py-3 bg-[#007aff] text-white rounded-xl font-medium hover:opacity-90 transition-all shadow-[0_8px_20px_-4px_rgba(0,122,255,0.35)]"
          >
            配置字段映射
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {showOptionModal && fieldForModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          onClick={closeOptionModal}
        >
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" />
          <div
            className="relative w-full max-w-4xl bg-white/85 backdrop-blur-xl rounded-[28px] border border-white/80 shadow-2xl max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div>
                <h2 className="text-lg font-bold text-slate-900">选项值处理</h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  字段: <span className="text-blue-600 font-medium">{modalField}</span>
                  {' · '}共 {allValuesForField.length} 个选项值
                </p>
              </div>
              <button
                onClick={closeOptionModal}
                className="p-2 rounded-lg hover:bg-white/60 text-slate-500 hover:text-slate-900 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="bg-white/60 rounded-[20px] border border-white/70 p-4">
                <div className="text-sm text-slate-700 space-y-1">
                  <p>
                    <span className="text-blue-600 font-medium">方法 1：</span>
                    勾选下方若干值 → 在底部输入目标名称 → 点击"合并为一组"
                  </p>
                  <p>
                    <span className="text-amber-600 font-medium">方法 2：</span>
                    直接点击某个值 → 创建一个以它为目标的组 → 可继续往里面添加源值
                  </p>
                </div>
              </div>

              {optionGroups.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                    已设置的合并分组 ({optionGroups.length})
                  </h3>
                  <div className="grid grid-cols-1 gap-3">
                    {optionGroups.map((group, gIdx) => (
                      <div
                        key={gIdx}
                        className="bg-white/60 rounded-[20px] border border-slate-100 p-4"
                      >
                        <div className="flex items-start justify-between gap-4 mb-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs text-slate-500">目标值：</span>
                            <button
                              onClick={() => {
                                setNewGroupTarget(group.target)
                                setSelectedForNewGroup(new Set(group.sources))
                                setEditingGroupIndex(gIdx)
                              }}
                              className={`px-3 py-1 rounded-lg text-sm font-medium border transition-all cursor-pointer ${
                                editingGroupIndex === gIdx
                                  ? 'bg-blue-500/10 text-blue-600 border-blue-500/40'
                                  : 'bg-amber-500/10 text-amber-600 border-amber-500/30 hover:bg-amber-500/20 hover:border-amber-500/40'
                              }`}
                            >
                              {group.target}
                            </button>
                            {group.sources.length > 0 && (
                              <span className="text-xs text-slate-500 ml-2">
                                ← 合并 {group.sources.length} 个值
                              </span>
                            )}
                          </div>
                          <button
                            onClick={() => removeGroup(gIdx)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-500/10 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        {group.sources.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {group.sources.map((source) => (
                              <span
                                key={source}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 text-slate-700 text-xs font-mono border border-slate-100"
                              >
                                {source}
                                <button
                                  onClick={() => removeSourceFromGroup(gIdx, source)}
                                  className="text-slate-500 hover:text-red-600 transition-colors"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                        {group.sources.length === 0 && (
                          <div className="text-xs text-slate-500">
                            该值将作为独立选项保留
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-700">
                    原始选项值（勾选后可合并）
                  </h3>
                  {selectedForNewGroup.size > 0 && (
                    <span className="text-xs text-blue-600">
                      已选 {selectedForNewGroup.size} 个
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 p-4 bg-slate-50/50 rounded-[20px] border border-white/70 max-h-[300px] overflow-y-auto">
                  {allValuesForField.map((value, idx) => {
                    const merged = isValueMerged(value)
                    const target = isValueTarget(value)
                    const inSelection = selectedForNewGroup.has(value)
                    return (
                      <label
                        key={`${value}-${idx}`}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-mono cursor-pointer border transition-all select-none ${
                          merged
                            ? 'bg-slate-50 text-slate-400 border-slate-100 line-through opacity-60 cursor-not-allowed'
                            : target
                              ? 'bg-amber-500/10 text-amber-600 border-amber-500/30'
                              : inSelection
                                ? 'bg-blue-500/10 text-blue-700 border-blue-500/40 ring-1 ring-blue-500/30'
                                : 'bg-white/60 text-slate-700 border-slate-200 hover:border-blue-300'
                        }`}
                      >
                        {!merged && !target && (
                          <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${
                            inSelection
                              ? 'bg-[#007aff] border-[#007aff] text-white'
                              : 'border-slate-300'
                          }`}>
                            {inSelection && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                          </div>
                        )}
                        <input
                          type="checkbox"
                          className="hidden"
                          checked={inSelection}
                          disabled={merged || target}
                          onChange={() => {
                            if (!merged && !target) {
                              toggleSelectForNewGroup(value)
                            }
                          }}
                        />
                        <span>{value}</span>
                      </label>
                    )
                  })}
                </div>
              </div>

              <div className="sticky bottom-0 bg-white/85 backdrop-blur-xl border-t border-slate-100 -mx-6 -mb-6 px-6 py-4 rounded-b-[28px]" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center gap-3">
                  <div className="flex-1 flex items-center gap-2">
                    <span className="text-xs text-slate-500 whitespace-nowrap">目标值：</span>
                    <div className="relative flex-1">
                      <input
                        type="text"
                        value={newGroupTarget}
                        onChange={(e) => setNewGroupTarget(e.target.value)}
                        onClick={() => selectedForNewGroup.size > 0 && setShowDropdown(!showDropdown)}
                        placeholder="输入合并后的标准名称..."
                        className="w-full px-3 py-2 pr-10 bg-white/60 border border-slate-200 rounded-lg text-slate-900 text-sm focus:outline-none focus:border-[#007aff] focus:ring-1 focus:ring-[#007aff] cursor-pointer"
                      />
                      {selectedForNewGroup.size > 0 && (
                        <button
                          onClick={() => setShowDropdown(!showDropdown)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-white text-slate-500 hover:text-slate-900 transition-colors"
                          title="从已选值中选择"
                        >
                          <ChevronDown className={`w-4 h-4 transition-transform ${showDropdown ? 'rotate-180' : ''}`} />
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={addNewGroup}
                    disabled={!newGroupTarget.trim() || selectedForNewGroup.size === 0}
                    className={`px-4 py-2 rounded-lg text-sm font-medium border transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 ${
                      editingGroupIndex !== null
                        ? 'bg-amber-500/10 text-amber-600 border-amber-500/30 hover:bg-amber-500/20'
                        : 'bg-blue-500/10 text-blue-600 border-blue-500/30 hover:bg-blue-500/20'
                    }`}
                  >
                    {editingGroupIndex !== null ? (
                      <>
                        <Check className="w-4 h-4" />
                        更新分组
                      </>
                    ) : (
                      <>
                        <Plus className="w-4 h-4" />
                        合并为一组
                      </>
                    )}
                    {selectedForNewGroup.size > 0 && (
                      <span className="text-xs">({selectedForNewGroup.size})</span>
                    )}
                  </button>
                  <div className="w-px h-8 bg-slate-100" />
                  <button
                    onClick={saveOptionMerges}
                    className="px-5 py-2 bg-[#007aff] text-white rounded-lg text-sm font-medium hover:opacity-90 transition-all shadow-[0_8px_20px_-4px_rgba(0,122,255,0.35)]"
                  >
                    保存
                  </button>
                </div>

                {showDropdown && selectedForNewGroup.size > 0 && (
                  <div className="absolute bottom-full left-6 right-6 mb-2 bg-white border border-slate-200 rounded-xl shadow-xl max-h-48 overflow-y-auto">
                    <div className="p-2">
                      <div className="text-xs text-slate-500 px-2 py-1">已选值（点击设为目标）</div>
                      {Array.from(selectedForNewGroup).map((value) => (
                        <button
                          key={value}
                          onClick={() => {
                            setNewGroupTarget(value)
                            setShowDropdown(false)
                          }}
                          className="w-full text-left px-3 py-2 rounded-lg text-sm text-slate-700 hover:bg-white/60 hover:text-slate-900 transition-colors truncate"
                        >
                          {value}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
