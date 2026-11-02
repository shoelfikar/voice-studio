import { memo, useEffect, useMemo, useRef } from 'react'
import { teksBaca, type Bagian } from '../naskah'
import { cocokkan, kataAktif, type Rincian, type Titik } from '../pemutar'
import { warnaSuara } from '../suara'
import { useDetik, type Pemutar } from '../usePemutar'

type Props = { bagian: Bagian[]; urutan: (b: Bagian) => number; kendali: Pemutar; rincian: (audio: string) => Rincian | undefined; ke: (t: Titik) => void; className: string }

/** Pengganti editor saat audio diputar: kata aktif menyala, dan klik kata melompat ke posisinya. */
export function TampilanBaca({ bagian, urutan, kendali, rincian, ke, className }: Props) {
  const lompat = useRef(ke)
  lompat.current = ke
  return (
    <section aria-label="Naskah yang diputar" tabIndex={0} className={`overflow-y-auto py-3 text-naskah -outline-offset-2 [grid-area:editor] ${className}`}>
      <div className="mx-auto max-w-naskah">
        {bagian.map((b, i) => {
          const isi = { id: b.id, teks: b.text, nama: b.speaker !== bagian[i - 1]?.speaker ? b.speaker : '', words: (b.ready && rincian(b.audio)?.words) || null, warna: warnaSuara(urutan(b)), siap: b.ready, lompat }
          return b.id === kendali.kini?.id ? <BagianAktif key={b.id} {...isi} kendali={kendali} /> : <Paragraf key={b.id} {...isi} aktif={-1} />
        })}
      </div>
    </section>
  )
}

type Isi = { id: string; teks: string; nama: string; words: Rincian['words']; warna: string; siap: boolean; lompat: { current: (t: Titik) => void } }

/** Hanya bagian yang sedang diputar yang mengikuti waktu. */
function BagianAktif({ kendali, ...isi }: Isi & { kendali: Pemutar }) {
  const detik = useDetik(kendali.suara)
  const token = useMemo(() => cocokkan(teksBaca(isi.teks), isi.words), [isi.teks, isi.words])
  return <Paragraf {...isi} dibuka aktif={kendali.suara.versi ? kataAktif(token, detik) : -1} />
}

const Paragraf = memo(function Paragraf({ id, teks, nama, words, warna, siap, lompat, aktif, dibuka }: Isi & { aktif: number; dibuka?: boolean }) {
  const token = useMemo(() => cocokkan(teksBaca(teks), words), [teks, words])
  const p = useRef<HTMLParagraphElement>(null)
  const lama = useRef<Element>(null)
  useEffect(() => {
    const kata = p.current!.querySelector('[data-aktif]')
    if (!kata) return
    // Gulir ikut kata aktif, kecuali pengguna sedang menggulir ke tempat lain.
    const layar = p.current!.closest('section')!.getBoundingClientRect()
    const r = lama.current?.getBoundingClientRect()
    if (!r || (r.bottom > layar.top && r.top < layar.bottom)) kata.scrollIntoView({ block: 'nearest' })
    lama.current = kata
  }, [aktif])
  return (
    <div className={`mb-1 rounded-kontrol px-4 py-1.5 max-lebar:mx-2 max-lebar:px-2 transition-colors duration-200 ${warna} ${dibuka ? 'bg-(--suara)/8' : ''} ${siap ? '' : 'text-teks-2'}`}>
      {nama && <p className="text-dasar font-medium text-(--suara)">{nama}</p>}
      <p
        ref={p}
        className="wrap-anywhere whitespace-pre-wrap"
        onClick={(e) => {
          const i = (e.target as HTMLElement).dataset.kata
          if (!siap || i === undefined) return
          const mulai = token.slice(0, Number(i) + 1).findLast((t) => t.mulai !== undefined)?.mulai
          lompat.current({ id, detik: mulai ?? 0 })
        }}
      >
        {token.map((t, i) => (
          <span key={i}>
            <span data-kata={i} data-aktif={i === aktif || undefined} className={`scroll-my-8 rounded-tag ${i === aktif ? 'bg-(--suara) text-di-suara' : siap ? 'cursor-pointer hover:bg-angkat' : ''}`}>
              {t.teks}
            </span>
            {t.spasi}
          </span>
        ))}
      </p>
    </div>
  )
})
