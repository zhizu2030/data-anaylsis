import { useState, useEffect, useRef } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Database, ArrowRight, ArrowLeft, Clock, FileSpreadsheet, CheckCircle, RefreshCw, Trash2 } from 'lucide-react'
import FileUpload from '@/components/FileUpload'
import { useStore } from '@/store'
import { getRecentFiles, getFields, deleteRecentFile } from '@/services/api'
import type { RecentFile } from '@/types'

function cx(...args: (string | false | undefined | null)[]) {
  return args.filter(a => !!a).join(' ')
}

export default function Upload() {
  const recentFilesRaw = useStore(s => s.recentFiles)
  const recentFiles: RecentFile[] = Array.isArray(recentFilesRaw) ? recentFilesRaw : []
  const setRecentFiles = useStore(s => s.setRecentFiles)
  const currentFile = useStore(s => s.currentFile)
  const setCurrentFile = useStore(s => s.setCurrentFile)
  const setCurrentTaskId = useStore(s => s.setCurrentTaskId)
  const showToast = useStore(s => s.showToast)
  const showUndoToast = useStore(s => s.showUndoToast)
  const navigate = useNavigate()

  const hasFile = currentFile !== null
  const [selectingId, setSelectingId] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const hasFetchedRef = useRef(false)

  useEffect(() => {
    if (!hasFetchedRef.current && recentFiles.length === 0) {
      hasFetchedRef.current = true
      refreshRecentFiles()
    }
  }, [recentFiles.length])

  const refreshRecentFiles = async () => {
    setRefreshing(true)
    try {
      const res = await getRecentFiles(5)
      if (res.success && res.data) {
        setRecentFiles(res.data.files)
      }
    } finally {
      setRefreshing(false)
    }
  }

  const handleSelectRecent = async (file: RecentFile) => {
    if (file.taskId) {
      setCurrentFile({
        fileId: file.fileId,
        taskId: file.taskId,
        filename: file.filename,
        size: file.size,
        rowCount: file.rowCount,
        columns: file.columns
      })
      setCurrentTaskId(file.taskId)
      return
    }

    setSelectingId(file.fileId)
    try {
      const res = await getFields(file.fileId)
      if (res.success && res.data) {
        const d = res.data
        const tid = d.taskId || ''
        setCurrentFile({
          fileId: d.fileId,
          taskId: tid,
          filename: d.filename,
          size: file.size,
          rowCount: d.rowCount ?? file.rowCount,
          columns: d.columns ?? file.columns
        })
        setCurrentTaskId(tid)
        const updated = recentFiles.map(f =>
          f.fileId === file.fileId ? { ...f, taskId: tid } : f
        )
        setRecentFiles(updated)
      }
    } finally {
      setSelectingId(null)
    }
  }

  const handleDelete = (file: RecentFile) => {
    setDeletingId(file.fileId)
    showUndoToast(
      file.filename + ' 将在 5 秒后删除',
      async () => {
        try {
          const res = await deleteRecentFile(file.fileId)
          if (res.success) {
            setRecentFiles(recentFiles.filter(f => f.fileId !== file.fileId))
            if (currentFile?.fileId === file.fileId) {
              setCurrentFile(null)
              setCurrentTaskId(null)
            }
            showToast('删除成功', 'success')
          } else {
            showToast('删除失败：' + (res.error || '未知错误'), 'warning')
          }
        } finally {
          setDeletingId(null)
        }
      }
    )
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return bytes + ' B'
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  }

  const formatTime = (createdAt?: string): string => {
    if (!createdAt) return ''
    const d = new Date(createdAt)
    const now = new Date()
    const diffMs = now.getTime() - d.getTime()
    const diffMin = Math.floor(diffMs / 60000)
    if (diffMin < 1) return '刚刚'
    if (diffMin < 60) return diffMin + ' 分钟前'
    const diffHr = Math.floor(diffMin / 60)
    if (diffHr < 24) return diffHr + ' 小时前'
    return d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  }

  const handleBack = () => {
    if (window.history.length > 1) {
      window.history.back()
    } else {
      navigate('/table/home')
    }
  }

  return (
    <div className="min-h-screen relative">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <button
              onClick={handleBack}
              className="p-2 rounded-lg bg-white/60 border border-slate-200 text-slate-700 hover:bg-white transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-2xl font-bold text-slate-900">上传文件</h1>
            </div>
          </div>

          {hasFile && (
            <button
              onClick={() => navigate('/table/analyze')}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#007aff] text-white text-sm rounded-full font-medium shadow-[0_8px_20px_-4px_rgba(0,122,255,0.35)] hover:scale-[1.02] active:scale-95 transition-all duration-200"
            >
              <Database className="w-4 h-4" />
              继续分析
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="max-w-none">
          <FileUpload onUploadSuccess={() => {
            getRecentFiles(5).then(res => {
              if (res.success && res.data) setRecentFiles(res.data.files)
            })
          }} />
        </div>

        <div className="mt-8">
          <div className="flex items-center gap-2 mb-4">
            <Clock className="w-4 h-4 text-slate-400" />
            <h3 className="text-sm font-semibold text-slate-600">最近上传</h3>
            <span className="text-xs text-slate-400">（点击可切换）</span>
            <button
              onClick={refreshRecentFiles}
              disabled={refreshing}
              className="ml-auto p-1 rounded-md hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors disabled:opacity-50"
              title="刷新列表"
            >
              <RefreshCw className={cx('w-3.5 h-3.5', refreshing && 'animate-spin')} />
            </button>
          </div>

          {refreshing && recentFiles.length === 0 ? (
            <div className="flex items-center gap-2 text-sm text-slate-400">
              <div className="w-4 h-4 border-2 border-slate-300 border-t-slate-600 rounded-full animate-spin" />
              加载中...
            </div>
          ) : recentFiles.length === 0 ? (
            <p className="text-sm text-slate-400">暂无上传记录</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {recentFiles.map(file => {
                const isCurrent = currentFile?.fileId === file.fileId
                const isSelecting = selectingId === file.fileId
                const isDeleting = deletingId === file.fileId
                const cardClass = cx(
                  'relative text-left w-full p-4 rounded-2xl border transition-all duration-200 cursor-pointer',
                  isCurrent
                    ? 'bg-[#007aff]/5 border-[#007aff]/30 shadow-[0_4px_12px_-4px_rgba(0,122,255,0.25)]'
                    : 'bg-white/70 border-slate-200 hover:border-[#007aff]/40 hover:shadow-[0_4px_12px_-4px_rgba(0,0,0,0.08)]',
                  (isSelecting || isDeleting) && 'opacity-60 pointer-events-none'
                )
                return (
                  <div
                    key={file.fileId}
                    onClick={() => !isCurrent && !isSelecting && !isDeleting && handleSelectRecent(file)}
                    className={cardClass}
                  >
                    <button
                      title="删除此记录"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleDelete(file)
                      }}
                      className="absolute top-2 right-2 p-1.5 rounded-lg bg-white/80 border border-slate-200 text-slate-400 hover:text-red-500 hover:border-red-200 hover:bg-red-50 transition-colors z-10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>

                    <div className="flex items-start gap-3">
                      <div className={cx(
                        'w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0',
                        isCurrent ? 'bg-[#007aff]/10 text-[#007aff]' : 'bg-slate-100 text-slate-500'
                      )}>
                        {isDeleting ? (
                          <div className="w-5 h-5 border-2 border-slate-300 border-t-red-400 rounded-full animate-spin" />
                        ) : isSelecting ? (
                          <div className="w-5 h-5 border-2 border-slate-300 border-t-[#007aff] rounded-full animate-spin" />
                        ) : isCurrent ? (
                          <CheckCircle className="w-5 h-5" />
                        ) : (
                          <FileSpreadsheet className="w-5 h-5" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className={cx('text-sm font-medium truncate', isCurrent ? 'text-[#007aff]' : 'text-slate-800')}>
                          {file.filename}
                        </p>
                        <div className="flex items-center gap-3 mt-1 text-xs text-slate-400">
                          <span>{formatFileSize(file.size)}</span>
                          <span>{(file.rowCount ?? 0).toLocaleString()} 行</span>
                          <span>{(file.columns ?? [] as string[]).length} 列</span>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">{formatTime(file.createdAt)}</p>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="text-center mt-8">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900 transition-colors"
          >
            ← 返回应用中心首页
          </Link>
        </div>
      </div>
    </div>
  )
}
