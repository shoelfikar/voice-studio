import type { RefObject } from 'react'
import { bungkus, daftarEmosi, daftarTag, sisip, terapkan } from '../naskah'
import { kelasIsiMenu, Menu } from './dasar/Menu'
import { Tombol } from './dasar/Tombol'

/** Tombol di sini menahan mousedown, supaya fokus dan teks terpilih tetap di editor. */
const tahan = (e: { preventDefault: () => void }) => e.preventDefault()

export function PaletTag({ area, className = '' }: { area: RefObject<HTMLTextAreaElement | null>; className?: string }) {
  const arahkan = (arahan: string) => terapkan(area.current!, sisip(area.current!.value, area.current!.selectionStart, arahan))
  return (
    <div role="group" aria-label="Tag ekspresi" className={`flex items-center border-garis [grid-area:palet] max-lebar:border-t max-lebar:bg-panel lebar:border-b ${className}`}>
      <div className="flex min-w-0 flex-1 overflow-x-auto px-1 lebar:py-1">
        <Menu label="Emosi" tombol="Emosi" tahanFokus className="shrink-0 px-3! font-semibold">
          <div className="grid grid-cols-2">
            {daftarEmosi.map((e) => (
              <button key={e} type="button" onMouseDown={tahan} onClick={() => arahkan(e)} className={kelasIsiMenu}>
                {e}
              </button>
            ))}
          </div>
          <form
            className="mt-1 flex items-end gap-2 border-t border-garis p-2"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault()
              const isian = e.currentTarget.elements.namedItem('arahan') as HTMLInputElement
              const arahan = isian.value.replace(/[[\]\s]+/g, ' ').trim()
              if (!arahan) return
              e.currentTarget.closest<HTMLElement>('[popover]')!.hidePopover()
              isian.value = ''
              arahkan(arahan)
            }}
          >
            <label className="text-kecil">
              Arahan sendiri
              <input name="arahan" maxLength={100} placeholder="sangat gembira" className="mt-1 block min-h-11 w-40 rounded-kontrol border border-batas bg-panel px-3 text-naskah lebar:min-h-9 lebar:text-dasar" />
            </label>
            <Tombol type="submit">Sisipkan</Tombol>
          </form>
        </Menu>
        {daftarTag.map((t) => (
          <Tombol key={t} onMouseDown={tahan} onClick={() => terapkan(area.current!, bungkus(area.current!.value, area.current!.selectionStart, area.current!.selectionEnd, t))} className="shrink-0 px-3!">
            {t}
          </Tombol>
        ))}
      </div>
      <Tombol onClick={() => (document.activeElement as HTMLElement).blur()} className="shrink-0 border-l border-garis font-semibold lebar:hidden">
        Selesai
      </Tombol>
    </div>
  )
}
