import { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Loader2, Save, Sparkles, Settings, X, Check, AlertCircle, Wand2, ChevronDown, Layers, Plus, History } from 'lucide-react'
import { useStore } from '@/store'
import { saveMappings, getMappings, generateFieldIds } from '@/services/api'
import { TARGET_FIELD_TYPES, FIELD_TYPE_MAPPING } from '@/types/fieldTypes'
import type { FieldMapping } from '@/types'
import { 
  BUILT_IN_FIELDS, 
  FIELD_GROUPS, 
  BUILT_IN_FIELDS_BY_GROUP, 
  matchBuiltInField,
  getMatchScore, 
  getFieldTypeLabel,
  type BuiltInField,
  type FieldGroup
} from '@/data/builtInFields'

// 默认系统提示词
const DEFAULT_SYSTEM_PROMPT = `你必须严格遵守以下铁律，任何一条违反都算失败：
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

现在请将以下中文字段翻译为英文字段ID，只输出JSON数组（格式：[{\"中文名\":\"xxx\",\"字段ID\":\"xxx\"}]），不要额外解释：
[在此粘贴您的中文字段列表]`

export default function Mapping() {
  const navigate = useNavigate()
  const [isSaving, setIsSaving] = useState(false)
  const [autoSavingForExport, setAutoSavingForExport] = useState(false)
  const [hasChanges, setHasChanges] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [generationStatus, setGenerationStatus] = useState('')
  const [showPromptModal, setShowPromptModal] = useState(false)
  const [systemPrompt, setSystemPrompt] = useState(() => {
    // 优先从 localStorage 读取用户保存的提示词
    try {
      const saved = localStorage.getItem('ai_field_id_system_prompt')
      return saved !== null ? saved : DEFAULT_SYSTEM_PROMPT
    } catch {
      return DEFAULT_SYSTEM_PROMPT
    }
  })
  const [promptSaveStatus, setPromptSaveStatus] = useState<string>('')
  // 提示词历史版本（最多保留3个）
  interface PromptVersion {
    content: string
    savedAt: string   // ISO 时间戳
    label: string     // 自动生成的简短标签（取前20字）
  }
  const [promptHistory, setPromptHistory] = useState<PromptVersion[]>(() => {
    try {
      const saved = localStorage.getItem('ai_field_id_prompt_history')
      return saved ? JSON.parse(saved) : []
    } catch { return [] }
  })
  const [showHistoryPanel, setShowHistoryPanel] = useState(false)
  const [selectedBuiltInFields, setSelectedBuiltInFields] = useState<Record<string, string>>({})
  const [showGroupFilter, setShowGroupFilter] = useState<string | null>(null)
  // 自定义字段分组（持久化到 localStorage）
  const [customGroups, setCustomGroups] = useState<FieldGroup[]>(() => {
    try {
      const saved = localStorage.getItem('custom_field_groups')
      return saved ? JSON.parse(saved) : []
    } catch {
      return []
    }
  })
  const [showGroupDropdown, setShowGroupDropdown] = useState<number | null>(null)
  const [newGroupName, setNewGroupName] = useState('')
  const [addingGroupIndex, setAddingGroupIndex] = useState<number | null>(null)
  const [groupDropdownPos, setGroupDropdownPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })
  const groupButtonRefs = useRef<(HTMLButtonElement | null)[]>([])
  // 批量选择状态：存储被选中的 sourceField 名称
  const [selectedFields, setSelectedFields] = useState<Set<string>>(new Set())
  const [showBatchGroupDropdown, setShowBatchGroupDropdown] = useState(false)
  const [batchGroupDropdownPos, setBatchGroupDropdownPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })
  const batchGroupButtonRef = useRef<HTMLButtonElement>(null)
  const [batchNewGroupName, setBatchNewGroupName] = useState('')
  const [batchAddingGroup, setBatchAddingGroup] = useState(false)

  // 所有可用分组（内置 + 自定义）
  const allFieldGroups = useMemo(() => [...FIELD_GROUPS, ...customGroups], [customGroups])

  // 持久化自定义分组
  useEffect(() => {
    try {
      localStorage.setItem('custom_field_groups', JSON.stringify(customGroups))
    } catch {}
  }, [customGroups])

  // 持久化提示词历史版本
  useEffect(() => {
    try {
      localStorage.setItem('ai_field_id_prompt_history', JSON.stringify(promptHistory))
    } catch {}
  }, [promptHistory])

  // 从历史版本恢复提示词
  const handleRestorePromptVersion = (version: PromptVersion) => {
    setSystemPrompt(version.content)
    setShowHistoryPanel(false)
    setPromptSaveStatus('')
  }

  // 选择字段分组
  const handleGroupSelect = (index: number, groupName: string) => {
    handleMappingChange(index, 'fieldGroup', groupName)
    setShowGroupDropdown(null)
    setAddingGroupIndex(null)
  }

  // 新建自定义分组
  const handleAddCustomGroup = (index: number) => {
    const name = newGroupName.trim()
    if (!name) return
    const exists = allFieldGroups.some(g => g.displayName === name || g.name === name)
    if (exists) {
      const existing = allFieldGroups.find(g => g.displayName === name || g.name === name)
      if (existing) handleGroupSelect(index, existing.name)
      setNewGroupName('')
      return
    }
    const newGroup: FieldGroup = { name: 'custom_' + Date.now(), displayName: name }
    setCustomGroups(prev => [...prev, newGroup])
    handleGroupSelect(index, newGroup.name)
    setNewGroupName('')
  }


  const [openDropdownIndex, setOpenDropdownIndex] = useState<number | null>(null)

  const {
    currentFile,
    currentTaskId,
    fieldAnalyses,
    fieldTypeChoices,
    mappings,
    mappingsTaskId,
    setMappings,
    setMappingsTaskId,
    setError,
    showToast,
    showUndoToast
  } = useStore()

  const [localMappings, setLocalMappings] = useState<FieldMapping[]>([])

  // 初始化内置字段选择状态
  const initBuiltInSelection = () => {
    const selection: Record<string, string> = {}
    localMappings.forEach(m => {
      const matched = matchBuiltInField(m.sourceField)
      if (matched) {
        selection[m.sourceField] = matched.fieldName
      }
    })
    setSelectedBuiltInFields(selection)
  }

  useEffect(() => {
    if (!currentFile || !currentTaskId) {
      showToast('请先完成数据分析，再配置字段映射', 'warning')
      return
    }

    // Load existing mappings if any
    const loadMappings = async () => {
      // 先检查 store 缓存：如果 mappings 有数据且属于当前 taskId，直接使用（保留 AI 生成的字段 ID）
      if (mappings.length > 0 && mappingsTaskId === currentTaskId) {
        setLocalMappings(mappings)
        // 初始化内置字段选择
        const selection: Record<string, string> = {}
        mappings.forEach((m: FieldMapping) => {
          if (m.fieldId) {
            selection[m.sourceField] = m.fieldId
          }
        })
        setSelectedBuiltInFields(selection)
        return
      }

      const response = await getMappings(currentTaskId)
      if (response.success && Array.isArray(response.data?.mappings) && response.data.mappings.length) {
        setMappings(response.data.mappings)
        setMappingsTaskId(currentTaskId)
        setLocalMappings(response.data.mappings)
        // 初始化内置字段选择
        const selection: Record<string, string> = {}
        response.data.mappings.forEach((m: FieldMapping) => {
          if (m.fieldId) {
            selection[m.sourceField] = m.fieldId
          }
        })
        setSelectedBuiltInFields(selection)
      } else {
        // Initialize with default mappings (source = target)
        const defaultMappings: FieldMapping[] = (fieldAnalyses || []).map((f) => {
          const choice = fieldTypeChoices.find(c => c.fieldName === f.name)
          const recommendedType = choice?.targetType || '单行文本'
          const matched = matchBuiltInField(f.name)
          
          return {
            taskId: currentTaskId,
            sourceField: f.name,
            targetField: matched?.displayName || f.name,
            fieldType: recommendedType,
            fieldId: matched?.fieldName || '',
            fieldGroup: matched?.groupName || ''
          }
        })
        setLocalMappings(defaultMappings)
        setMappings(defaultMappings)
        setMappingsTaskId(currentTaskId)
        // 初始化内置字段选择
        const selection: Record<string, string> = {}
        defaultMappings.forEach(m => {
          if (m.fieldId) {
            selection[m.sourceField] = m.fieldId
          }
        })
        setSelectedBuiltInFields(selection)
      }
    }

    loadMappings()
  }, [currentFile, currentTaskId, fieldAnalyses, fieldTypeChoices, navigate, setMappings])

  // 点击外部关闭下拉菜单
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('.builtin-dropdown')) {
        setOpenDropdownIndex(null)
      }
      if (!target.closest('.group-dropdown')) {
        setShowGroupDropdown(null)
        setAddingGroupIndex(null)
      }
      // 批量分组下拉框现在通过 createPortal 渲染到 body，用 ref 检查
      if (showBatchGroupDropdown &&
          batchGroupButtonRef.current &&
          !batchGroupButtonRef.current.contains(target) &&
          !target.closest('[data-batch-group-dropdown]')) {
        setShowBatchGroupDropdown(false)
        setBatchAddingGroup(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // 将 localMappings 同步到 store，导航离开后再回来能保留 AI 生成的字段 ID
  useEffect(() => {
    if (localMappings.length > 0) {
      setMappings(localMappings)
      setMappingsTaskId(currentTaskId)
    }
  }, [localMappings])

  const handleBack = () => {
    if (window.history.length > 1) {
      window.history.back()
    } else {
      navigate('/analyze')
    }
  }

  const handleMappingChange = (
    index: number,
    field: 'targetField' | 'fieldType' | 'fieldId' | 'fieldGroup',
    value: string
  ) => {
    setLocalMappings((prev) => {
      const updated = [...prev]
      const update: Partial<typeof updated[number]> = { [field]: value }
      // 手动修改 fieldId 时，清除 AI 生成标记
      if (field === 'fieldId') {
        update.isAIGenerated = false
      }
      updated[index] = { ...updated[index], ...update }
      return updated
    })
    setHasChanges(true)
  }

  // 清除某行的匹配（重置fieldId/fieldGroup/targetField）
  const handleClearMapping = (index: number) => {
    const mapping = localMappings[index]
    setLocalMappings(prev => prev.map((m, i) => {
      if (i === index) {
        return { ...m, targetField: m.sourceField, fieldId: '', fieldGroup: '', isAIGenerated: false }
      }
      return m
    }))
    setSelectedBuiltInFields(prev => {
      const next = { ...prev }
      delete next[mapping.sourceField]
      return next
    })
    setHasChanges(true)
  }

  // 处理内置字段选择
  const handleBuiltInFieldSelect = (sourceField: string, fieldName: string) => {
    const field = BUILT_IN_FIELDS.find(f => f.fieldName === fieldName)
    if (!field) return

    setLocalMappings(prev => prev.map(m => {
      if (m.sourceField === sourceField) {
        return {
          ...m,
          targetField: field.displayName,
          fieldType: FIELD_TYPE_MAPPING[field.fieldType] || field.fieldType,
          fieldId: field.fieldName,
          fieldGroup: field.groupName,
          isAIGenerated: false   // 内置字段匹配，非 AI 生成
        }
      }
      return m
    }))

    setSelectedBuiltInFields(prev => ({
      ...prev,
      [sourceField]: fieldName
    }))
    setHasChanges(true)
  }

  // 一键智能匹配内置字段（自动去重：同一字段ID不会分配给多个源字段）
  // 策略：先收集所有匹配结果，按评分排序，高分的优先分配，低分的若冲突则跳过
  const handleAutoMatchBuiltIn = () => {
    const usedFieldIds = new Set<string>()

    setLocalMappings(prev => {
      // 第一轮：收集所有匹配结果及评分
      const candidates: Array<{
        index: number
        mapping: typeof prev[number]
        matched: BuiltInField | null
        score: number
      }> = prev.map((m, idx) => {
        const matched = matchBuiltInField(m.sourceField)
        return {
          index: idx,
          mapping: m,
          matched,
          score: matched ? getMatchScore(m.sourceField, matched) : 0
        }
      })

      // 第二轮：按分数降序排列，高分优先抢注
      candidates.sort((a, b) => b.score - a.score)

      // 第三轮：依次分配，已占用的 fieldId 跳过
      const assignedIndices = new Set<number>()
      for (const c of candidates) {
        if (!c.matched) continue
        if (usedFieldIds.has(c.matched.fieldName)) continue // 已被更高分的占用
        usedFieldIds.add(c.matched.fieldName)
        assignedIndices.add(c.index)
      }

      // 第四轮：构建最终结果（被去重跳过的字段需清空之前的 fieldId）
      return prev.map((m, idx) => {
        if (!assignedIndices.has(idx)) {
          // 该字段未被分配或被去重跳过 → 清空之前可能残留的内置字段信息
          // 但保留 AI 生成的字段ID（isAIGenerated 标记的不动）
          return m.isAIGenerated
            ? m  // AI 生成的保留原样
            : { ...m, targetField: m.sourceField, fieldId: '', fieldGroup: '' }
        }
        const c = candidates.find(x => x.index === idx)!
        return {
          ...m,
          targetField: c.matched!.displayName,
          fieldType: FIELD_TYPE_MAPPING[c.matched!.fieldType] || c.matched!.fieldType,
          fieldId: c.matched!.fieldName,
          fieldGroup: c.matched!.groupName,
          isAIGenerated: false   // 内置字段匹配，非 AI 生成
        }
      })
    })

    // 更新内置字段选择（同样去重）
    const selection: Record<string, string> = {}
    const usedForSelection = new Set<string>()
    localMappings.forEach(m => {
      const matched = matchBuiltInField(m.sourceField)
      if (matched && !usedForSelection.has(matched.fieldName)) {
        usedForSelection.add(matched.fieldName)
        selection[m.sourceField] = matched.fieldName
      }
    })
    setSelectedBuiltInFields(selection)
    setHasChanges(true)
  }

  const handleGenerateFieldIds = async () => {
    if (!currentFile) return

    setIsGenerating(true)
    setGenerationStatus('正在生成字段ID...')

    try {
      // 准备字段信息
      const fields = localMappings.map((m) => {
        const fieldInfo = fieldAnalyses.find(f => f.name === m.sourceField)
        return {
          name: m.targetField,
          type: m.fieldType,
          sampleValues: fieldInfo?.sampleValues?.slice(0, 3)
        }
      })

      // 调用 AI 生成
      const response = await generateFieldIds(fields, systemPrompt)

      if (response.success && response.data?.fieldIds) {
        // 按索引严格一一对应更新字段ID
        // 规则：系统匹配(isAIGenerated!==true)且有 fieldId 的跳过；AI 生成过的一覆盖；空的也填充
        const generatedIds = response.data!.fieldIds
        const usedIds = new Set<string>()
        setLocalMappings((prev) => {
          return prev.map((m, idx) => {
            // 系统匹配的字段（isAIGenerated !== true）且已有 fieldId → 跳过，不覆盖
            if (m.fieldId && m.fieldId.trim() && m.isAIGenerated !== true) {
              usedIds.add(m.fieldId.trim())
              return m
            }
            // AI 生成过的（isAIGenerated===true）或 fieldId 为空的 → 允许覆盖/填充
            const generated = generatedIds[idx]
            if (generated && generated.fieldId && !usedIds.has(generated.fieldId)) {
              usedIds.add(generated.fieldId)
              return { ...m, fieldId: generated.fieldId, isAIGenerated: true }
            } else if (generated && generated.fieldId) {
              let uniqueId = generated.fieldId
              let suffix = 2
              while (usedIds.has(uniqueId)) {
                uniqueId = generated.fieldId + suffix
                suffix++
              }
              usedIds.add(uniqueId)
              return { ...m, fieldId: uniqueId, isAIGenerated: true }
            }
            return m
          })
        })
        setGenerationStatus('生成完成！')
        setTimeout(() => setGenerationStatus(''), 2000)
        setHasChanges(true)
      } else {
        setGenerationStatus('生成失败：' + (response.error || '未知错误'))
        setTimeout(() => setGenerationStatus(''), 3000)
      }
    } catch (err) {
      setGenerationStatus('生成失败：' + (err instanceof Error ? err.message : '未知错误'))
      setTimeout(() => setGenerationStatus(''), 3000)
    } finally {
      setIsGenerating(false)
    }
  }

  const handleSave = async () => {
    if (!currentTaskId) return

    setIsSaving(true)
    setError(null)

    try {
      const response = await saveMappings(
        currentTaskId,
        localMappings.map(({ sourceField, targetField, fieldType, fieldId, fieldGroup, isAIGenerated }) => ({
          sourceField,
          targetField,
          fieldType,
          fieldId,
          fieldGroup,
          isAIGenerated
        }))
      )

      if (response.success && response.data?.mappings) {
        setMappings(response.data.mappings)
        setMappingsTaskId(currentTaskId)
        setHasChanges(false)
      } else {
        setError(response.error || '保存失败')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setIsSaving(false)
    }
  }

  // 导出时自动保存映射关系（无需用户手动点"保存映射"）
  const handleAutoSaveAndExport = async () => {
    if (hasChanges && currentTaskId) {
      setAutoSavingForExport(true)
      try {
        const response = await saveMappings(
          currentTaskId,
          localMappings.map(({ sourceField, targetField, fieldType, fieldId, fieldGroup, isAIGenerated }) => ({
            sourceField,
            targetField,
            fieldType,
            fieldId,
            fieldGroup,
            isAIGenerated
          }))
        )
        if (response.success && response.data?.mappings) {
          setMappings(response.data.mappings)
          setMappingsTaskId(currentTaskId)
          setHasChanges(false)
        }
      } catch {
        // 静默失败，不影响导出流程
      } finally {
        setAutoSavingForExport(false)
      }
    }
    navigate('/export')
  }

  // 获取字段分组颜色
  const getGroupColor = (groupName: string) => {
    const colors: Record<string, string> = {
      'LeadBasicInfo': 'text-blue-600 border-blue-200',
      'LeadInfo': 'text-green-600 border-green-200',
      'ActivitiesAnalytics': 'text-purple-600 border-purple-200',
      'SystemFields': 'text-slate-600 border-slate-200',
    }
    if (colors[groupName]) return colors[groupName]
    const customColors = [
      'text-amber-600 border-amber-200',
      'text-rose-600 border-rose-200',
      'text-indigo-600 border-indigo-200',
      'text-teal-600 border-teal-200',
      'text-cyan-600 border-cyan-200',
    ]
    let hash = 0
    for (let i = 0; i < groupName.length; i++) hash = groupName.charCodeAt(i) + ((hash << 5) - hash)
    return customColors[Math.abs(hash) % customColors.length]
  }

  const getGroupDisplayName = (groupName: string) => {
    const found = allFieldGroups.find(g => g.name === groupName)
    return found?.displayName || groupName
  }

  // 过滤后的映射列表
  const filteredMappings = useMemo(() => {
    if (!showGroupFilter) return localMappings
    if (showGroupFilter === '__UNGROUPED__') {
      return localMappings.filter(m => !m.fieldGroup)
    }
    return localMappings.filter(m => m.fieldGroup === showGroupFilter)
  }, [localMappings, showGroupFilter])

    // 当前显示字段的 sourceField 列表（用于全选）
  const filteredFieldNames = useMemo(
    () => filteredMappings.map(m => m.sourceField),
    [filteredMappings]
  )

  // 是否全部选中
  const isAllSelected = filteredMappings.length > 0 && filteredMappings.every(m => selectedFields.has(m.sourceField))
  // 是否有选中
  const hasSelection = selectedFields.size > 0

  // 切换单个字段选中
  const toggleFieldSelection = (sourceField: string) => {
    setSelectedFields(prev => {
      const next = new Set(prev)
      if (next.has(sourceField)) {
        next.delete(sourceField)
      } else {
        next.add(sourceField)
      }
      return next
    })
  }

  // 全选/取消全选
  const toggleSelectAll = () => {
    if (isAllSelected) {
      // 取消全选：只清除当前筛选结果的选中状态
      setSelectedFields(prev => {
        const next = new Set(prev)
        filteredFieldNames.forEach(name => next.delete(name))
        return next
      })
    } else {
      // 全选：添加当前筛选结果的所有字段
      setSelectedFields(prev => {
        const next = new Set(prev)
        filteredFieldNames.forEach(name => next.add(name))
        return next
      })
    }
  }

  // 批量设置字段分组
  const handleBatchSetGroup = (groupName: string) => {
    setLocalMappings(prev => prev.map(m => {
      if (selectedFields.has(m.sourceField)) {
        return { ...m, fieldGroup: groupName }
      }
      return m
    }))
    setHasChanges(true)
    setShowBatchGroupDropdown(false)
  }

  // 批量新建分组
  const handleBatchAddGroup = () => {
    const name = batchNewGroupName.trim()
    if (!name) return
    const exists = allFieldGroups.some(g => g.displayName === name || g.name === name)
    if (exists) {
      const existing = allFieldGroups.find(g => g.displayName === name || g.name === name)
      if (existing) handleBatchSetGroup(existing.name)
      setBatchNewGroupName('')
      setBatchAddingGroup(false)
      return
    }
    const newGroup: FieldGroup = { name: 'custom_' + Date.now(), displayName: name }
    setCustomGroups(prev => [...prev, newGroup])
    handleBatchSetGroup(newGroup.name)
    setBatchNewGroupName('')
    setBatchAddingGroup(false)
  }

  // 批量清空分组
  const handleBatchClearGroup = () => {
    setLocalMappings(prev => prev.map(m => {
      if (selectedFields.has(m.sourceField)) {
        return { ...m, fieldGroup: '' }
      }
      return m
    }))
    setHasChanges(true)
  }

  // 删除自定义分组（带撤销功能）
  const handleDeleteCustomGroup = (groupName: string, groupDisplayName: string) => {
    // 记录当前状态用于撤销
    const prevCustomGroups = [...customGroups]
    const affectedMappings = localMappings.filter(m => m.fieldGroup === groupName)

    // 立即执行删除：移除分组 + 解除关联字段 + 关闭所有相关下拉框
    setCustomGroups(prev => prev.filter(g => g.name !== groupName))
    if (affectedMappings.length > 0) {
      setLocalMappings(prev => prev.map(m =>
        m.fieldGroup === groupName ? { ...m, fieldGroup: '' } : m
      ))
      setHasChanges(true)
    }
    // 同时清除分组筛选（如果正在筛选该分组）
    if (showGroupFilter === groupName) {
      setShowGroupFilter(null)
    }
    // 关闭所有下拉框，避免显示过期数据
    setShowGroupDropdown(null)
    setShowBatchGroupDropdown(false)

    // 弹出撤销 Toast（5秒倒计时）
    showUndoToast(
      `分组「${groupDisplayName}」已删除${affectedMappings.length > 0 ? `，${affectedMappings.length} 个字段已解除分组` : ''}`,
      () => {
        // 撤销操作：恢复分组和字段关联
        setCustomGroups(prevCustomGroups)
        if (affectedMappings.length > 0) {
          setLocalMappings(prevLocal => {
            const restoreMap = new Map(affectedMappings.map(m => [m.sourceField, m]))
            return prevLocal.map(m => {
              const restored = restoreMap.get(m.sourceField)
              return restored ? { ...m, fieldGroup: restored.fieldGroup } : m
            })
          })
        }
      }
    )
  }



  // 统计各分组字段数量（包含所有分组，即使为0）
  const groupStats = useMemo(() => {
    const stats: Record<string, number> = { __UNGROUPED__: 0 }
    // 初始化所有分组的统计，确保新增分组即使为0也能显示
    allFieldGroups.forEach(g => {
      stats[g.name] = 0
    })
    localMappings.forEach(m => {
      if (m.fieldGroup) {
        stats[m.fieldGroup] = (stats[m.fieldGroup] || 0) + 1
      } else {
        stats['__UNGROUPED__'] = (stats['__UNGROUPED__'] || 0) + 1
      }
    })
    return stats
  }, [localMappings, allFieldGroups])

  if (!currentFile || !(fieldAnalyses ?? []).length) {
    return null
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <button
            onClick={handleBack}
            className="p-2 rounded-lg bg-white/60 border border-slate-200 text-slate-700 hover:bg-white transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">字段映射</h1>
            <p className="text-sm text-slate-500 mt-1">
              配置源字段到目标系统字段的映射关系
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* ===== 第一步：自动填充（两个按钮是二选一的关系）===== */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400 font-medium hidden sm:inline">自动填充</span>
            <div className="flex items-center bg-slate-100/80 rounded-xl p-1 gap-1">
              {/* 智能匹配按钮 */}
              <button
                onClick={handleAutoMatchBuiltIn}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white text-slate-700 rounded-lg text-sm font-medium border border-slate-200 hover:border-blue-300 hover:text-blue-600 hover:shadow-sm transition-all"
                title="根据字段名自动匹配内置标准字段"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>智能匹配</span>
              </button>

              {/* 生成字段ID按钮 */}
              <button
                onClick={handleGenerateFieldIds}
                disabled={isGenerating}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${
                  isGenerating
                    ? 'bg-blue-50 text-blue-600 border-blue-200'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-purple-300 hover:text-purple-600 hover:shadow-sm'
                }`}
                title="调用AI为每个字段生成英文ID"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>生成中...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>AI生成ID</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* 提示词配置按钮 */}
          <button
            onClick={() => setShowPromptModal(true)}
            className="p-2.5 rounded-xl bg-white/60 border border-slate-200 text-slate-500 hover:bg-white hover:text-slate-700 transition-all"
            title="配置AI提示词"
          >
            <Settings className="w-4 h-4" />
          </button>

          {/* "保存映射"按钮已隐藏 - 导出时通过 handleAutoSaveAndExport 自动保存 */}

          <button
            onClick={handleAutoSaveAndExport}
            disabled={autoSavingForExport}
            className="flex items-center gap-2 px-5 py-2.5 bg-[#007aff] text-white rounded-xl font-medium transition-all shadow-[0_8px_20px_-4px_rgba(0,122,255,0.35)] disabled:opacity-70"
          >
            {autoSavingForExport ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                保存并导出...
              </>
            ) : (
              <>
                导出数据
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* 生成状态提示 */}
      {generationStatus && (
        <div className={`px-4 py-3 rounded-xl flex items-center gap-2 ${
          generationStatus.includes('失败') || generationStatus.includes('错误')
            ? 'bg-red-500/10 text-red-600 border border-red-500/30'
            : 'bg-green-500/10 text-green-600 border border-green-500/30'
        }`}>
          {generationStatus.includes('失败') ? (
            <AlertCircle className="w-4 h-4" />
          ) : (
            <Check className="w-4 h-4" />
          )}
          {generationStatus}
        </div>
      )}

      {/* 分组筛选 - sticky 固定在顶部导航下方 */}
      {localMappings.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap sticky top-[64px] bg-[#eef1f5]/95 backdrop-blur-md z-20 py-2 -mx-1 px-1">
          <span className="text-sm text-slate-500 mr-2">按分组筛选：</span>
          <button
            onClick={() => setShowGroupFilter(null)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${
              !showGroupFilter 
                ? 'bg-white text-blue-600 border border-slate-200 shadow-md' 
                : 'bg-white/50 text-slate-600 border border-slate-200'
            }`}
          >
            全部 ({localMappings.length})
          </button>
          {/* 未分组：如果有未分组字段才显示，选中时用明显的橙色高亮 */}
          {(groupStats['__UNGROUPED__'] || 0) > 0 && (
            <button
              onClick={() => setShowGroupFilter(showGroupFilter === '__UNGROUPED__' ? null : '__UNGROUPED__')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${
                showGroupFilter === '__UNGROUPED__'
                  ? 'bg-white text-orange-500 border border-orange-200 shadow-md'
                  : 'bg-white/50 text-slate-600 border border-slate-200'
              }`}
            >
              未分组 ({groupStats['__UNGROUPED__']})
            </button>
          )}
          {/* 仅显示有字段的分组（过滤掉计数为0的分组） */}
          {allFieldGroups.filter(group => (groupStats[group.name] || 0) > 0).map(group => {
            const isCustom = !FIELD_GROUPS.some(fg => fg.name === group.name)
            return (
              <button
                key={group.name}
                onClick={() => setShowGroupFilter(showGroupFilter === group.name ? null : group.name)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all flex items-center gap-1 ${
                  showGroupFilter === group.name
                    ? 'bg-white border border-slate-200 shadow-md ' + getGroupColor(group.name)
                    : 'bg-white/50 text-slate-600 border border-slate-200'
                }`}
              >
                {group.displayName} ({groupStats[group.name]})
                {isCustom && (
                  <span
                    onClick={(e) => {
                      e.stopPropagation()
                      handleDeleteCustomGroup(group.name, group.displayName)
                    }}
                    className="ml-0.5 w-3.5 h-3.5 rounded-full flex items-center justify-center hover:bg-red-100 text-slate-400 hover:text-red-500 transition-colors"
                    title={`删除分组「${group.displayName}」`}
                  >
                    <X className="w-2.5 h-2.5" />
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}

      {/* 批量操作栏 */}
      {hasSelection && (
        <div className="flex items-center gap-3 bg-white/75 backdrop-blur-xl border border-white/80 rounded-[28px] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.04)] px-4 py-3">
          <span className="text-sm text-slate-500">
            已选中 <span className="text-blue-600 font-bold">{selectedFields.size}</span> 个字段
          </span>
          <div className="w-px h-5 bg-slate-200" />
          {/* 批量设置分组 */}
          <div className="relative">
            <button
              ref={batchGroupButtonRef}
              onClick={() => {
                if (!showBatchGroupDropdown && batchGroupButtonRef.current) {
                  const rect = batchGroupButtonRef.current.getBoundingClientRect()
                  setBatchGroupDropdownPos({ top: rect.bottom + 4, left: rect.left })
                }
                setShowBatchGroupDropdown(!showBatchGroupDropdown)
              }}
              className="flex items-center gap-1 px-3 py-1.5 text-sm bg-white/60 hover:bg-white text-slate-700 rounded-lg border border-slate-200 transition-colors"
            >
              <Layers className="w-3.5 h-3.5" />
              批量设置分组
              <ChevronDown className={`w-3 h-3 transition-transform ${showBatchGroupDropdown ? 'rotate-180' : ''}`} />
            </button>
            {showBatchGroupDropdown ? createPortal(
              <div
                className="fixed bg-white border border-slate-200 rounded-xl shadow-xl z-[9999] min-w-[140px]"
                style={{ top: batchGroupDropdownPos.top, left: batchGroupDropdownPos.left }}
                onMouseDown={(e) => e.stopPropagation()}
                data-batch-group-dropdown
              >
                <div
                  onClick={() => { handleBatchClearGroup(); setShowBatchGroupDropdown(false) }}
                  className="px-3 py-2 text-xs text-slate-500 hover:bg-slate-50 cursor-pointer"
                >
                  清空分组
                </div>
                {allFieldGroups.map(g => {
                  const isCustom = !FIELD_GROUPS.some(fg => fg.name === g.name)
                  return (
                    <div
                      key={g.name}
                      onClick={isCustom ? undefined : () => handleBatchSetGroup(g.name)}
                      className={`px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer flex items-center justify-between group/item ${
                        isCustom ? 'text-slate-600' : 'text-slate-600'
                      }`}
                    >
                      {!isCustom ? (
                        <span onClick={() => handleBatchSetGroup(g.name)} className="flex-1">{g.displayName}</span>
                      ) : (
                        <>
                          <span
                            onClick={() => handleBatchSetGroup(g.name)}
                            className="flex-1"
                          >{g.displayName}</span>
                          <span
                            onClick={(e) => {
                              e.stopPropagation()
                              handleDeleteCustomGroup(g.name, g.displayName)
                              setShowBatchGroupDropdown(false)
                            }}
                            className="shrink-0 w-4 h-4 rounded flex items-center justify-center opacity-0 group-hover/item:opacity-100 text-slate-400 hover:text-red-500 hover:bg-red-50 transition-all"
                            title={`删除分组「${g.displayName}」`}
                          >
                            <X className="w-3 h-3" />
                          </span>
                        </>
                      )}
                    </div>
                  )
                })}
                <div className="border-t border-slate-200 p-2">
                  {batchAddingGroup ? (
                    <div className="flex items-center gap-1">
                      <input
                        autoFocus
                        value={batchNewGroupName}
                        onChange={e => setBatchNewGroupName(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') handleBatchAddGroup()
                          if (e.key === 'Escape') { setBatchAddingGroup(false); setBatchNewGroupName(''); setShowBatchGroupDropdown(false) }
                        }}
                        placeholder="分组名称..."
                        className="flex-1 px-2 py-1 text-xs bg-white/80 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-500"
                      />
                      <button
                        onClick={handleBatchAddGroup}
                        className="p-1 text-blue-600 hover:text-blue-500 shrink-0"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => { setBatchAddingGroup(true); setBatchNewGroupName('') }}
                      className="w-full px-2 py-1.5 text-xs text-blue-600 hover:bg-slate-50 rounded-lg flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      新建分组
                    </button>
                  )}
                </div>
              </div>, document.body) : null}
          </div>
          {/* 取消选择 */}
          <button
            onClick={() => setSelectedFields(new Set())}
            className="text-xs text-slate-500 hover:text-red-500 transition-colors"
          >
            取消选择
          </button>
        </div>
      )}

      {/* Mapping Table */}
      <div className="bg-white/75 backdrop-blur-xl border border-white/80 rounded-[28px] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.04)] overflow-hidden">
        <div className="overflow-x-auto" style={{ maxHeight: 'calc(100vh - 320px)' }}>
          <table className="w-full text-sm min-w-[800px]">
            <thead className="bg-[#f8fafc]">
              <tr>
                <th className="px-6 py-4 text-center font-medium text-slate-600 border-b border-slate-100 w-12 sticky top-0 z-20 bg-[#f8fafc] shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                  <div className="flex items-center justify-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={isAllSelected}
                      onChange={toggleSelectAll}
                      title={isAllSelected ? '取消全选当前结果' : '全选当前筛选结果'}
                      className="w-3.5 h-3.5 rounded border-slate-200 bg-white text-blue-600 focus:ring-0 focus:ring-offset-0 cursor-pointer accent-blue-600"
                    />
                    {hasSelection && (
                      <span className="text-xs text-blue-600 font-semibold whitespace-nowrap">
                        {selectedFields.size}
                      </span>
                    )}
                  </div>
                </th>
                <th className="px-6 py-4 text-left font-medium text-slate-600 border-b border-slate-100 min-w-[120px] sticky top-0 z-20 bg-[#f8fafc] shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                  源字段
                </th>
                <th className="px-6 py-4 text-center font-medium text-slate-600 border-b border-slate-100 w-10 sticky top-0 z-20 bg-[#f8fafc] shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                </th>
                <th className="px-6 py-4 text-left font-medium text-slate-600 border-b border-slate-100 min-w-[140px] sticky top-0 z-20 bg-[#f8fafc] shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                  目标字段
                </th>
                <th className="px-6 py-4 text-left font-medium text-slate-600 border-b border-slate-100 min-w-[140px] sticky top-0 z-20 bg-[#f8fafc] shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                  字段ID
                </th>
                <th className="px-6 py-4 text-left font-medium text-slate-600 border-b border-slate-100 min-w-[120px] sticky top-0 z-20 bg-[#f8fafc] shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                  字段分组
                </th>
                <th className="px-6 py-4 text-left font-medium text-slate-600 border-b border-slate-100 min-w-[180px] sticky top-0 z-20 bg-[#f8fafc] shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                  数据类型
                </th>
                <th className="px-6 py-4 text-left font-medium text-slate-600 border-b border-slate-100 min-w-[120px] sticky top-0 z-20 bg-[#f8fafc] shadow-[inset_0_-1px_0_rgba(226,232,240,1)]">
                  示例值
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredMappings.map((mapping, index) => {
                const fieldInfo = fieldAnalyses.find((f) => f.name === mapping.sourceField)
                const isMatched = !!mapping.fieldId
                
                return (
                  <tr
                    key={mapping.sourceField}
                    className={`border-b border-slate-100 transition-colors ${
                      isMatched ? 'hover:bg-emerald-500/5' : 'hover:bg-white/40'
                    }`}
                  >
                    <td className="px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        checked={selectedFields.has(mapping.sourceField)}
                        onChange={() => toggleFieldSelection(mapping.sourceField)}
                        className="w-3.5 h-3.5 rounded border-slate-200 bg-white text-blue-600 focus:ring-0 focus:ring-offset-0 cursor-pointer accent-blue-600"
                      />
                    </td>
                    <td className="px-3 py-3">
                      <span className={`font-mono block ${selectedFields.has(mapping.sourceField) ? 'text-blue-600' : 'text-slate-900'}`}>{mapping.sourceField}</span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className="text-slate-500">→</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        {/* 目标字段输入框 */}
                        <input
                          type="text"
                          value={mapping.targetField}
                          onChange={(e) =>
                            handleMappingChange(index, 'targetField', e.target.value)
                          }
                          className="w-full px-3 py-1.5 bg-white/80 border border-slate-200 rounded-lg text-slate-900 font-mono focus:outline-none focus:border-blue-500 transition-colors placeholder:text-slate-400"
                        />
                        {/* 内置字段快速选择 - 点击展开 */}
                        <div className="relative builtin-dropdown">
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              setOpenDropdownIndex(openDropdownIndex === index ? null : index)
                            }}
                            className="w-full px-3 py-1 bg-white/60 border border-slate-200 rounded-lg text-xs text-blue-600 hover:bg-white flex items-center justify-between"
                          >
                            <span>{selectedBuiltInFields[mapping.sourceField] ? '已匹配: ' + selectedBuiltInFields[mapping.sourceField] : '选择内置字段...'}</span>
                            <ChevronDown className={`w-3 h-3 transition-transform ${openDropdownIndex === index ? 'rotate-180' : ''}`} />
                          </button>
                          {/* 下拉选择框 - 阻止冒泡，避免滚动时关闭 */}
                          {openDropdownIndex === index && (
                            <div
                              className="absolute left-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-[70] w-64 max-h-[360px] overflow-y-auto"
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {FIELD_GROUPS.map(group => (
                                <div key={group.name}>
                                  <div className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border-b border-slate-200 sticky top-0 z-[71]">
                                    {group.displayName}
                                  </div>
                                  {(BUILT_IN_FIELDS_BY_GROUP[group.name] || []).map(field => (
                                    <button
                                      key={field.fieldName}
                                      onClick={() => {
                                        handleBuiltInFieldSelect(mapping.sourceField, field.fieldName)
                                        setOpenDropdownIndex(null)
                                      }}
                                      className={`w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center justify-between ${
                                        selectedBuiltInFields[mapping.sourceField] === field.fieldName 
                                          ? 'bg-blue-500/10 text-blue-600' 
                                          : 'text-slate-800'
                                      }`}
                                    >
                                      <span>{field.displayName}</span>
                                      <span className="text-xs text-slate-500">{field.fieldName}</span>
                                    </button>
                                  ))}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={mapping.fieldId || ''}
                          onChange={(e) =>
                            handleMappingChange(index, 'fieldId', e.target.value)
                          }
                          placeholder="英文字段ID"
                          className={`flex-1 min-w-0 px-3 py-1.5 font-mono text-sm rounded-lg border bg-white/80 focus:outline-none focus:border-blue-500 transition-colors ${
                            mapping.fieldId 
                              ? 'text-blue-600 border-blue-200' 
                              : 'text-slate-500 border-slate-200'
                          } placeholder:text-slate-400`}
                        />
                        {mapping.isAIGenerated && (
                          <span className="shrink-0 px-1.5 py-0.5 text-[10px] font-bold bg-[#6c5ce7]/10 text-[#6c5ce7] rounded-full leading-tight whitespace-nowrap" title="AI生成">
                            AI
                          </span>
                        )}
                        {(mapping.fieldId || mapping.fieldGroup) && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              handleClearMapping(index)
                            }}
                            title="清空字段ID和分组"
                            className="shrink-0 p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-red-500 transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 relative group-dropdown">
                      <button
                        ref={(el) => { groupButtonRefs.current[index] = el }}
                        onClick={(e) => {
                          e.stopPropagation()
                          if (showGroupDropdown === index) {
                            setShowGroupDropdown(null)
                          } else {
                            const rect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect()
                            setGroupDropdownPos({ top: rect.bottom + 4, left: rect.left })
                            setShowGroupDropdown(index)
                          }
                        }}
                        className={`w-full px-2.5 py-1.5 rounded-lg text-xs border transition-colors min-w-[120px] text-left flex items-center justify-between ${
                          mapping.fieldGroup
                            ? 'bg-white/80 ' + getGroupColor(mapping.fieldGroup)
                            : 'bg-white/60 border-slate-200 text-slate-600 hover:bg-white'
                        }`}
                      >
                        <span className="truncate">{mapping.fieldGroup ? getGroupDisplayName(mapping.fieldGroup) : '未分组（点击选择或新建）'}</span>
                        <ChevronDown className={`w-3 h-3 shrink-0 ml-1 transition-transform ${showGroupDropdown === index ? 'rotate-180' : ''}`} />
                      </button>
                      {showGroupDropdown === index && createPortal(
                        <div
                          className="fixed bg-white border border-slate-200 rounded-xl shadow-xl z-[9999] min-w-[140px] max-h-[320px] overflow-y-auto"
                          style={{ top: groupDropdownPos.top, left: groupDropdownPos.left }}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div
                            onClick={() => handleGroupSelect(index, '')}
                            className="px-3 py-2 text-xs text-slate-500 hover:bg-slate-50 cursor-pointer"
                          >
                            未分组
                          </div>
                          {allFieldGroups.map(g => {
                            const isCustom = !FIELD_GROUPS.some(fg => fg.name === g.name)
                            return (
                              <div
                                key={g.name}
                                className={`px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer flex items-center justify-between group/item ${
                                  mapping.fieldGroup === g.name ? 'bg-blue-500/10 text-blue-600' : 'text-slate-700'
                                }`}
                              >
                                <span
                                  onClick={() => handleGroupSelect(index, g.name)}
                                  className="flex-1"
                                >{g.displayName}</span>
                                {isCustom && (
                                  <span
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handleDeleteCustomGroup(g.name, g.displayName)
                                      setShowGroupDropdown(null)
                                    }}
                                    className="shrink-0 w-4 h-4 rounded flex items-center justify-center opacity-0 group-hover/item:opacity-100 text-slate-400 hover:text-red-500 hover:bg-red-50 transition-all"
                                    title={`删除分组「${g.displayName}」`}
                                  >
                                    <X className="w-3 h-3" />
                                  </span>
                                )}
                              </div>
                            )
                          })}
                          <div className="border-t border-slate-200 p-2 sticky bottom-0 bg-white">
                            {addingGroupIndex === index ? (
                              <div className="flex items-center gap-1">
                                <input
                                  autoFocus
                                  value={newGroupName}
                                  onChange={e => setNewGroupName(e.target.value)}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') handleAddCustomGroup(index)
                                    if (e.key === 'Escape') { setAddingGroupIndex(null); setNewGroupName('') }
                                  }}
                                  placeholder="自定义分组名..."
                                  className="flex-1 px-2 py-1 text-xs bg-white/80 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-500 placeholder:text-slate-400"
                                />
                                <button
                                  onClick={() => handleAddCustomGroup(index)}
                                  className="p-1 text-blue-600 hover:text-blue-500 shrink-0"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={(e) => { e.stopPropagation(); setAddingGroupIndex(index); setNewGroupName('') }}
                                className="w-full px-2 py-1.5 text-xs text-blue-600 hover:bg-slate-50 rounded-lg flex items-center gap-1"
                              >
                                <Plus className="w-3 h-3" />
                                新建自定义分组
                              </button>
                            )}
                          </div>
                        </div>
                      , document.body)}
                    </td>
                    <td className="px-4 py-3 min-w-[180px]">
                      <select
                        value={mapping.fieldType}
                        onChange={(e) =>
                          handleMappingChange(index, 'fieldType', e.target.value)
                        }
                        className="px-3 py-1.5 bg-white/80 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-500 transition-colors text-xs min-w-[160px]"
                      >
                        {TARGET_FIELD_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3 text-slate-500 font-mono text-xs max-w-32 truncate">
                      {fieldInfo?.sampleValues[0] || '-'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {/* 空状态 */}
        {filteredMappings.length === 0 && (
          <div className="py-12 text-center text-slate-500">
            <Layers className="w-12 h-12 mx-auto mb-3 opacity-50" />
            <p>当前分组下没有字段</p>
          </div>
        )}
      </div>

      {/* 统计信息 */}
      <div className="flex items-center gap-6 text-sm text-slate-500">
        <span>总计 {localMappings.length} 个字段</span>
        <span>已匹配 {localMappings.filter(m => m.fieldId).length} 个</span>
        <span>未匹配 {localMappings.filter(m => !m.fieldId).length} 个</span>
      </div>

      {/* AI 提示词配置弹窗 */}
      {showPromptModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl border border-white/80 w-full max-w-3xl max-h-[80vh] flex flex-col shadow-[0_8px_24px_-8px_rgba(0,0,0,0.04)]">
            <div className="flex items-center justify-between p-6 border-b border-slate-200">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-[#6c5ce7]/10">
                  <Settings className="w-5 h-5 text-[#6c5ce7]" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">AI 提示词配置</h2>
                  <p className="text-sm text-slate-500 mt-0.5">自定义 AI 生成字段 ID 时的系统提示词</p>
                </div>
              </div>
              <button
                onClick={() => setShowPromptModal(false)}
                className="p-2 rounded-lg hover:bg-slate-50 text-slate-500 hover:text-slate-900 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-6">
              <div className="mb-4">
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  系统提示词（System Prompt）
                </label>
                <p className="text-xs text-slate-500 mb-3">
                  提示词将影响 AI 生成的字段 ID 风格。默认扮演 B2B 数字化营销咨询顾问角色。
                </p>
                <textarea
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  rows={16}
                  className="w-full px-4 py-3 bg-white/80 border border-slate-200 rounded-xl text-slate-900 font-mono text-sm focus:outline-none focus:border-blue-500 resize-none placeholder:text-slate-400"
                  placeholder="输入你的自定义提示词..."
                />
              </div>

              {/* 历史版本面板 */}
              <div className="mb-4">
                <button
                  onClick={() => setShowHistoryPanel(!showHistoryPanel)}
                  className="flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#6c5ce7] transition-colors"
                >
                  <History className={`w-4 h-4 ${showHistoryPanel ? 'text-[#6c5ce7]' : ''}`} />
                  历史版本
                  {promptHistory.length > 0 && (
                    <span className="px-1.5 py-0.5 text-xs bg-[#6c5ce7]/10 text-[#6c5ce7] rounded-full font-mono">
                      {promptHistory.length}/3
                    </span>
                  )}
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showHistoryPanel ? 'rotate-180' : ''}`} />
                </button>

                {showHistoryPanel && (
                  <div className="mt-2 space-y-2">
                    {promptHistory.length === 0 ? (
                      <p className="text-xs text-slate-400 py-3 text-center bg-slate-50/60 rounded-lg">
                        暂无历史版本，保存自定义提示词后将在此显示
                      </p>
                    ) : (
                      promptHistory.map((v, i) => (
                        <div
                          key={i}
                          className="group flex items-start gap-3 p-3 bg-white/80 border border-slate-200/80 rounded-lg hover:border-[#6c5ce7]/30 transition-colors"
                        >
                          <div className="flex-1 min-w-0 cursor-pointer" onClick={() => handleRestorePromptVersion(v)}>
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-xs font-medium text-[#6c5ce7]">版本 {i + 1}</span>
                              <span className="text-xs text-slate-400">
                                {new Date(v.savedAt).toLocaleString('zh-CN', {
                                  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
                                })}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 line-clamp-2 font-mono">{v.label}</p>
                          </div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              handleRestorePromptVersion(v)
                            }}
                            className="shrink-0 px-2.5 py-1 text-xs bg-[#6c5ce7]/10 text-[#6c5ce7] rounded-md opacity-0 group-hover:opacity-100 hover:bg-[#6c5ce7]/20 transition-all"
                          >
                            恢复
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              <div className="bg-white/60 border border-white/70 rounded-[20px] p-4">
                <h3 className="text-sm font-medium text-slate-700 mb-2">提示词编写建议</h3>
                <ul className="text-xs text-slate-500 space-y-1.5">
                  <li>• 明确角色定义：让 AI 扮演特定领域的专家</li>
                  <li>• 说明命名规范：如 camelCase、snake_case、最大长度等</li>
                  <li>• 提供示例：展示期望的输入输出格式</li>
                  <li>• 强调术语一致性：同类字段使用相同词根</li>
                  <li>• 说明输出格式：如必须返回 JSON 数组</li>
                </ul>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 p-6 border-t border-slate-200">
              <button
                onClick={() => {
                  setSystemPrompt(DEFAULT_SYSTEM_PROMPT)
                  setPromptSaveStatus('')
                }}
                className="px-4 py-2 text-slate-500 hover:text-slate-900 transition-colors text-sm"
              >
                恢复默认
              </button>
              <button
                onClick={() => {
                  try {
                    // 1. 保存当前提示词
                    localStorage.setItem('ai_field_id_system_prompt', systemPrompt)
                    setPromptSaveStatus('saved')
                    setTimeout(() => setPromptSaveStatus(''), 2000)

                    // 2. 将当前版本推入历史（最多保留3个）
                    if (systemPrompt.trim() && systemPrompt !== DEFAULT_SYSTEM_PROMPT) {
                      const newVersion: PromptVersion = {
                        content: systemPrompt,
                        savedAt: new Date().toISOString(),
                        label: systemPrompt.replace(/\n/g, ' ').trim().slice(0, 40) + (systemPrompt.length > 40 ? '...' : '')
                      }
                      setPromptHistory(prev => {
                        // 去重：如果内容相同则不重复添加
                        if (prev.some(v => v.content === systemPrompt)) return prev
                        const updated = [newVersion, ...prev]
                        return updated.slice(0, 3)  // 只保留最新3个
                      })
                    }
                  } catch {
                    setPromptSaveStatus('error')
                  }
                }}
                className="px-5 py-2.5 bg-[#007aff] text-white rounded-xl font-medium transition-all shadow-[0_8px_20px_-4px_rgba(0,122,255,0.35)] flex items-center gap-2"
              >
                <Save className="w-4 h-4" />
                保存提示词
              </button>
              <button
                onClick={() => {
                  setShowPromptModal(false)
                  setPromptSaveStatus('')
                }}
                className="px-5 py-2.5 bg-white/60 border border-slate-200 text-slate-700 rounded-xl font-medium hover:bg-white transition-all"
              >
                关闭
              </button>
              {promptSaveStatus === 'saved' && (
                <span className="text-xs text-green-600 flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  已保存
                </span>
              )}
              {promptSaveStatus === 'error' && (
                <span className="text-xs text-red-600">保存失败，请检查浏览器存储设置</span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
