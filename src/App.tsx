import { BrowserRouter as Router, Routes, Route } from 'react-router-dom'
import Layout from '@/components/Layout'
import ErrorBoundary from '@/components/ErrorBoundary'

// ─── 首页
import Home from '@/pages/Home'

// ─── 模块：表格数据分析（Table 应用
import TableHome from '@/pages/table/TableHome'
import Upload from '@/pages/Upload'
import Analyze from '@/pages/Analyze'
import Mapping from '@/pages/Mapping'
import Export from '@/pages/Export'

// ─── 模块：其他应用（占位
function ComingSoon() {
  const { useLocation, Link } = require('react-router-dom') as typeof import('react-router-dom')
  const location = useLocation()
  const pathMap: Record<string, { name: string; desc: string }> = {
    '/ai': { name: 'AI 智能助手', desc: '自然语言提问，自动生成分析报告' },
    '/report': { name: '报表自动化', desc: '定时报表生成、模板配置、邮件推送' },
    '/quality': { name: '数据质量检测', desc: '检测数据完整性和一致性' },
    '/merge': { name: '多表关联分析', desc: '自动识别外键，可视化关联结果' },
    '/dashboard': { name: '业务数据看板', desc: '拖拽式图表，实时刷新' }
  }
  const info = pathMap[location.pathname] || { name: '即将推出', desc: '敬请期待' }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center py-16">
      <div className="bg-white/75 backdrop-blur-xl border border-white/80 rounded-[32px] p-10 max-w-lg w-full text-center shadow-[0_8px_24px_-8px_rgba(0,0,0,0.04)]">
      <div className="w-20 h-20 mx-auto rounded-full bg-gradient-to-br from-slate-200 to-slate-300 flex items-center justify-center mb-6">
        <span className="text-4xl">🚧</span>
      </div>
      <div className="text-xs tracking-widest text-slate-400 font-medium uppercase mb-2">
        COMING SOON
      </div>
      <h1 className="text-2xl font-bold text-slate-900 mb-2">
        {info.name}
      </h1>
      <p className="text-sm text-slate-500 mb-8 max-w-md mx-auto">
        {info.desc}。这个模块正在紧张开发中，敬请期待！
      </p>
      <Link
        to="/"
        className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#007aff] text-white text-sm rounded-full font-medium shadow-[0_8px_20px_-4px_rgba(0,122,255,0.35)] hover:scale-[1.02] active:scale-95 transition-all duration-200"
      >
        返回应用中心
      </Link>
    </div>
    </div>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <Router>
        <Layout>
          <Routes>
            {/* 首页 - 应用中心 */}
            <Route path="/" element={<Home />} />

            {/* 模块：表格数据分析（第一个可用应用 */}
            <Route path="/table/home" element={<TableHome />} />
            <Route path="/table/upload" element={<Upload />} />
            <Route path="/table/analyze" element={<Analyze />} />
            <Route path="/table/mapping" element={<Mapping />} />
            <Route path="/table/export" element={<Export />} />

            {/* 兼容旧路径（旧链接也能跳转） */}
            <Route path="/analyze" element={<Analyze />} />
            <Route path="/mapping" element={<Mapping />} />
            <Route path="/export" element={<Export />} />

            {/* 占位应用（即将推出） */}
            <Route path="/ai" element={<ComingSoon />} />
            <Route path="/report" element={<ComingSoon />} />
            <Route path="/quality" element={<ComingSoon />} />
            <Route path="/merge" element={<ComingSoon />} />
            <Route path="/dashboard" element={<ComingSoon />} />
          </Routes>
        </Layout>
      </Router>
    </ErrorBoundary>
  )
}
