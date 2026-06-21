import { useEffect, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Download, Loader2, FileOutput, FileJson, FileSpreadsheet, FileCode, Layers, ArrowRight, Eye } from 'lucide-react'
import { useStore } from '@/store'
import { exportDataStreaming } from '@/services/api'
import type { ExportFormat } from '@/types'

const formatOptions: { value: ExportFormat; label: string; icon: typeof FileJson; description: string }[] = [
  {
    value: 'csv',
    label: 'CSV',
    icon: FileCode,
    description: '适用于数据交换和导入'
  },
  {
    value: 'xlsx',
    label: 'Excel',
    icon: FileSpreadsheet,
    description: '适用于 Excel 和数据分析'
  },
  {
    value: 'json',
    label: 'JSON',
    icon: FileJson,
    description: '适用于 API 和 Web 应用'
  },
  {
    value: 'sql',
    label: 'SQL',
    icon: FileOutput,
    description: '适用于数据库直接导入'
  }
]

export default function Export() {
  const navigate = useNavigate()
  const [isExporting, setIsExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState('')
  const [tableName, setTableName] = useState('import_data')
  const [includeMappingSheet, setIncludeMappingSheet] = useState(false)

  const {
    currentFile,
    currentTaskId,
    exportFormat,
    setExportFormat,
    fieldOptionMerges,
    mappings,
    fieldAnalyses,
    setError,
    showToast
  } = useStore()

  useEffect(() => {
    if (!currentFile || !currentTaskId) {
      showToast('请先完成数据分析，再导出数据', 'warning')
      return
    }
  }, [currentFile, currentTaskId])

  const handleBack = () => {
    if (window.history.length > 1) {
      window.history.back()
    } else {
      navigate('/mapping')
    }
  }

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    // 延迟释放 URL，确保浏览器已开始下载
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const handleExport = async () => {
    if (!currentFile || !currentTaskId) return

    setIsExporting(true)
    setExportProgress('正在准备导出...')
    setError(null)

    try {
      const hasMappings = Array.isArray(mappings) && mappings.length > 0
      const hasOptionMerges = fieldOptionMerges && Object.keys(fieldOptionMerges).length > 0

      const result = await exportDataStreaming(
        currentFile.fileId,
        currentTaskId,
        exportFormat,
        tableName,
        {
          fieldOptionMerges: hasOptionMerges ? fieldOptionMerges : undefined,
          mappings: hasMappings ? mappings as any : undefined,
          includeMappingSheet: includeMappingSheet && hasMappings
        },
        (msg) => setExportProgress(msg)
      )

      if (result.success && result.blob) {
        setExportProgress('正在下载文件...')
        // 直接下载 Blob（流式获取，不经过 base64）
        downloadBlob(result.blob, result.filename || `export.${exportFormat}`)
        showToast('导出成功', 'success')
      } else {
        setError(result.error || '导出失败')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出失败')
    } finally {
      setIsExporting(false)
      setExportProgress('')
    }
  }

  if (!currentFile) {
    return null
  }

  const hasMappings = Array.isArray(mappings) && mappings.length > 0

  // ── 清洗效果对比数据：从实际映射/选项合并/字段分析中动态生成 ──
  const comparisonData = useMemo(() => {
    if (!mappings || mappings.length === 0) return []

    // 优先选取有选项合并的字段，其次选有字段ID映射的字段，最多展示6个
    const withScore = mappings.map(m => {
      const mergeMap = fieldOptionMerges[m.sourceField] || {}
      const mergedCount = Object.keys(mergeMap).filter(k => mergeMap[k] !== k).length
      const hasFieldId = !!m.fieldId
      const hasMapping = m.targetField !== m.sourceField
      let score = 0
      if (mergedCount > 0) score += 100
      if (hasFieldId) score += 50
      if (hasMapping) score += 30
      return { mapping: m, mergeMap, mergedCount, score }
    })
    withScore.sort((a, b) => b.score - a.score)

    return withScore.slice(0, 6).map(({ mapping, mergeMap, mergedCount }) => {
      const fieldAnalysis = fieldAnalyses.find(f => f.name === mapping.sourceField)
      const rawSamples = (fieldAnalysis?.sampleValues || []).slice(0, 3)

      // 应用选项合并后的值
      const cleanedSamples = rawSamples.map(v => {
        const merged = mergeMap[v]
        return merged && merged !== v ? merged : v
      })

      // 统计有哪些值被合并了
      const mergeChanges: { from: string; to: string }[] = []
      Object.entries(mergeMap).forEach(([source, target]) => {
        if (source !== target) {
          mergeChanges.push({ from: source, to: target })
        }
      })

      return {
        sourceField: mapping.sourceField,
        targetField: mapping.targetField,
        fieldId: mapping.fieldId || '',
        fieldType: mapping.fieldType,
        rawSamples,
        cleanedSamples,
        mergeChanges,
        mergedCount
      }
    })
  }, [mappings, fieldOptionMerges, fieldAnalyses])

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap:4">
          <button
            onClick={handleBack}
            className="p-2 rounded-lg bg-white/60 border border-slate-200 text-slate-700 hover:bg-white transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">导出数据</h1>
            <p className="text-sm text-slate-500 mt-1">
              选择导出格式并下载数据文件
            </p>
          </div>
        </div>

        <button
          onClick={handleExport}
          disabled={isExporting}
          className="flex items-center gap-2 px-5 py-2.5 bg-[#007aff] text-white rounded-[28px] font-medium hover:bg-[#0066cc] transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_8px_20px_-4px_rgba(0,122,255,0.35)]"
        >
          {isExporting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {exportProgress || '导出中...'}
            </>
          ) : (
            <>
              <Download className="w-4 h-4" />
              立即导出
            </>
          )}
        </button>
      </div>

      {/* File Info */}
      <div className="bg-white/60 border border-white/70 rounded-[20px] p-4 flex items-center gap-4">
        <div className="w-10 h-10 rounded-lg bg-blue-500/10 flex items-center justify-center">
          <FileOutput className="w-5 h-5 text-blue-500" />
        </div>
        <div>
          <p className="font-medium text-slate-700">{currentFile.filename}</p>
          <p className="text-sm text-slate-500">
            {(currentFile.rowCount ?? 0).toLocaleString()} 行 · {(currentFile.columns ?? []).length} 列
          </p>
        </div>
      </div>

      {/* Format Selection */}
      <div className="space-y-4">
        <h2 className="text-lg font-medium text-slate-700">选择导出格式</h2>
        <div className="grid grid-cols-4 gap-4">
          {formatOptions.map((option) => {
            const Icon = option.icon
            const isSelected = exportFormat === option.value
            return (
              <button
                key={option.value}
                onClick={() => setExportFormat(option.value)}
                className={`
                  p-4 rounded-[20px] border text-left transition-all
                  ${isSelected
                    ? 'border-blue-500 bg-blue-500/10'
                    : 'border-white/70 bg-white/60 hover:border-slate-200'
                  }
                `}
              >
                <div className="flex items-center gap-3 mb-2">
                  <Icon className={`w-5 h-5 ${isSelected ? 'text-blue-500' : 'text-slate-500'}`} />
                  <span className={`font-medium ${isSelected ? 'text-blue-500' : 'text-slate-700'}`}>
                    {option.label}
                  </span>
                </div>
                <p className="text-sm text-slate-500">{option.description}</p>
              </button>
            )
          })}
        </div>
      </div>

      {/* Options */}
      <div className="space-y-4">
        <h2 className="text-lg font-medium text-slate-700">导出选项</h2>

        {/* 表名称 */}
        {exportFormat === 'sql' && (
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-600">
              表名称
            </label>
            <input
              type="text"
              value={tableName}
              onChange={(e) => setTableName(e.target.value)}
              className="w-full max-w-md px-4 py-2.5 bg-white/80 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-blue-500 transition-colors"
              placeholder="输入名称"
            />
          </div>
        )}

        {/* 同时导出字段映射关系 */}
        {hasMappings && (
          <label className="flex items-center gap-3 p-4 bg-white/60 border border-white/70 rounded-[20px] cursor-pointer hover:bg-white/80 transition-colors">
            <input
              type="checkbox"
              checked={includeMappingSheet}
              onChange={(e) => setIncludeMappingSheet(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-500 focus:ring-blue-500"
            />
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-slate-500" />
              <div>
                <p className="text-sm font-medium text-slate-700">同时导出字段映射关系</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  {exportFormat === 'xlsx'
                    ? '将在 Excel 中新增"字段映射"工作表'
                    : '将额外下载一个字段映射文件'}
                </p>
              </div>
            </div>
          </label>
        )}

        {/* 提示：有选项映射时会自动应用 */}
        {fieldOptionMerges && Object.keys(fieldOptionMerges).length > 0 && (
          <div className="p-3 bg-amber-50/80 border border-amber-200/60 rounded-xl">
            <p className="text-xs text-amber-700">
              ✓ 已配置的选项映射将在导出时自动应用（共 {Object.keys(fieldOptionMerges).length} 个字段）
            </p>
          </div>
        )}
      </div>

      {/* 清洗效果对比 */}
      {comparisonData.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Eye className="w-5 h-5 text-slate-600" />
            <h2 className="text-lg font-medium text-slate-700">清洗效果对比</h2>
            <span className="text-xs text-slate-400">展示前 6 个有代表性的字段</span>
          </div>

          <div className="space-y-3">
            {comparisonData.map((item, idx) => {
              const hasFieldMapping = item.targetField !== item.sourceField
              const hasOptionMerge = item.mergedCount > 0
              const hasFieldId = !!item.fieldId
              const hasAnyChange = hasFieldMapping || hasOptionMerge || hasFieldId

              return (
                <div
                  key={idx}
                  className="bg-white/60 border border-white/70 rounded-[20px] overflow-hidden"
                >
                  {/* 字段标题行 */}
                  <div className="flex items-center gap-3 px-4 py-2.5 bg-slate-50/80 border-b border-slate-100">
                    <span className="text-xs font-mono text-slate-500">#{idx + 1}</span>
                    <span className="font-medium text-slate-800 text-sm">{item.sourceField}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                    <span className="font-medium text-blue-600 text-sm">{item.targetField}</span>
                    {item.fieldId && (
                      <span className="px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-600 text-xs font-mono border border-blue-500/20">
                        {item.fieldId}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-xs border border-slate-200">
                      {item.fieldType}
                    </span>
                  </div>

                  {/* 对比内容 */}
                  <div className="grid grid-cols-2 divide-x divide-slate-100">
                    {/* 清洗前 */}
                    <div className="p-4">
                      <div className="flex items-center gap-1.5 mb-3">
                        <span className="w-2 h-2 rounded-full bg-rose-400" />
                        <span className="text-xs font-medium text-rose-600">清洗前</span>
                        <span className="text-xs text-slate-400">原始数据</span>
                      </div>
                      <div className="space-y-1.5">
                        {/* 字段名 */}
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-400 w-12 shrink-0">字段名</span>
                          <span className="text-xs font-mono text-slate-700 px-2 py-0.5 bg-slate-100 rounded">
                            {item.sourceField}
                          </span>
                        </div>
                        {/* 示例值 */}
                        {item.rawSamples.map((val, i) => (
                          <div key={i} className="flex items-center gap-2">
                            <span className="text-xs text-slate-400 w-12 shrink-0">值{i + 1}</span>
                            <span className={`text-xs font-mono px-2 py-0.5 rounded border ${
                              item.mergeChanges.some(c => c.from === val)
                                ? 'bg-rose-50 text-rose-700 border-rose-200 line-through'
                                : 'bg-slate-50 text-slate-600 border-slate-100'
                            }`}>
                              {String(val).length > 30 ? String(val).slice(0, 30) + '...' : String(val)}
                            </span>
                          </div>
                        ))}
                        {item.rawSamples.length === 0 && (
                          <span className="text-xs text-slate-400 italic">暂无示例值</span>
                        )}
                      </div>
                    </div>

                    {/* 清洗后 */}
                    <div className="p-4 bg-emerald-50/20">
                      <div className="flex items-center gap-1.5 mb-3">
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                        <span className="text-xs font-medium text-emerald-700">清洗后</span>
                        <span className="text-xs text-slate-400">导出数据</span>
                      </div>
                      <div className="space-y-1.5">
                        {/* 字段名 */}
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-400 w-12 shrink-0">字段名</span>
                          <span className="text-xs font-mono text-blue-600 px-2 py-0.5 bg-blue-500/10 rounded border border-blue-500/20">
                            {item.fieldId || item.targetField}
                          </span>
                          {hasFieldMapping && (
                            <ArrowRight className="w-3 h-3 text-emerald-500" />
                          )}
                        </div>
                        {/* 示例值 */}
                        {item.cleanedSamples.map((val, i) => {
                          const rawVal = item.rawSamples[i]
                          const wasMerged = item.mergeChanges.some(c => c.from === rawVal && c.to === val)
                          return (
                            <div key={i} className="flex items-center gap-2">
                              <span className="text-xs text-slate-400 w-12 shrink-0">值{i + 1}</span>
                              <span className={`text-xs font-mono px-2 py-0.5 rounded border ${
                                wasMerged
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300 font-medium'
                                  : 'bg-slate-50 text-slate-600 border-slate-100'
                              }`}>
                                {String(val).length > 30 ? String(val).slice(0, 30) + '...' : String(val)}
                              </span>
                              {wasMerged && (
                                <span className="text-[10px] text-emerald-500 font-medium">已归一</span>
                              )}
                            </div>
                          )
                        })}
                        {item.cleanedSamples.length === 0 && (
                          <span className="text-xs text-slate-400 italic">暂无示例值</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 选项合并汇总 */}
                  {hasOptionMerge && (
                    <div className="px-4 py-2.5 bg-amber-50/60 border-t border-amber-100">
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="text-xs font-medium text-amber-700">
                          选项归一化 ({item.mergedCount} 项)
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {item.mergeChanges.slice(0, 8).map((change, i) => (
                          <span key={i} className="inline-flex items-center gap-1 text-xs">
                            <span className="px-1.5 py-0.5 bg-rose-50 text-rose-600 rounded font-mono border border-rose-200 line-through">
                              {change.from.length > 15 ? change.from.slice(0, 15) + '...' : change.from}
                            </span>
                            <ArrowRight className="w-2.5 h-2.5 text-slate-400" />
                            <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 rounded font-mono border border-emerald-200 font-medium">
                              {change.to.length > 15 ? change.to.slice(0, 15) + '...' : change.to}
                            </span>
                          </span>
                        ))}
                        {item.mergeChanges.length > 8 && (
                          <span className="text-xs text-slate-400">
                            +{item.mergeChanges.length - 8} 项
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 无变化提示 */}
                  {!hasAnyChange && (
                    <div className="px-4 py-2 bg-slate-50/60 border-t border-slate-100">
                      <span className="text-xs text-slate-400">该字段无需清洗，原样导出</span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Export Button */}
      <div className="pt-6 border-t border-slate-100">
        <button
          onClick={handleExport}
          disabled={isExporting}
          className="flex items-center gap-3 px-8 py-4 bg-[#007aff] text-white rounded-[28px] font-medium text-lg hover:bg-[#0066cc] transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_8px_20px_-4px_rgba(0,122,255,0.35)]"
        >
          {isExporting ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              {exportProgress || '导出中...'}
            </>
          ) : (
            <>
              <Download className="w-5 h-5" />
              下载 {formatOptions.find((f) => f.value === exportFormat)?.label} 文件
            </>
          )}
        </button>
      </div>
    </div>
  )
}
