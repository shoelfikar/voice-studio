import { useId, useRef, type ReactNode } from 'react'

type Props = { label: string; tombol: ReactNode; className?: string; children: ReactNode }

/** Tombol dengan popover bawaan: klik di luar dan Esc menutupnya. Isinya tombol dan tautan biasa. */
export function Menu({ label, tombol, className = '', children }: Props) {
  const id = useId()
  const pemicu = useRef<HTMLButtonElement>(null)
  const isi = useRef<HTMLDivElement>(null)
  return (
    <>
      <button
        ref={pemicu}
        type="button"
        popoverTarget={id}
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
          if (e.newState !== 'open') return
          // CSS anchor positioning belum ada di semua browser yang didukung.
          const t = pemicu.current!.getBoundingClientRect()
          const m = isi.current!
          m.style.right = `${document.documentElement.clientWidth - t.right}px`
          m.style.top = `${t.bottom + m.offsetHeight + 8 > innerHeight ? Math.max(8, t.top - m.offsetHeight - 4) : t.bottom + 4}px`
        }}
        className="inset-auto m-0 min-w-48 rounded-kontrol border border-garis bg-panel p-1 shadow-mengapung"
      >
        {children}
      </div>
    </>
  )
}

export const kelasIsiMenu = 'flex min-h-11 w-full items-center rounded-kontrol px-3 text-left hover:bg-angkat active:bg-aksen-lembut lebar:min-h-9'
