import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  Database,
  Upload,
  Layers,
  FileOutput,
  X,
  Loader2,
  Home as HomeIcon,
  FileSpreadsheet,
  Brain,
  BarChart3,
  Gauge,
  GitBranch,
  LineChart,
  AlertTriangle,
  CheckCircle2,
  Trash2
} from 'lucide-react'
import { initSocket, disconnectSocket } from '@/services/socket'
import { useStore } from '@/store'

// ─────────── 导航配置：按应用模块分组 ───────────

interface NavItem {
  path: string
  label: string
  icon: React.ComponentType<{ className?: string }>
}

interface NavGroup {
  id: string
  name: string
  subtitle: string
  prefix: string // 路由前缀匹配
  items: NavItem[]
}

// 应用中心首页
const GROUP_HOME: NavGroup = {
  id: 'home',
  name: '应用中心',
  subtitle: 'LiftHub Home',
  prefix: '/home', // 首页（/）不走这个分支，特殊处理
  items: []
}

// 表格数据分析应用
const GROUP_TABLE: NavGroup = {
  id: 'table',
  name: '表格数据分析',
  subtitle: 'Table Data Analyst',
  prefix: '/table',
  items: [
    { path: '/table/home', label: '概览', icon: HomeIcon },
    { path: '/table/upload', label: '上传文件', icon: Upload },
    { path: '/table/analyze', label: '数据分析', icon: Database },
    { path: '/table/mapping', label: '字段映射', icon: Layers },
    { path: '/table/export', label: '导出数据', icon: FileOutput }
  ]
}

// 其他应用（暂无实际页面，仅用于显示分组标识）
const OTHER_APPS: { id: string; name: string; subtitle: string; path: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'ai', name: 'AI 智能助手', subtitle: 'AI Copilot', path: '/ai', icon: Brain },
  { id: 'report', name: '报表自动化', subtitle: 'Auto Report', path: '/report', icon: BarChart3 },
  { id: 'quality', name: '数据质量检测', subtitle: 'Data Quality', path: '/quality', icon: Gauge },
  { id: 'merge', name: '多表关联分析', subtitle: 'Multi-Table Join', path: '/merge', icon: GitBranch },
  { id: 'dashboard', name: '业务数据看板', subtitle: 'Dashboard', path: '/dashboard', icon: LineChart }
]

// 根据当前路径确定所属应用组
function detectActiveGroup(pathname: string): NavGroup {
  // 表格数据分析模块（包含新路径和旧路径）
  if (pathname.startsWith('/table') || 
      pathname === '/analyze' || 
      pathname === '/mapping' || 
      pathname === '/export') {
    return GROUP_TABLE
  }
  // 其他应用也用表格导航兼容（因为它们是占位页）
  return GROUP_HOME
}

