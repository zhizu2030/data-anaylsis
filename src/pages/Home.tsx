import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Database,
  Upload,
  Layers,
  FileOutput,
  ScrollText,
  Sparkles,
  BarChart3,
  LineChart,
  Zap,
  Brain,
  FileSpreadsheet,
  Gauge,
  ChevronRight,
  Rocket,
  Wand2,
  ArrowRight,
  Package,
  GitBranch,
  TrendingUp
} from 'lucide-react'

// ────────────────────── 应用模块定义 ──────────────────────

interface AppModule {
  id: string
  name: string
  subtitle: string
  description: string
  icon: React.ComponentType<{ className?: string }>
  gradient: string // tailwind 渐变类，如 "from-blue-500 to-purple-500"
  shadow: string // tailwind shadow glow
  status: 'available' | 'coming' | 'beta'
  statusLabel: string
  path: string // 路由路径
  features: string[]
  stats?: { label: string; value: string }[]
}

const APP_MODULES: AppModule[] = [
  {
    id: 'table',
    name: '表格数据分析',
    subtitle: 'Table Data Analyst',
    description: '一键上传、智能解析、字段映射、格式导出。支持 CSV/Excel/Numbers 等多种表格格式，AI 自动识别字段类型。',
    icon: FileSpreadsheet,
    gradient: 'from-orange-500 to-amber-500',
    shadow: 'shadow-[0_12px_32px_-8px_rgba(249,115,22,0.35)]',
    status: 'available',
    statusLabel: '已上线',
    path: '/table/home',
    features: ['CSV / Excel / Numbers 解析', '字段类型智能识别', '字段映射与分组', '多格式导出'],
    stats: [
      { label: '支持格式', value: '3+' },
      { label: 'AI 识别', value: '内置' },
      { label: '字段分组', value: '支持' }
    ]
  },
  {
    id: 'ai',
    name: 'AI 智能助手',
    subtitle: 'AI Copilot',
    description: '基于 Agnes AI 的智能数据分析。自然语言提问，自动生成分析报告，自动识别业务洞察。',
    icon: Brain,
    gradient: 'from-purple-500 to-pink-500',
    shadow: 'shadow-[0_12px_32px_-8px_rgba(168,85,247,0.35)]',
    status: 'coming',
    statusLabel: '即将推出',
    path: '/ai',
    features: ['自然语言查询', '自动生成报告', '业务洞察推荐', '多轮对话分析'],
    stats: [
      { label: '模型', value: 'Agnes AI' },
      { label: '问答', value: '支持' },
      { label: '报告', value: '自动' }
    ]
  },
  {
    id: 'report',
    name: '报表自动化',
    subtitle: 'Auto Report',
    description: '定时生成业务报表，模板化配置，一键导出多格式。让重复的报表工作完全自动化。',
    icon: BarChart3,
    gradient: 'from-emerald-500 to-teal-500',
    shadow: 'shadow-[0_12px_32px_-8px_rgba(16,185,129,0.35)]',
    status: 'coming',
    statusLabel: '即将推出',
    path: '/report',
    features: ['定时任务调度', '可视化模板', 'Excel/PDF 导出', '邮件自动推送'],
    stats: [
      { label: '模板', value: '可视化' },
      { label: '调度', value: '定时' },
      { label: '推送', value: '邮件' }
    ]
  },
  {
    id: 'quality',
    name: '数据质量检测',
    subtitle: 'Data Quality',
    description: '自动检测数据完整性、一致性、准确性问题。生成数据质量报告，标记问题数据。',
    icon: Gauge,
    gradient: 'from-amber-500 to-orange-500',
    shadow: 'shadow-[0_12px_32px_-8px_rgba(245,158,11,0.35)]',
    status: 'coming',
    statusLabel: '规划中',
    path: '/quality',
    features: ['空值/重复检测', '字段格式校验', '数据质量评分', '问题报表导出'],
    stats: [
      { label: '检测项', value: '10+' },
      { label: '评分', value: '自动' },
      { label: '报告', value: '支持' }
    ]
  },
  {
    id: 'merge',
    name: '多表关联分析',
    subtitle: 'Multi-Table Join',
    description: '多个数据表的关联与合并分析。自动识别外键关系，可视化联表结果。',
    icon: GitBranch,
    gradient: 'from-indigo-500 to-blue-500',
    shadow: 'shadow-[0_12px_32px_-8px_rgba(99,102,241,0.35)]',
    status: 'coming',
    statusLabel: '规划中',
    path: '/merge',
    features: ['多表关联配置', '自动识别外键', '关联结果预览', '合并数据导出'],
    stats: [
      { label: '关联', value: 'N:N' },
      { label: '识别', value: 'AI' },
      { label: '导出', value: '支持' }
    ]
  },
  {
    id: 'dashboard',
    name: '业务数据看板',
    subtitle: 'Dashboard',
    description: '将分析后的数据转化为可视化业务看板。拖拽式图表配置，实时刷新展示。',
    icon: LineChart,
    gradient: 'from-rose-500 to-pink-500',
    shadow: 'shadow-[0_12px_32px_-8px_rgba(244,63,94,0.35)]',
    status: 'coming',
    statusLabel: '规划中',
    path: '/dashboard',
    features: ['拖拽式图表', '实时数据刷新', '多维度筛选', '大屏展示模式'],
    stats: [
      { label: '图表', value: '20+' },
      { label: '拖拽', value: '支持' },
      { label: '大屏', value: '模式' }
    ]
  }
]

