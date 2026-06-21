import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Upload,
  Database,
  Layers,
  FileOutput,
  ArrowRight,
  Sparkles,
  ChevronRight,
  FileSpreadsheet,
  CheckCircle2,
  Circle
} from 'lucide-react'
import { useStore } from '@/store'

// 步骤定义
const STEPS = [
  { path: '/table/upload', title: '上传文件', icon: Upload, desc: '拖拽上传 CSV / Excel / Numbers 文件' },
  { path: '/table/analyze', title: '数据分析', icon: Database, desc: '查看数据预览、字段统计、AI 智能分析' },
  { path: '/table/mapping', title: '字段映射', icon: Layers, desc: '配置字段分组、目标字段、字段 ID' },
  { path: '/table/export', title: '导出数据', icon: FileOutput, desc: '选择导出格式和目标系统' }
]

export default function TableHome() {
  const { currentFile, rowCount, columnCount } = useStore() as any
  const hasFile = !!(currentFile)

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B'
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  }

  return (
    <div className="min-h-screen">
      {/* ─── Hero 区域 ─── */}
      <section className="relative mb-10">
        <div className="bg-white/75 backdrop-blur-xl border border-white/80 rounded-[28px] p-8 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.04)]">
          <div className="flex items-start gap-5">
            <div className="w-14 h-14 rounded-3xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-lg shadow-orange-500/30 flex-shrink-0">
              <FileSpreadsheet className="w-7 h-7 text-white" />
            </div>
            <div className="flex-1">
              <div className="text-xs tracking-widest text-slate-400 font-medium uppercase mb-1">
                TABLE DATA ANALYST
              </div>
              <h1 className="text-2xl font-bold text-slate-900 mb-1">表格数据分析</h1>
              <p className="text-sm text-slate-500 mb-5 max-w-2xl">
                从表格文件到业务可用的数据，4 步搞定：上传 → 解析分析 → 字段映射 → 导出。
              </p>

              {/* 当前文件信息卡片 */}
              {hasFile ? (
                <div className="bg-white/80 border border-white/80 rounded-2xl p-4 flex items-center justify-between mb-5">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-green-500/10 border border-green-500/20 flex items-center justify-center">
                      <CheckCircle2 className="w-5 h-5 text-green-600" />
                    </div>
                    <div>
                      <div className="font-medium text-slate-900 text-sm">{currentFile?.filename || currentFile?.fileName || '文件'}</div>
                      <div className="text-xs text-slate-500">
                        {formatFileSize(currentFile?.size || 0)} · {(typeof rowCount === 'number' ? rowCount : (currentFile?.rowCount || 0)).toLocaleString()} 行 · {columnCount || currentFile?.columns?.length || 0} 列 · 已就绪
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Link
                      to="/table/analyze"
                      className="inline-flex items-center gap-2 px-4 py-2 bg-[#007aff] text-white text-sm rounded-full font-medium shadow-[0_8px_16px_-4px_rgba(0,122,255,0.35)] hover:scale-[1.02] active:scale-95 transition-all duration-200"
                    >
                      继续分析
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                    <Link
                      to="/table/upload"
                      className="inline-flex items-center gap-2 px-4 py-2 bg-white/80 text-slate-700 text-sm rounded-full font-medium border border-slate-200 hover:bg-white active:scale-95 transition-all duration-200"
                    >
                      换一个文件
                    </Link>
                  </div>
                </div>
              ) : (
                <Link
                  to="/table/upload"
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#007aff] text-white text-sm rounded-full font-medium shadow-[0_8px_20px_-4px_rgba(0,122,255,0.35)] hover:scale-[1.02] active:scale-95 transition-all duration-200"
                >
                  <Upload className="w-4 h-4" />
                  上传文件开始
                  <ArrowRight className="w-4 h-4" />
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ─── 流程步骤卡片 ─── */}
      <section className="mb-8">
        <div className="flex items-end justify-between mb-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <div className="text-xs tracking-widest text-slate-400 font-medium uppercase">
                WORKFLOW
              </div>
              <div className="h-px w-8 bg-gradient-to-r from-slate-300 to-transparent"></div>
            </div>
            <h2 className="text-xl font-bold text-slate-900">处理流程</h2>
          </div>
          <div className="text-xs text-slate-400">共 {STEPS.length} 步</div>
        </div>

        <div className="flex items-stretch gap-3">
          {STEPS.map((step, i) => {
            const Icon = step.icon
            return (
              <Link
                key={step.path}
                to={step.path}
                className="group flex-1 bg-white/75 backdrop-blur-xl border border-white/80 rounded-[20px] p-4 shadow-[0_4px_16px_-4px_rgba(0,0,0,0.04)] hover:shadow-[0_12px_32px_-8px_rgba(0,0,0,0.08)] hover:-translate-y-1 transition-all duration-300"
              >
                <div className="flex flex-col items-center text-center gap-2">
                  <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-lg shadow-orange-500/20">
                    <Icon className="w-5 h-5 text-white" />
                  </div>
                  <div className="font-semibold text-slate-900 text-sm">{step.title}</div>
                  <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">{step.desc}</p>
                  <div className="flex items-center gap-0.5 text-[#007aff] text-xs font-medium group-hover:gap-1.5 transition-all">
                    进入
                    <ChevronRight className="w-3.5 h-3.5" />
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      </section>

      {/* ─── 功能亮点 ─── */}
      <section className="mb-12">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { icon: Sparkles, title: '智能解析', desc: '自动识别表头，空行跳过，支持多种表格格式', tag: 'CSV / Excel / Numbers' },
            { icon: Database, title: 'AI 字段识别', desc: '智能推断字段类型，公司/手机/邮箱/日期等', tag: '内置模型' },
            { icon: Layers, title: '灵活映射', desc: '字段分组、字段 ID 自定义、目标字段配置', tag: '可导出复用' }
          ].map((item, i) => {
            const Icon = item.icon
            return (
              <div key={i} className="bg-white/60 backdrop-blur-xl border border-white/80 rounded-[24px] p-5">
                <div className="flex items-start gap-4">
                  <div className="w-10 h-10 rounded-2xl bg-white border border-slate-200 flex items-center justify-center shadow-sm flex-shrink-0">
                    <Icon className="w-5 h-5 text-[#007aff]" />
                  </div>
                  <div className="flex-1">
                    <div className="font-semibold text-slate-900 text-sm mb-1">{item.title}</div>
                    <div className="text-xs text-slate-500 mb-2 leading-relaxed">{item.desc}</div>
                    <div className="text-[10px] text-slate-400 tracking-wide">{item.tag}</div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* ─── 返回首页 ─── */}
      <div className="text-center pb-4">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900 transition-colors"
        >
          ← 返回应用中心首页
        </Link>
      </div>
    </div>
  )
}
