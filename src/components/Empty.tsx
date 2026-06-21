import { cn } from '@/lib/utils'

// Empty component
export default function Empty() {
  return (
    <div className={cn('flex h-full items-center justify-center bg-white/75 backdrop-blur-xl border border-white/80 rounded-[28px] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.04)] text-slate-500')}>Empty</div>
  )
}
