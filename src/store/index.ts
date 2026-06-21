import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { FileInfo, FieldAnalysis, FieldMapping, LogEntry, RecentFile } from '@/types'

// ── 撤销 Toast 内部状态（模块级，不进 Zustand state）──
let _undoTimerId: ReturnType<typeof setInterval> | undefined
let _undoAction: (() => void) | undefined

interface AppState {
  currentTaskId: string | null
  setCurrentTaskId: (taskId: string | null) => void
  currentFile: FileInfo | null
  setCurrentFile: (file: FileInfo | null) => void
  lastAnalyzedFileId: string | null
  setLastAnalyzedFileId: (fileId: string | null) => void
  previewData: unknown | null
  setPreviewData: (data: unknown | null) => void
  fieldAnalyses: FieldAnalysis[]
  setFieldAnalyses: (analyses: FieldAnalysis[]) => void
  fieldTypeChoices: Array<{ fieldName: string; targetType: string }>
  setFieldTypeChoices: (choices: Array<{ fieldName: string; targetType: string }>) => void
  mappings: FieldMapping[]
  setMappings: (mappings: FieldMapping[]) => void
  mappingsTaskId: string | null
  setMappingsTaskId: (id: string | null) => void
  exportFormat: 'json' | 'xlsx' | 'csv' | 'sql'
  setExportFormat: (format: 'json' | 'xlsx' | 'csv' | 'sql') => void
  fieldOptionMerges: Record<string, Record<string, string>>
  setFieldOptionMerge: (fieldName: string, merges: Record<string, string>) => void
  logs: LogEntry[]
  addLog: (log: LogEntry) => void
  setLogs: (logs: LogEntry[]) => void
  clearLogs: () => void
  isLoading: boolean
  setIsLoading: (loading: boolean) => void
  error: string | null
  setError: (error: string | null) => void
  toastMessage: string | null
  toastType: 'warning' | 'success'
  showToast: (message: string, type?: 'warning' | 'success') => void
  undoToastMessage: string | null
  undoToastRemaining: number
  showUndoToast: (message: string, action: () => void, duration?: number) => void
  cancelUndoAction: () => void
  executeUndoAction: () => void
  recentFiles: RecentFile[]
  setRecentFiles: (files: RecentFile[]) => void
  isParsing: boolean
  parsingMessage: string
  parsingFileSize: number
  setIsParsing: (parsing: boolean, message?: string, fileSize?: number) => void
  reset: () => void
}

const initialState: Partial<AppState> = {
  currentTaskId: null,
  currentFile: null,
  lastAnalyzedFileId: null,
  previewData: null,
  fieldAnalyses: [],
  fieldTypeChoices: [],
  mappings: [],
  mappingsTaskId: null as string | null,
  exportFormat: 'json' as const,
  fieldOptionMerges: {},
  logs: [],
  isLoading: false,
  error: null,
  isParsing: false,
  parsingMessage: '',
  parsingFileSize: 0,
  toastMessage: null,
  toastType: 'warning' as const,
  undoToastMessage: null,
  undoToastRemaining: 0,
  recentFiles: [],
}

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      ...(initialState as AppState),
      ...initialState,

      setCurrentTaskId: (taskId) => set({ currentTaskId: taskId }),
      setCurrentFile: (file) => set({ currentFile: file }),
      setLastAnalyzedFileId: (fileId) => set({ lastAnalyzedFileId: fileId }),
      setPreviewData: (data) => set({ previewData: data }),

      setFieldAnalyses: (analyses) => set({ fieldAnalyses: Array.isArray(analyses) ? analyses : [] }),

      setFieldTypeChoices: (choices) => set((state) => ({
        fieldTypeChoices: Array.isArray(choices) ? choices : (typeof choices === 'function' ? (choices as any)(state.fieldTypeChoices) : choices)
      })),

      setMappings: (mappings) => set({ mappings: Array.isArray(mappings) ? mappings : [] }),
      setMappingsTaskId: (id) => set({ mappingsTaskId: id }),
      setExportFormat: (format) => set({ exportFormat: format }),

      setFieldOptionMerge: (fieldName, merges) =>
        set((state) => ({
          fieldOptionMerges: { ...state.fieldOptionMerges, [fieldName]: merges }
        })),

      addLog: (log) => set((state) => ({ logs: [log, ...state.logs] })),
      setLogs: (logs) => set({ logs: Array.isArray(logs) ? logs : [] }),
      clearLogs: () => set({ logs: [] }),

      setIsLoading: (loading) => set({ isLoading: loading }),
      setError: (error) => set({ error }),

      setIsParsing: (parsing, message, fileSize) => set({
        isParsing: parsing,
        parsingMessage: message ?? '',
        parsingFileSize: fileSize ?? 0
      }),

      showToast: (message, type = 'warning') => {
        set({ toastMessage: message, toastType: type })
        setTimeout(() => {
          set((state) => ({ toastMessage: state.toastMessage === message ? null : state.toastMessage }))
        }, 3000)
      },

      showUndoToast: (message, action, duration = 5) => {
        if (_undoTimerId) clearInterval(_undoTimerId)
        set({ undoToastMessage: message, undoToastRemaining: duration })
        _undoAction = action
        // 计时器只负责倒计时和自动关闭 Toast，不执行撤销操作
        _undoTimerId = setInterval(() => {
          const s = get()
          if (!s.undoToastMessage) { clearInterval(_undoTimerId!); _undoTimerId = undefined; return }
          const next = s.undoToastRemaining - 1
          if (next <= 0) {
            // 倒计时结束：只关闭 Toast，不执行撤销（分组保持删除状态）
            clearInterval(_undoTimerId!)
            _undoTimerId = undefined
            _undoAction = undefined
            set({ undoToastMessage: null, undoToastRemaining: 0 })
          } else {
            set({ undoToastRemaining: next })
          }
        }, 1000)
      },

      // 用户点"撤销"时调用：执行撤销操作并关闭 Toast
      executeUndoAction: () => {
        if (_undoTimerId) { clearInterval(_undoTimerId); _undoTimerId = undefined }
        if (_undoAction) { _undoAction(); _undoAction = undefined }
        set({ undoToastMessage: null, undoToastRemaining: 0 })
      },

      cancelUndoAction: () => {
        if (_undoTimerId) {
          clearInterval(_undoTimerId)
          _undoTimerId = undefined
        }
        _undoAction = undefined
        set({ undoToastMessage: null, undoToastRemaining: 0 })
      },

      setRecentFiles: (files) => set({ recentFiles: Array.isArray(files) ? files : [] }),

      reset: () => set(initialState as AppState),
    }),
    {
      name: 'metadata-analyzer-storage',
      partialize: (state) => ({
        currentTaskId: state.currentTaskId,
        currentFile: state.currentFile,
        lastAnalyzedFileId: state.lastAnalyzedFileId,
        previewData: state.previewData,
        fieldAnalyses: state.fieldAnalyses,
        fieldTypeChoices: state.fieldTypeChoices,
        mappings: state.mappings,
        mappingsTaskId: state.mappingsTaskId,
        exportFormat: state.exportFormat,
        fieldOptionMerges: state.fieldOptionMerges,
        recentFiles: state.recentFiles,
      }),
    }
  )
)