export default function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation()
  const [mounted, setMounted] = useState(false)
  const { error, setError, isParsing, parsingMessage, parsingFileSize, toastMessage, toastType, undoToastMessage, undoToastRemaining, cancelUndoAction, executeUndoAction, currentFile, currentTaskId } = useStore()

  useEffect(() => {
    setMounted(true)
    initSocket()
    return () => {
      disconnectSocket()
    }
  }, [])

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B'
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  }

  const activeGroup = detectActiveGroup(location.pathname)
  const isHome = location.pathname === '/'

  // 判断某个导航项是否被前置条件拦截
  const isNavItemBlocked = (item: NavItem): boolean => {
    if (item.path === '/table/analyze' || item.path === '/analyze') {
      return !currentFile
    }
    if (item.path === '/table/mapping' || item.path === '/mapping') {
      return !currentFile || !currentTaskId
    }
    if (item.path === '/table/export' || item.path === '/export') {
      return !currentFile || !currentTaskId
    }
    return false
  }

  // 导航点击：被拦截时弹 Toast（不跳转）
  const handleBlockedNavClick = (item: NavItem) => {
    const { showToast } = useStore.getState()
    if (item.path === '/table/analyze' || item.path === '/analyze') {
      showToast('请先上传文件，再进行数据分析', 'warning')
    } else if (item.path === '/table/mapping' || item.path === '/mapping') {
      showToast('请先完成数据分析，再配置字段映射', 'warning')
    } else if (item.path === '/table/export' || item.path === '/export') {
      showToast('请先完成数据分析，再导出数据', 'warning')
    }
  }

  return (
    <div className="min-h-screen bg-[#eef1f5] text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white/75 backdrop-blur-xl border-b border-white/80">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          {/* Logo + 品牌名 */}
          <Link to="/" className="flex items-center gap-3 cursor-pointer hover:opacity-80 transition-opacity">
            <div className="w-8 h-8 rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-lg shadow-orange-500/20">
              <FileSpreadsheet className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900 leading-tight">实施起飞</div>
              <div className="text-[10px] text-slate-400 tracking-wide leading-tight">LIFT HUB</div>
            </div>
          </Link>

          {/* 应用组标识 */}
          {!isHome && activeGroup.items.length > 0 && (
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#007aff]" />
              <span className="text-sm text-slate-700 font-medium">{activeGroup.name}</span>
            </div>
          )}

          {/* 首页时显示提示 */}
          {isHome && (
            <div className="text-xs text-slate-400 hidden sm:flex items-center gap-2">
              选择一个应用开始
              <span className="inline-block w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse"></span>
            </div>
          )}
        </div>
      </header>

      {/* 流程步骤导航栏 - 在Header下方，主内容上方 */}
      {!isHome && activeGroup.items.length > 0 && (
        <nav className="sticky top-16 z-40 bg-white/50 backdrop-blur-xl border-b border-white/60">
          <div className="max-w-7xl mx-auto px-6 py-3">
            <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide">
              {activeGroup.items.map((item, index) => {
                const Icon = item.icon
                // 判断当前路径是否匹配（兼容新旧路径）
                const isActive = location.pathname === item.path || 
                  (item.path === '/table/home' && location.pathname === '/') ||
                  (item.path === '/table/analyze' && location.pathname === '/analyze') ||
                  (item.path === '/table/mapping' && location.pathname === '/mapping') ||
                  (item.path === '/table/export' && location.pathname === '/export')
                return (
                  <div key={item.path} className="flex items-center">
                    {isNavItemBlocked(item) ? (
                      <span
                        onClick={() => handleBlockedNavClick(item)}
                        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all duration-200 whitespace-nowrap cursor-pointer ${
                          isActive
                            ? 'bg-white text-[#007aff] shadow-md'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                        }`}
                      >
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                          isActive
                            ? 'bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-md'
                            : 'bg-slate-100 text-slate-500'
                        }`}>
                          <Icon className="w-3.5 h-3.5" />
                        </div>
                        <span>{item.label}</span>
                      </span>
                    ) : (
                      <Link
                        to={item.path}
                        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all duration-200 whitespace-nowrap ${
                          isActive
                            ? 'bg-white text-[#007aff] shadow-md'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                        }`}
                      >
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                          isActive
                            ? 'bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-md'
                            : 'bg-slate-100 text-slate-500'
                        }`}>
                          <Icon className="w-3.5 h-3.5" />
                        </div>
                        <span>{item.label}</span>
                      </Link>
                    )}
                    {index < activeGroup.items.length - 1 && (
                      <div className="w-4 h-px bg-slate-200 mx-1 flex-shrink-0"></div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </nav>
      )}

      {/* Auto-dismiss Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[200] animate-[slideDown_0.3s_ease-out]">
          <div className={`flex items-center gap-3 px-5 py-3 rounded-2xl shadow-xl border backdrop-blur-xl ${
            toastType === 'warning'
              ? 'bg-amber-50/90 border-amber-200/60 text-amber-800'
              : 'bg-emerald-50/90 border-emerald-200/60 text-emerald-800'
          }`}>
            {toastType === 'warning' ? (
              <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
            )}
            <span className="text-sm font-medium whitespace-nowrap">{toastMessage}</span>
          </div>
        </div>
      )}

      {/* Undo Toast Notification (with countdown + undo button) */}
      {undoToastMessage && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[200] animate-[slideDown_0.3s_ease-out]">
          <div className="flex items-center gap-3 px-5 py-3 rounded-2xl shadow-xl border bg-white/95 border-slate-200/60 text-slate-700 backdrop-blur-xl">
            <Trash2 className="w-4 h-4 text-slate-400 flex-shrink-0" />
            <span className="text-sm font-medium whitespace-nowrap">{undoToastMessage}</span>
            <span className="text-xs text-slate-400 ml-1">
              {undoToastRemaining}s
            </span>
            {/* Progress bar */}
            <div className="w-16 h-1 bg-slate-200 rounded-full overflow-hidden ml-1">
              <div
                className="h-full bg-[#007aff] rounded-full transition-all duration-1000 linear"
                style={{ width: `${(undoToastRemaining / 5) * 100}%` }}
              />
            </div>
            <button
              onClick={executeUndoAction}
              className="ml-2 px-3 py-1 text-xs font-semibold text-[#007aff] bg-[#007aff]/10 rounded-lg hover:bg-[#007aff]/20 transition-colors whitespace-nowrap"
            >
              撤销
            </button>
            <button
              onClick={cancelUndoAction}
              className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors ml-1"
              title="关闭"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Error Toast */}
      {error && (
        <div className="max-w-7xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between px-4 py-3 bg-white/90 backdrop-blur-xl border border-white/80 rounded-xl shadow-sm">
            <div className="flex items-center gap-3">
              <div className="w-2 h-2 rounded-full bg-red-500"></div>
              <span className="text-sm text-slate-700">{error}</span>
            </div>
            <button
              onClick={() => setError(null)}
              className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-6 py-8">
        {children}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200/60 mt-auto py-4">
        <div className="max-w-7xl mx-auto px-6 text-center text-xs text-slate-400">
          实施起飞 · LiftHub · v1.0
        </div>
      </footer>

      {/* 解析中遮罩层 */}
      {isParsing && (
        <div className="fixed inset-0 bg-white/70 backdrop-blur-xl flex flex-col items-center justify-center z-[100]">
          <div className="text-center p-8 bg-white/95 border border-white/80 rounded-3xl shadow-2xl max-w-md w-full mx-4">
            <Loader2 className="w-12 h-12 mx-auto text-[#007aff] animate-spin mb-4" />
            <h3 className="text-xl font-medium text-slate-900 mb-2">
              {parsingMessage || '正在解析文件...'}
            </h3>
            {parsingFileSize > 0 && (
              <p className="text-slate-500 text-sm mb-4">
                文件大小: {formatFileSize(parsingFileSize)}
              </p>
            )}
            <p className="text-slate-500 text-xs mt-4 pt-4 border-t border-slate-200/60">
              请稍候，解析过程中页面不可操作
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
