import { ChevronDown, Smile } from 'lucide-react'
import { bungkus, daftarEmosi, daftarTag, sisip, terapkan } from '../naskah'
import type { Area } from './EditorNaskah'
import { kelasIsiMenu, Menu } from './dasar/Menu'
import { Tombol } from './dasar/Tombol'

/** Tombol di sini menahan mousedown, supaya fokus dan teks terpilih tetap di editor. */
const tahan = (e: { preventDefault: () => void }) => e.preventDefault()

export function PaletTag({ area, className = '' }: { area: Area; className?: string }) {
  const arahkan = (arahan: string) => terapkan(area.current!, sisip(area.current!.value, area.current!.selectionStart, arahan))
  return (
    <div role="group" aria-label="Tag ekspresi" className={`flex items-center [grid-area:palet] lebar:min-w-0 lebar:justify-center lebar:py-1 ${className}`}>
      <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto p-2 lebar:max-w-naskah lebar:px-4 lebar:py-0">
        <Menu
          label="Emosi"
          tombol={
            <>
              <Smile className="size-4" aria-hidden />
              Emosi
              <ChevronDown className="size-3.5" aria-hidden />
            </>
          }
          tahanFokus
          className="shrink-0 gap-1.5 rounded-bulat! bg-cue-latar text-cue hover:bg-cue/20 px-3.5! font-medium"
        >
          <div className="grid grid-cols-2">
            {daftarEmosi.map((e) => (
              <button key={e} type="button" onMouseDown={tahan} onClick={() => arahkan(e)} className={kelasIsiMenu}>
                {e}
              </button>
            ))}
          </div>
          <form
            className="flex items-end gap-2 p-2"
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
            <Tombol utama type="submit">Sisipkan</Tombol>
          </form>
        </Menu>
        {daftarTag.map((t) => (
          <Tombol key={t} onMouseDown={tahan} onClick={() => terapkan(area.current!, bungkus(area.current!.value, area.current!.selectionStart, area.current!.selectionEnd, t))} className="shrink-0 rounded-bulat! bg-cue-latar text-cue hover:bg-cue/20 px-3.5!">
            {t}
          </Tombol>
        ))}
      </div>
      <Tombol onClick={() => (document.activeElement as HTMLElement).blur()} className="shrink-0 px-3! font-semibold lebar:hidden">
        Selesai
      </Tombol>
    </div>
  )
}
