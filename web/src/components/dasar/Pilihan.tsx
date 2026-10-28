import { ChevronDown } from 'lucide-react'
import type { ComponentProps } from 'react'

/** Select bawaan dengan rupa sendiri, jadi keyboard, pembaca layar, dan pemilih di ponsel tetap utuh. */
export function Pilihan({ className = '', children, ...lain }: ComponentProps<'select'>) {
  return (
    <span className="relative inline-flex min-w-0 shrink-0 items-center">
      <select {...lain} className={`pilihan min-h-11 min-w-0 cursor-pointer truncate rounded-kontrol bg-transparent pr-7 pl-2.5 hover:bg-angkat lebar:min-h-9 ${className}`}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 size-4 text-teks-2" aria-hidden />
    </span>
  )
}
