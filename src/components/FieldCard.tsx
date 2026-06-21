import { CheckCircle2, AlertCircle, HelpCircle, Sparkles, Hash, List, BarChart3, Info } from 'lucide-react'
import type { FieldAnalysis } from '@/types'

interface FieldCardProps {
  field: FieldAnalysis
}

const typeColors: Record<string, string> = {
  string: 'bg-blue-500/10 text-blue-600 border-blue-500/30',
  integer: 'bg-green-500/10 text-green-600 border-green-500/30',
  float: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30',
  boolean: 'bg-purple-500/10 text-purple-600 border-purple-500/30',
  datetime: 'bg-amber-500/10 text-amber-600 border-amber-500/30',
  unknown: 'bg-slate-500/10 text-slate-600 border-slate-500/30'
}

const statusIcons = {
  high: CheckCircle2,
  medium: AlertCircle,
  low: HelpCircle
}

export default function FieldCard({ field }: FieldCardProps) {
  const safeValues = Array.isArray(field?.sampleValues) ? field.sampleValues : []
  const safeAllUnique = Array.isArray(field?.allUniqueValues) ? field.allUniqueValues : []
  const confidenceLevel =
    (field?.confidence ?? 0) >= 0.9 ? 'high' : (field?.confidence ?? 0) >= 0.7 ? 'medium' : 'low'
  const StatusIcon = statusIcons[confidenceLevel]

  const typeColorClass = typeColors[field?.aiDetectedType || 'unknown'] || typeColors.unknown

  const totalCount = field.totalCount ?? 0
  const uniqueCount = field.uniqueCount ?? 0
  const uniquePercent = field.uniquePercent ?? 0
  const nullCount = field.nullCount ?? 0

  const confidenceColorClass =
    confidenceLevel === 'high'
      ? 'text-green-600'
      : confidenceLevel === 'medium'
        ? 'text-amber-600'
        : 'text-slate-500'

  return (
    <div className="bg-white/75 backdrop-blur-xl border border-white/80 rounded-[28px] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.04)] p-5 hover:border-slate-200 transition-colors">
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-blue-500" />
          <h4 className="font-medium text-slate-900">{field.name}</h4>
        </div>
        <div className="relative group">
          <div className="flex items-center gap-1 text-xs">
            <StatusIcon className={`w-3.5 h-3.5 ${confidenceColorClass}`} />
            <span className={confidenceColorClass}>
              {(field.confidence * 100).toFixed(0)}%
            </span>
          </div>
          {/* Tooltip */}
          <div className="absolute right-0 top-full mt-2 w-48 p-3 bg-white/90 border border-white/80 rounded-lg shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-10">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 mb-1">
              <Info className="w-4 h-4 text-blue-500" />
              类型推断置信度
            </div>
            <p className="text-xs text-slate-500">
              系统对该字段类型判断的确定程度。数值越高，类型判断越可靠。
            </p>
            <div className="mt-2 pt-2 border-t border-slate-100 text-xs space-y-1">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3 h-3 text-green-600" />
                <span className="text-green-600">≥90% 高置信度</span>
              </div>
              <div className="flex items-center gap-2">
                <AlertCircle className="w-3 h-3 text-amber-600" />
                <span className="text-amber-600">70%-90% 中等置信度</span>
              </div>
              <div className="flex items-center gap-2">
                <HelpCircle className="w-3 h-3 text-slate-500" />
                <span className="text-slate-500">&lt;70% 低置信度</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        <span
          className={`px-2.5 py-1 rounded-md text-xs font-medium border ${typeColorClass}`}
        >
          {field.aiDetectedFormat}
        </span>
        {field.originalType !== field.aiDetectedType && (
          <span className="px-2.5 py-1 rounded-md text-xs font-medium bg-white/60 border border-white/70 text-slate-500">
            原类型: {field.originalType}
          </span>
        )}
      </div>

      {/* 统计信息 */}
      <div className="grid grid-cols-2 gap-2 mb-4 text-xs">
        <div className="flex items-center gap-1.5 text-slate-500">
          <Hash className="w-3.5 h-3.5" />
          <span>总记录: {totalCount.toLocaleString()}</span>
        </div>
        <div className="flex items-center gap-1.5 text-slate-500">
          <List className="w-3.5 h-3.5" />
          <span>唯一值: {uniqueCount.toLocaleString()}</span>
        </div>
        <div className="flex items-center gap-1.5 text-slate-500">
          <BarChart3 className="w-3.5 h-3.5" />
          <span>占比: {uniquePercent}%</span>
        </div>
        {nullCount > 0 && (
          <div className="flex items-center gap-1.5 text-slate-500">
            <span>空值: {nullCount.toLocaleString()}</span>
          </div>
        )}
      </div>

      {/* 唯一值占比 < 1% 时列出全部 */}
      {safeAllUnique.length > 0 && (
        <div className="mb-4 p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg">
          <p className="text-xs font-medium text-amber-600 mb-2">
            全部选项值（共 {safeAllUnique.length} 个，占比 {uniquePercent}%）
          </p>
          <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
            {safeAllUnique.map((value, idx) => (
              <span
                key={idx}
                className="px-2 py-0.5 rounded bg-amber-500/10 text-xs text-amber-700 font-mono max-w-[200px] truncate"
                title={value}
              >
                {value}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* 示例值 */}
      {safeValues.length > 0 && safeAllUnique.length === 0 && (
        <div className="space-y-1.5">
          <p className="text-xs text-slate-500">示例值</p>
          <div className="flex flex-wrap gap-1.5">
            {safeValues.slice(0, 5).map((value, idx) => (
              <span
                key={idx}
                className="px-2 py-0.5 rounded bg-white/60 border border-white/70 text-xs text-slate-700 font-mono max-w-[150px] truncate"
                title={value}
              >
                {value}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
