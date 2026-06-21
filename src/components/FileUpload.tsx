import { useCallback, useState, useRef } from 'react'
import { Upload, File, X, Loader2, Database, Clock, CheckCircle } from 'lucide-react'
import { useStore } from '@/store'

interface FileUploadProps {
  onUploadSuccess?: () => void
}

const API_BASE_URL = ''

export default function FileUpload({ onUploadSuccess }: FileUploadProps) {
  const [isDragging, setIsDragging] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadStatus, setUploadStatus] = useState('')
  const [parsing, setParsing] = useState(false)
  const [parseSeconds, setParseSeconds] = useState(0)
  const [fileSize, setFileSize] = useState<number>(0)
  const [parseStartTime, setParseStartTime] = useState<number>(0)
  const [parseDone, setParseDone] = useState(false)
  const [finalRowCount, setFinalRowCount] = useState(0)
  const [finalColumns, setFinalColumns] = useState(0)
  const abortRef = useRef<AbortController | null>(null)
  const parseTimerRef = useRef<NodeJS.Timeout | null>(null)

  const { currentFile, setCurrentFile, setCurrentTaskId, setLastAnalyzedFileId, setError, setIsParsing } = useStore()

  // Poll for parsing status
  const pollParseStatus = async (fileId: string, taskId: string, filename: string, size: number) => {
    console.log('[DEBUG] Starting poll for fileId:', fileId)
    let pollCount = 0
    const maxPolls = 600 // 10 minutes timeout for polling

    const poll = async () => {
      pollCount++
      setParseSeconds(pollCount)

      try {
        const res = await fetch(`${API_BASE_URL}/api/data/upload-status/${fileId}`)
        const statusData = await res.json()

        console.log('[DEBUG] Poll response:', statusData)

        if (statusData.success) {
          const status = statusData.data

          if (status.status === 'done') {
            // Parsing complete - don't auto navigate, let user click 继续分析
            if (parseTimerRef.current) clearInterval(parseTimerRef.current)
            setParsing(false)
            setIsParsing(false)
            setParseDone(true)
            const rowCount = status.rowCount || 0
            const colCount = (status.columns || []).length
            setFinalRowCount(rowCount)
            setFinalColumns(colCount)

            const totalElapsed = parseStartTime ? Math.max(1, pollCount) : pollCount
            setUploadStatus(`解析完成：${rowCount.toLocaleString()} 行 / ${colCount} 列，耗时 ${totalElapsed} 秒，点击"继续分析"查看数据`)

            setCurrentFile({
              fileId,
              taskId,
              filename,
              size,
              rowCount,
              columns: status.columns || []
            })
            setCurrentTaskId(taskId)
            // 清除上次分析记录，确保下次进入分析页面时重新分析
            setLastAnalyzedFileId(null)
            onUploadSuccess?.()
            return
          } else if (status.status === 'error') {
            if (parseTimerRef.current) clearInterval(parseTimerRef.current)
            setParsing(false)
            setIsParsing(false)
            setIsUploading(false)
            setError(status.error || '文件解析失败')
            return
          }

          // Still parsing - update overlay message with elapsed seconds
          setIsParsing(true, `正在解析文件... 已用时 ${pollCount} 秒`, size)
        }
      } catch (err) {
        console.warn('[DEBUG] Poll error:', err)
      }

      if (pollCount >= maxPolls) {
        if (parseTimerRef.current) clearInterval(parseTimerRef.current)
        setParsing(false)
        setIsParsing(false)
        setIsUploading(false)
        setError('文件解析超时，请重试')
      }
    }

    // Poll every 1 second
    parseTimerRef.current = setInterval(poll, 1000)
    // First poll immediately
    poll()
  }

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
  }, [])

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)

    const file = e.dataTransfer.files[0]
    if (file) {
      await uploadFileInternal(file)
    }
  }, [])

  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      await uploadFileInternal(file)
    }
  }, [])

  const uploadFileInternal = async (file: File) => {
    const validTypes = ['.csv', '.xlsx', '.xls', '.numbers']
    const ext = '.' + file.name.split('.').pop()?.toLowerCase()
    if (!validTypes.includes(ext)) {
      setError('不支持的文件格式。仅支持 CSV、Excel 和 Numbers 文件。')
      return
    }

    const fileSizeMB = (file.size / (1024 * 1024)).toFixed(1)
    if (file.size > 150 * 1024 * 1024) {
      setError(`文件大小超出最大限制（150MB），当前文件大小：${fileSizeMB}MB`)
      return
    }

    setIsUploading(true)
    setUploadProgress(0)
    setUploadStatus(`正在准备上传... (${formatFileSize(file.size)})`)
    setError(null)
    setFileSize(file.size)
    setParseDone(false)
    setFinalRowCount(0)
    setFinalColumns(0)

    if (abortRef.current) {
      abortRef.current.abort()
    }
    abortRef.current = new AbortController()

    try {
      const formData = new FormData()
      formData.append('file', file)

      const response = await new Promise<{ success: boolean; data?: any; error?: string }>((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        
        // Directly connect to backend to bypass Vite proxy timeout
        xhr.open('POST', `${API_BASE_URL}/api/data/upload`, true)
        xhr.timeout = 300000 // 5 minutes
        
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) {
            const percent = Math.round((e.loaded / e.total) * 100)
            setUploadProgress(percent)
            if (percent < 100) {
              setUploadStatus(`正在上传... ${percent}%`)
            } else {
              setUploadStatus('上传完成，正在解析文件...')
            }
          }
        }

        xhr.upload.onloadstart = () => {
          setUploadStatus('开始上传...')
        }

        xhr.onload = () => {
          console.log('[DEBUG] XHR onload called, status:', xhr.status, 'statusText:', xhr.statusText)
          console.log('[DEBUG] Response text length:', xhr.responseText?.length || 0)
          
          try {
            if (!xhr.responseText || xhr.responseText.trim() === '') {
              console.error('[ERROR] Empty response received')
              resolve({ success: false, error: '服务器响应为空，可能正在处理大文件，请稍后查看文件列表' })
              return
            }
            
            const responseData = JSON.parse(xhr.responseText)
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(responseData)
            } else {
              resolve({ success: false, error: responseData.error || '上传失败' })
            }
          } catch (err) {
            console.error('[DEBUG] Response parse error:', err)
            console.error('[DEBUG] Raw response:', xhr.responseText?.substring(0, 1000))
            
            if (xhr.responseText?.includes('<html')) {
              resolve({ success: false, error: '服务器返回了HTML错误页面，请检查服务器状态' })
            } else {
              const responseText = xhr.responseText || '无响应内容'
              const truncatedResponse = responseText.length > 500 ? responseText.substring(0, 500) + '...' : responseText
              resolve({ success: false, error: `服务器响应解析失败: ${truncatedResponse}` })
            }
          }
        }

        xhr.onerror = () => {
          console.error('[DEBUG] XHR error:', xhr.status, xhr.statusText)
          resolve({ success: false, error: `网络错误: ${xhr.statusText || '无法连接到服务器'}` })
        }

        xhr.ontimeout = () => {
          console.error('[DEBUG] XHR timeout')
          resolve({ success: false, error: '上传超时，文件可能过大或服务器繁忙，请稍后重试' })
        }

        // Don't use withCredentials for direct backend connection
        xhr.withCredentials = false
        xhr.send(formData)

        abortRef.current?.signal.addEventListener('abort', () => {
          xhr.abort()
          reject(new Error('上传已取消'))
        })
      })

      if (response.success && response.data) {
        if (response.data.status === 'parsing') {
          // Async mode - need to poll for parse completion
          setUploadProgress(100)
          setParsing(true)
          setParseSeconds(0)
          setParseStartTime(Date.now())
          setUploadStatus(`上传完成 (${formatFileSize(file.size)})，正在解析文件...`)
          setIsParsing(true, '正在解析文件...', file.size)

          pollParseStatus(
            response.data.fileId,
            response.data.taskId,
            response.data.filename,
            response.data.size
          )
        } else {
          // Sync mode (small files handled quickly) - don't auto navigate
          const rowCount = typeof response.data.rowCount === 'number' ? response.data.rowCount : 0
          const colCount = Array.isArray(response.data.columns) ? response.data.columns.length : 0
          setUploadProgress(100)
          setParseDone(true)
          setFinalRowCount(rowCount)
          setFinalColumns(colCount)
          setUploadStatus(`上传完成：${rowCount.toLocaleString()} 行 / ${colCount} 列，文件大小 ${formatFileSize(file.size)}，点击"继续分析"查看数据`)

          setCurrentFile({
            fileId: response.data.fileId,
            taskId: response.data.taskId,
            filename: response.data.filename,
            size: response.data.size,
            rowCount,
            columns: Array.isArray(response.data.columns) ? response.data.columns : []
          })
          setCurrentTaskId(response.data.taskId)
          onUploadSuccess?.()
        }
      } else {
        setError(response.error || '上传失败')
        setIsParsing(false)
      }
    } catch (err) {
      if (err instanceof Error && err.message !== '上传已取消') {
        setError(err.message || '上传失败')
      }
      setIsParsing(false)
    } finally {
      if (!parsing) {
        setIsUploading(false)
      }
      abortRef.current = null
    }
  }

  const handleRemove = () => {
    if (abortRef.current) {
      abortRef.current.abort()
    }
    setCurrentFile(null)
    setCurrentTaskId(null)
    setUploadProgress(0)
    setUploadStatus('')
  }

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B'
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  }

  return (
    <div className="space-y-6">
      {currentFile ? (
        <div className="bg-white/75 backdrop-blur-xl border border-white/80 rounded-[28px] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.04)] p-6">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-[20px] bg-blue-500/10 flex items-center justify-center">
              <File className="w-7 h-7 text-blue-600" />
            </div>
            <div className="flex-1">
              <h3 className="font-medium text-lg text-slate-900">{currentFile.filename}</h3>
              <p className="text-sm text-slate-500">
                {formatFileSize(currentFile.size)} · {(currentFile.rowCount ?? 0).toLocaleString()} 行 · {(currentFile.columns ?? []).length} 列
              </p>
            </div>
            <button
              onClick={handleRemove}
              className="p-2 rounded-lg hover:bg-white/60 text-slate-500 hover:text-red-500 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="mt-6 p-4 bg-white/60 border border-white/70 rounded-[20px]">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-slate-500">文件识别完成</span>
              <span className="text-sm text-green-600">✓</span>
            </div>
            <p className="text-sm text-slate-600">点击右上角「继续分析」按钮继续</p>
          </div>
        </div>
      ) : (
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`
            relative border-2 border-dashed rounded-[28px] p-12 text-center transition-all duration-300 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.04)]
            ${isDragging
              ? 'border-[#007aff] bg-[#007aff]/10 scale-[1.02]'
              : 'border-slate-300 hover:border-slate-400 bg-white/50'
            }
            ${isUploading ? 'pointer-events-none' : 'cursor-pointer'}
          `}
        >
          <input
            type="file"
            accept=".csv,.xlsx,.xls,.numbers"
            onChange={handleFileSelect}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            disabled={isUploading}
          />

          {isUploading ? (
            <div className="space-y-6">
              {parseDone ? (
                <div className="w-12 h-12 mx-auto rounded-2xl bg-green-500/20 flex items-center justify-center">
                  <CheckCircle className="w-8 h-8 text-green-600" />
                </div>
              ) : (
                <Loader2 className="w-12 h-12 mx-auto text-blue-500 animate-spin" />
              )}
              <p className="text-slate-600 text-center font-medium">{uploadStatus}</p>

              {/* Detailed stats panel */}
              {(parsing || parseDone) && (
                <div className="max-w-sm mx-auto bg-white/60 border border-white/70 rounded-[20px] p-4 space-y-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 flex items-center gap-1.5">
                      <File className="w-3.5 h-3.5" />
                      文件大小
                    </span>
                    <span className="text-slate-900 font-medium">
                      {formatFileSize(fileSize)}
                    </span>
                  </div>

                  {parseDone ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500 flex items-center gap-1.5">
                          <Database className="w-3.5 h-3.5" />
                          读取行数
                        </span>
                        <span className="text-blue-600 font-semibold">
                          {finalRowCount.toLocaleString()} 行
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-slate-500 flex items-center gap-1.5">
                          <Database className="w-3.5 h-3.5" />
                          列数
                        </span>
                        <span className="text-slate-900 font-medium">
                          {finalColumns} 列
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-slate-500 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5" />
                          总耗时
                        </span>
                        <span className="text-green-600 font-medium">
                          {parseSeconds} 秒
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        解析耗时
                      </span>
                      <span className="text-blue-600 font-medium">
                        {parseSeconds} 秒
                        <span className="text-slate-500 text-xs ml-1">（持续更新）</span>
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="max-w-md mx-auto">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
                  <span>{parsing ? '文件解析中' : '上传进度'}</span>
                  <span>{parsing ? '...' : `${uploadProgress}%`}</span>
                </div>
                <div className="h-3 bg-slate-100 rounded-full overflow-hidden shadow-inner">
                  <div
                    className={`h-full transition-all duration-200 ease-out bg-[#007aff] ${parsing ? 'animate-pulse' : ''}`}
                    style={{
                      width: parsing ? '100%' : `${uploadProgress}%`,
                      boxShadow: uploadProgress > 0 ? '0 0 10px rgba(0,122,255,0.5)' : 'none'
                    }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className={`
                w-16 h-16 mx-auto rounded-2xl flex items-center justify-center transition-colors
                ${isDragging ? 'bg-[#007aff]/20' : 'bg-white/60 border border-white/70'}
              `}>
                <Upload className={`w-8 h-8 transition-colors ${isDragging ? 'text-[#007aff]' : 'text-slate-500'}`} />
              </div>
              <div>
                <p className="text-lg font-medium text-slate-900">
                  拖拽文件到此处，或<span className="text-[#007aff]">点击选择</span>
                </p>
                <p className="text-sm text-slate-500 mt-1">支持 CSV、Excel（.xlsx/.xls）、Numbers，最大 150MB</p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