// ────────────────────── 首页布局 ──────────────────────

export default function Home() {
  const navigate = useNavigate()
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 50)
    return () => clearTimeout(t)
  }, [])

  const availableApps = APP_MODULES.filter(m => m.status === 'available')
  const comingApps = APP_MODULES.filter(m => m.status !== 'available')

  return (
    <div className="min-h-screen">
      {/* ─── Hero 区域 ─── */}
      <section className="relative overflow-hidden mb-10">
        {/* 背景光斑 */}
        <div className="absolute inset-0 -z-10">
          <div className="absolute top-0 left-1/4 w-96 h-96 bg-blue-400/10 rounded-full blur-3xl"></div>
          <div className="absolute top-20 right-1/4 w-80 h-80 bg-purple-400/10 rounded-full blur-3xl"></div>
        </div>

        <div className={`text-center py-16 transition-all duration-700 ${mounted ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'}`}>
          {/* Logo + 品牌名 */}
          <div className="flex items-center justify-center gap-4 mb-6">
            <div className="w-14 h-14 rounded-3xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-lg shadow-orange-500/30">
              <Rocket className="w-7 h-7 text-white" />
            </div>
            <div className="text-left">
              <div className="text-xs tracking-widest text-slate-500 font-medium">
                IMPLEMENTATION LIFT HUB
              </div>
              <h1 className="text-4xl font-bold text-slate-900 tracking-tight leading-tight">
                实施起飞
              </h1>
            </div>
          </div>

          {/* 标语 */}
          <p className="text-lg text-slate-600 mb-3 font-medium">
            <span className="text-slate-900">让实施工作</span>
            <span className="mx-2 bg-gradient-to-r from-blue-600 to-purple-600 text-transparent bg-clip-text">飞起来</span>
            <span>的智能工具平台</span>
          </p>
          <p className="text-base text-slate-500 mb-8 max-w-2xl mx-auto">
            一套工具，搞定表格解析、AI 分析、报表自动化、数据质量检测。
            把重复工作交给机器，把创造留给自己。
          </p>

          {/* 快捷入口 */}
          <div className="flex items-center justify-center gap-3">
            <Link
              to="/table/home"
              className="inline-flex items-center gap-2 px-6 py-3 bg-[#007aff] text-white rounded-full font-medium shadow-[0_8px_20px_-4px_rgba(0,122,255,0.35)] hover:shadow-[0_12px_24px_-4px_rgba(0,122,255,0.45)] hover:scale-[1.02] active:scale-95 transition-all duration-200"
            >
              <Sparkles className="w-4 h-4" />
              立即开始分析
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/#apps"
              className="inline-flex items-center gap-2 px-6 py-3 bg-white/70 backdrop-blur-sm text-slate-700 rounded-full font-medium border border-slate-200 hover:bg-white hover:border-slate-300 active:scale-95 transition-all duration-200"
            >
              浏览所有工具
            </Link>
          </div>
        </div>
      </section>

      {/* ─── 应用中心标题 ─── */}
      <section id="apps" className="mb-6">
        <div className="flex items-end justify-between mb-1">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <div className="text-xs tracking-widest text-slate-400 font-medium uppercase">
                APP CENTER
              </div>
              <div className="h-px flex-1 w-8 bg-gradient-to-r from-slate-300 to-transparent"></div>
            </div>
            <h2 className="text-2xl font-bold text-slate-900">应用中心</h2>
            <p className="text-sm text-slate-500 mt-1">选择你要使用的工具模块，开启加速模式。</p>
          </div>
          <div className="text-xs text-slate-400">
            已上线 <span className="text-slate-900 font-semibold">{availableApps.length}</span> 个 ·
            规划中 <span className="text-slate-900 font-semibold ml-1">{comingApps.length}</span> 个
          </div>
        </div>
      </section>

      {/* ─── 应用卡片网格 ─── */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 mb-12">
        {APP_MODULES.map((app, idx) => {
          const Icon = app.icon
          const isAvailable = app.status === 'available'
          const isBeta = app.status === 'beta'

          return (
            <div
              key={app.id}
              style={{ transitionDelay: `${idx * 60}ms` }}
              className={`group relative bg-white/75 backdrop-blur-xl border border-white/80 rounded-[28px] p-6 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.04)] hover:shadow-[0_16px_40px_-12px_rgba(0,0,0,0.08)] transition-all duration-300 hover:-translate-y-1 ${mounted ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'}`}
              onClick={() => {
                if (isAvailable) navigate(app.path)
              }}
            >
              {/* 状态徽标 */}
              <div className="absolute top-5 right-5">
                {isAvailable && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-green-500/10 text-green-600 text-xs font-medium rounded-full border border-green-500/20">
                    <span className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse"></span>
                    {app.statusLabel}
                  </span>
                )}
                {isBeta && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-purple-500/10 text-purple-600 text-xs font-medium rounded-full border border-purple-500/20">
                    <Wand2 className="w-3 h-3" />
                    Beta
                  </span>
                )}
                {app.status === 'coming' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-500/10 text-slate-500 text-xs font-medium rounded-full border border-slate-200">
                    <span className="w-1.5 h-1.5 bg-slate-400 rounded-full"></span>
                    {app.statusLabel}
                  </span>
                )}
              </div>

              {/* 图标 */}
              <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${app.gradient} flex items-center justify-center mb-4 ${app.shadow} ${!isAvailable ? 'opacity-60' : ''}`}>
                <Icon className="w-6 h-6 text-white" />
              </div>

              {/* 标题 */}
              <div className="mb-2">
                <div className="text-lg font-semibold text-slate-900 mb-0.5">{app.name}</div>
                <div className="text-xs text-slate-400 tracking-wide">{app.subtitle}</div>
              </div>

              {/* 描述 */}
              <p className="text-sm text-slate-500 mb-4 leading-relaxed min-h-[3rem]">
                {app.description}
              </p>

              {/* 功能列表 */}
              <div className="flex flex-wrap gap-1.5 mb-5">
                {app.features.map(f => (
                  <span
                    key={f}
                    className={`text-xs px-2.5 py-1 rounded-full ${
                      isAvailable
                        ? 'bg-white/80 text-slate-600 border border-slate-200'
                        : 'bg-slate-100 text-slate-400 border border-slate-200'
                    }`}
                  >
                    {f}
                  </span>
                ))}
              </div>

              {/* 统计/CTA */}
              {app.stats && (
                <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                  <div className="flex gap-4">
                    {app.stats.map(s => (
                      <div key={s.label}>
                        <div className={`text-xs ${isAvailable ? 'text-slate-900 font-semibold' : 'text-slate-400'}`}>
                          {s.value}
                        </div>
                        <div className="text-[10px] text-slate-400">{s.label}</div>
                      </div>
                    ))}
                  </div>
                  {isAvailable ? (
                    <div className="flex items-center gap-1 text-[#007aff] text-sm font-medium group-hover:gap-2 transition-all">
                      进入
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 text-slate-400 text-sm">
                      敬请期待
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </section>

      {/* ─── 底部：平台价值点 ─── */}
      <section className="mb-12">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { icon: Zap, title: '极速', desc: '从上传到出结果，全程自动化，分钟级完成', color: 'from-amber-400 to-orange-500' },
            { icon: Brain, title: '智能', desc: '内置 AI 识别字段类型、匹配字段、生成报告', color: 'from-purple-400 to-pink-500' },
            { icon: Package, title: '整合', desc: '多个工具一套平台，不用在不同系统间切换', color: 'from-blue-400 to-cyan-500' }
          ].map((item, i) => {
            const Icon = item.icon
            return (
              <div
                key={i}
                className="bg-white/60 backdrop-blur-xl border border-white/80 rounded-[24px] p-5 text-center"
              >
                <div className={`w-10 h-10 mx-auto rounded-2xl bg-gradient-to-br ${item.color} flex items-center justify-center mb-3 shadow-lg`}>
                  <Icon className="w-5 h-5 text-white" />
                </div>
                <div className="font-semibold text-slate-900 mb-1">{item.title}</div>
                <div className="text-sm text-slate-500">{item.desc}</div>
              </div>
            )
          })}
        </div>
      </section>

      {/* ─── Footer 留白 ─── */}
      <div className="text-center text-xs text-slate-400 py-4">
        实施起飞 · LiftHub · v1.0
      </div>
    </div>
  )
}
