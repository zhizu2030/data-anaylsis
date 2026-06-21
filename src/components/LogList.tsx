import { CheckCircle2, XCircle, AlertCircle, Info, Loader2 } from 'lucide-react'
import type { LogEntry } from '@/types'

interface LogListProps {
  logs: LogEntry[]
  compact?: boolean
}

const statusConfig = {
  success: {
    icon: CheckCircle2,
    color: 'text-green-600',
    bgColor: 'bg-green-500/10'
  },
  error: {
    icon: XCircle,
    color: 'text-red-600',
    bgColor: 'bg-red-500/10'
  },
  pending: {
    icon: Loader2,
    color: 'text-amber-600',
    bgColor: 'bg-amber-500/10'
  },
  info: {
    icon: Info,
    color: 'text-blue-600',
    bgColor: 'bg-blue-500/10'
  }
}

const stepLabels: Record<string, string> = {
  file_upload: '文件上传',
  file_parse: '文件解析',
  field_analysis: '字段分析',
  mapping: '字段映射',
  export: '数据导出'
}

export default function LogList({ logs = [], compact = false }: LogListProps) {
  if (!logs || !logs.length) {
    return (
      <div className="text-center py-8 text-slate-500">
        暂无日志记录
      </div>
    )
  }


  return (
    <div className="space-y-1">
      {logs.map((log, index) => {
        if (!log) return null
        const config = statusConfig[log.status as keyof typeof statusConfig] || statusConfig.info
        const Icon = config.icon
        const isAnimating = log.status === 'pending'

        return (
          <div
            key={log.id || index}
            className={`
              flex items-start gap-3 p-3 rounded-lg transition-all duration-300
              ${config.bgColor}
              ${compact ? '' : 'hover:bg-white/50'}
            `}
            style={{
              animationDelay: `${index * 50}ms`
            }}
          >
            <Icon className={`w-4 h-4 mt-0.5 flex-shrink-0 ${config.color} ${isAnimating ? 'animate-spin' : ''}`} />

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-medium text-slate-500">
                  {stepLabels[log.step] || log.step}
                </span>
                <span className={`text-xs ${config.color}`}>
                  {log.status === 'success' ? '成功' : log.status === 'error' ? '失败' : log.status === 'pending' ? '处理中' : '信息'}
                </span>
              </div>
              <p className={`text-sm mt-0.5 ${compact ? 'text-slate-500' : 'text-slate-700'}`}>
                {log.message}
              </p>
              {log.timestamp && !compact && (
                <p className="text-xs text-slate-400 mt-1">
                  {new Date(log.timestamp).toLocaleString('zh-CN')}
                </p>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
