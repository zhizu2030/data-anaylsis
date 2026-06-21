interface DataTableProps {
  columns: string[]
  data: Record<string, unknown>[]
  maxRows?: number
}

export default function DataTable({ columns = [], data = [], maxRows = 100 }: DataTableProps) {
  const safeColumns = Array.isArray(columns) ? columns : []
  const safeData = Array.isArray(data) ? data : []
  const displayData = safeData.slice(0, maxRows)

  if (!safeColumns.length || !safeData.length) {
    return (
      <div className="text-center py-12 text-slate-500">
        暂无数据
      </div>
    )
  }

  return (
    <div className="bg-white/75 backdrop-blur-xl border border-white/80 rounded-[28px] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.04)] overflow-hidden">
      <div className="max-h-[calc(100vh-280px)] overflow-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              {/* 序号列：sticky 表头，滚动时置顶 */}
              <th className="px-4 py-3 text-left font-medium text-slate-500 border-b border-slate-100 bg-slate-50 sticky top-0 z-20 w-12 shadow-[inset_0_-1px_0_rgba(241,245,249,1)]">
                #
              </th>
              {/* 字段名表头：sticky 置顶，保持原背景色避免透明穿透 */}
              {safeColumns.map((col) => (
                <th
                  key={col}
                  className="px-4 py-3 text-left font-medium text-slate-600 border-b border-slate-100 bg-slate-50 sticky top-0 z-20 whitespace-nowrap shadow-[inset_0_-1px_0_rgba(241,245,249,1)]"
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {displayData.map((row, rowIndex) => (
              <tr
                key={rowIndex}
                className={rowIndex % 2 === 0 ? 'bg-white/30' : 'bg-white/50'}
              >
                <td className="px-4 py-2 text-slate-500 border-b border-slate-100">
                  {rowIndex + 1}
                </td>
                {safeColumns.map((col) => (
                  <td
                    key={col}
                    className="px-4 py-2 text-slate-700 border-b border-slate-100 max-w-xs truncate whitespace-nowrap hover:bg-white/40"
                    title={String(row[col] ?? '')}
                  >
                    {String(row[col] ?? '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {safeData.length > maxRows && (
        <div className="px-4 py-3 text-center text-sm text-slate-500 bg-white/60 border-t border-slate-100">
          显示前 {maxRows} 行，共 {safeData.length.toLocaleString()} 行
        </div>
      )}
    </div>
  )
}
