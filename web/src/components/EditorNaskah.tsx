import { useMemo, useRef, type RefObject } from 'react'
import { sorotan, teksMasalah, type Masalah } from '../naskah'

type Props = { area: RefObject<HTMLTextAreaElement | null>; teks: string; ubah: (teks: string) => void; masalah: Masalah[]; selaras: boolean }

/** Textarea di atas lapisan sorotan. `selaras` berarti posisi masalah cocok dengan teks yang tampil. */
export function EditorNaskah({ area, teks, ubah, masalah, selaras }: Props) {
  const lapisan = useRef<HTMLDivElement>(null)
  const potongan = useMemo(() => sorotan(teks, selaras ? masalah : []), [teks, masalah, selaras])
  return (
    <section aria-label="Naskah" className="flex min-h-0 flex-col [grid-area:editor]">
      <div className="relative min-h-0 w-full max-w-naskah flex-1">
        <div ref={lapisan} aria-hidden className="lapis-naskah pointer-events-none text-transparent">
          {potongan.map((p, i) => (
            <span key={i} className={`${p.tag ? 'rounded-tag bg-cue-latar' : ''} ${p.salah ? 'underline decoration-gagal decoration-wavy decoration-2 underline-offset-4' : ''}`}>
              {p.teks}
            </span>
          ))}
          {'\n'}
        </div>
        <textarea
          ref={area}
          value={teks}
          onChange={(e) => ubah(e.target.value)}
          onScroll={(e) => (lapisan.current!.scrollTop = e.currentTarget.scrollTop)}
          aria-label="Isi naskah"
          aria-describedby={masalah.length ? 'masalah-naskah' : undefined}
          aria-invalid={masalah.length ? true : undefined}
          placeholder="Tulis atau tempel naskahmu di sini."
          spellCheck={false}
          className="lapis-naskah resize-none bg-transparent caret-aksen outline-none placeholder:text-teks-2"
        />
      </div>
      {masalah.length > 0 && (
        <ul id="masalah-naskah" className="max-h-24 shrink-0 overflow-y-auto border-t border-garis bg-gagal-latar px-4 py-2 text-kecil">
          {masalah.map((m, i) => (
            <li key={i}>{teksMasalah(m)}</li>
          ))}
        </ul>
      )}
    </section>
  )
}
