import { useMemo, useRef, type RefObject } from 'react'
import { sorotan, teksMasalah, type Masalah } from '../naskah'

export type Area = RefObject<HTMLTextAreaElement | null>
type KotakProps = {
  /** Editor yang dituju palet tag, yaitu yang terakhir difokuskan. */
  area: Area
  teks: string
  ubah: (teks: string) => void
  masalah: Masalah[]
  label: string
  petunjuk: string
  /** Tinggi mengikuti isi, bukan mengisi ruang yang ada. */
  tumbuh?: boolean
}

/** Textarea di atas lapisan sorotan. */
export function Kotak({ area, teks, ubah, masalah, label, petunjuk, tumbuh }: KotakProps) {
  const lapisan = useRef<HTMLDivElement>(null)
  const potongan = useMemo(() => sorotan(teks, masalah), [teks, masalah])
  const kelas = tumbuh ? 'lapis-giliran' : 'lapis-naskah'
  return (
    <>
      <div ref={lapisan} aria-hidden className={`${kelas} ${tumbuh ? '' : 'lebar:relative lebar:h-auto lebar:min-h-0 lebar:flex-auto'} pointer-events-none text-transparent`}>
        {potongan.map((p, i) => (
          <span key={i} className={`${p.tag ? 'rounded-tag bg-cue-latar' : ''} ${p.salah ? 'underline decoration-gagal decoration-wavy decoration-2 underline-offset-4' : ''}`}>
            {p.teks}
          </span>
        ))}
        {'\n'}
      </div>
      <textarea
        ref={(e) => {
          if (e && !area.current?.isConnected) area.current = e
        }}
        value={teks}
        onFocus={(e) => (area.current = e.currentTarget)}
        onChange={(e) => ubah(e.target.value)}
        onScroll={(e) => (lapisan.current!.scrollTop = e.currentTarget.scrollTop)}
        aria-label={label}
        aria-describedby={masalah.length ? 'masalah-naskah' : undefined}
        aria-invalid={masalah.length ? true : undefined}
        placeholder={petunjuk}
        spellCheck={false}
        className={`${kelas} resize-none bg-transparent caret-aksen outline-none placeholder:text-teks-2 ${tumbuh ? 'absolute inset-0' : ''}`}
      />
    </>
  )
}

export const DaftarMasalah = ({ masalah }: { masalah: Masalah[] }) =>
  masalah.length > 0 && (
    <ul id="masalah-naskah" className="mx-2 mb-2 max-h-24 shrink-0 overflow-y-auto rounded-kontrol bg-gagal-latar px-3 py-2 text-kecil">
      {masalah.map((m, i) => (
        <li key={i}>{teksMasalah(m)}</li>
      ))}
    </ul>
  )

type Props = { area: Area; teks: string; ubah: (teks: string) => void; masalah: Masalah[]; selaras: boolean; className: string }
const tanpaMasalah: Masalah[] = []

/** `selaras` berarti posisi masalah cocok dengan teks yang tampil. */
export function EditorNaskah({ area, teks, ubah, masalah, selaras, className }: Props) {
  return (
    <section aria-label="Naskah" className={`flex min-h-0 flex-col overflow-hidden [grid-area:editor] lebar:min-h-48 ${className}`}>
      <div className="relative min-h-0 flex-1 lebar:flex lebar:flex-auto lebar:flex-col">
        <Kotak area={area} teks={teks} ubah={ubah} masalah={selaras ? masalah : tanpaMasalah} label="Isi naskah" petunjuk="Tulis atau tempel naskahmu di sini." />
      </div>
      <DaftarMasalah masalah={masalah} />
    </section>
  )
}
