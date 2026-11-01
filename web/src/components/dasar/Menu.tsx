import { useId, useRef, type ReactNode } from 'react'

/** `tahanFokus` membiarkan fokus dan teks terpilih tetap di editor saat menu dibuka. */
type Props = { label: string; tombol: ReactNode; className?: string; tahanFokus?: boolean; saatTutup?: () => void; children: ReactNode }

/** Tombol dengan popover bawaan: klik di luar dan Esc menutupnya. Isinya tombol dan tautan biasa. */
export function Menu({ label, tombol, className = '', tahanFokus, saatTutup, children }: Props) {
  const id = useId()
  const pemicu = useRef<HTMLButtonElement>(null)
  const isi = useRef<HTMLDivElement>(null)
  return (
    <>
      <button
        ref={pemicu}
        type="button"
        popoverTarget={id}
        onMouseDown={tahanFokus ? (e) => e.preventDefault() : undefined}
        aria-label={label}
        className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-kontrol px-2 hover:bg-angkat active:bg-aksen-lembut lebar:min-h-9 lebar:min-w-9 ${className}`}
      >
        {tombol}
      </button>
      <div
        ref={isi}
        id={id}
        popover="auto"
        onClick={() => isi.current!.hidePopover()}
        onToggle={(e) => {
          if (e.newState !== 'open') return saatTutup?.()
          // CSS anchor positioning belum ada di semua browser yang didukung.
          const t = pemicu.current!.getBoundingClientRect()
          const m = isi.current!
          const lebar = document.documentElement.clientWidth
          const tinggi = visualViewport?.height ?? innerHeight // tanpa keyboard di layar
          const kanan = t.left < lebar / 2 ? lebar - t.left - m.offsetWidth : lebar - t.right // rata dengan sisi pemicu yang dekat tepi
          m.style.right = `${Math.max(8, Math.min(kanan, lebar - m.offsetWidth - 8))}px`
          m.style.top = `${t.bottom + m.offsetHeight + 8 > tinggi ? Math.max(8, t.top - m.offsetHeight - 4) : t.bottom + 4}px`
        }}
        className="inset-auto m-0 max-h-80 max-w-[calc(100vw-1rem)] min-w-48 overflow-y-auto rounded-kontrol border border-garis bg-panel p-1 shadow-mengapung outline-none"
      >
        {children}
      </div>
    </>
  )
}

export const kelasIsiMenu = 'flex min-h-11 w-full items-center gap-2.5 rounded-tag px-3 text-left hover:bg-angkat active:bg-aksen-lembut lebar:min-h-9'
