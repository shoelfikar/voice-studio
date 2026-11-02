import { Pause, Play } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { Bagian } from '../naskah'
import { batang, jam, susunan, susunPita, titikDi, titikPita, type Petak, type Rincian, type Titik } from '../pemutar'
import { warnaSuara } from '../suara'
import { useDetik, type Pemutar as Kendali, type Suara } from '../usePemutar'

const tinggi = 40
const tengah = tinggi / 2

/** Gelombang satu bagian yang sudah jadi. */
function gelombang(p: Petak, r?: Rincian) {
  const tepi = Math.min(6, p.lebar / 5)
  const isi = p.lebar - 2 * tepi
  const n = Math.max(1, Math.floor(isi / 3.5))
  const jarak = isi / n
  return batang(r?.peaks ?? [], n)
    .map((v, k) => {
      const h = Math.max(1, Math.min(1, v * 1.5) * (tengah - 7)) // suara orang jarang mencapai puncak skala
      return `M${(p.x + tepi + (k + 0.5) * jarak).toFixed(1)} ${(tengah - h).toFixed(1)}v${(2 * h).toFixed(1)}`
    })
    .join('')
}

const kosongan = { warna: 'stroke-batas', putus: '3 4', tanda: '' }
const rupa: Partial<Record<Petak['status'], typeof kosongan>> = {
  gagal: { warna: 'stroke-gagal fill-gagal-latar', putus: '', tanda: 'M0 -6v7M0 6v.01' },
  tertahan: { warna: 'stroke-tahan', putus: '0 4', tanda: 'M-2.5 -4.5v9M2.5 -4.5v9' },
}

/** Kapsul satu bagian. Bentuknya berbeda tiap status, jadi terbaca tanpa warna. */
function Kapsul({ p, aktif, warnanya }: { p: Petak; aktif: boolean; warnanya: string }) {
  const kotak = { x: p.x + 0.75, y: 0.75, width: Math.max(1, p.lebar - 1.5), height: tinggi - 1.5, rx: Math.min(10, p.lebar / 2) }
  if (p.ready) return <rect {...kotak} className={`fill-(--suara) stroke-none ${warnanya}`} fillOpacity={aktif ? 0.24 : 0.1} />
  const { warna, putus, tanda } = rupa[p.status] ?? kosongan
  return (
    <g strokeWidth={1.5} className={warna}>
      <rect {...kotak} strokeDasharray={putus} />
      {tanda && p.lebar >= 12 && <path d={tanda} strokeWidth={2} transform={`translate(${p.x + p.lebar / 2} ${tengah})`} />}
    </g>
  )
}

type PitaProps = {
  bagian: Bagian[]
  /** Urutan pembicara tiap bagian, untuk warnanya. */
  urutan: (b: Bagian) => number
  suara: Suara
  /** Bagian yang sedang dibuka. */
  kini?: string
  speed: number
  rincian: (audio: string) => Rincian | undefined
  ke: (t: Titik) => void
  label: string
}

/** Pita bagian: satu slider untuk seluruh naskah, dan lebar tiap bagian mengikuti panjangnya. */
export function Pita({ bagian, urutan, suara, kini, speed, rincian, ke, label }: PitaProps) {
  const wadah = useRef<HTMLDivElement>(null)
  const [lebar, setLebar] = useState(0)
  const [geser, setGeser] = useState<Titik>() // selama jari atau tetikus masih menekan
  const detik = useDetik(suara)
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setLebar(e.contentRect.width))
    o.observe(wadah.current!)
    return () => o.disconnect()
  }, [])
  const adaSejakAwal = useRef(new Set(bagian.map((b) => b.audio)))

  const petak = useMemo(() => susunPita(bagian, lebar, speed), [bagian, lebar, speed])
  const ruas = useMemo(() => susunan(bagian), [bagian])
  const warna = useMemo(() => new Map(bagian.map((b) => [b.id, warnaSuara(urutan(b))])), [bagian, urutan])
  const titik = geser ?? { id: kini ?? '', detik }
  const r = ruas.find((r) => r.id === titik.id)
  const p = petak.find((p) => p.id === titik.id)
  const total = ruas.reduce((n, r) => n + r.detik, 0)
  const lewat = r ? r.awal + titik.detik : 0
  const jarum = r && p ? p.x + p.lebar * Math.min(1, titik.detik / r.detik) : 0

  const tunjuk = (e: PointerEvent) => titikPita(petak, ruas, e.clientX - wadah.current!.getBoundingClientRect().left)
  const tombol = (e: KeyboardEvent) => {
    if (!r) return
    const kini = r.awal + suara.detik() // bukan lewat, yang bisa tertinggal bila tombol ditekan cepat
    const tujuan = { ArrowRight: kini + 5, ArrowUp: kini + 5, ArrowLeft: kini - 5, ArrowDown: kini - 5, Home: 0, End: total }[e.key]
    if (tujuan === undefined) return
    e.preventDefault()
    ke(titikDi(ruas, Math.max(0, tujuan)))
  }
  // Selama diputar hanya jarumnya yang berubah di setiap bingkai layar; garisnya tidak dihitung ulang.
  const [semua, terputar] = useMemo(() => {
    const gambar = (q: Petak, redup: boolean) => (
      <path key={q.id + q.audio} d={gelombang(q, rincian(q.audio))} opacity={redup ? 0.45 : 1} className={`stroke-(--suara) ${warna.get(q.id)} ${adaSejakAwal.current.has(q.audio) ? '' : 'origin-center animate-tumbuh'}`} />
    )
    const siap = petak.filter((q) => q.ready)
    return [siap.map((q) => gambar(q, true)), siap.map((q) => gambar(q, false))]
  }, [petak, rincian, warna])
  return (
    <div
      ref={wadah}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-disabled={!r}
      aria-valuemin={0}
      aria-valuemax={Math.round(total)}
      aria-valuenow={Math.round(lewat)}
      aria-valuetext={r ? jam(lewat) + (bagian.length > 1 ? `, bagian ${r.nomor}` : '') : 'Belum ada audio'}
      onKeyDown={tombol}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        setGeser(tunjuk(e))
      }}
      onPointerMove={(e) => geser && setGeser(tunjuk(e))}
      onPointerUp={() => {
        if (geser) ke(geser)
        setGeser(undefined)
      }}
      onPointerCancel={() => setGeser(undefined)}
      className="flex h-11 min-w-0 flex-1 cursor-pointer touch-pan-y items-center rounded-kontrol select-none"
    >
      {lebar > 0 && (
        <svg width={lebar} height={tinggi} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden className="overflow-visible">
          {petak.map((q) => (
            <Kapsul key={q.id} p={q} warnanya={warna.get(q.id)!} aktif={bagian.length > 1 && q.id === titik.id} />
          ))}
          <g>{semua}</g>
          <g style={{ clipPath: `inset(0 ${lebar - jarum}px 0 0)` }}>{terputar}</g>
          {r && <path d={`M${jarum} -1V${tinggi + 1}`} strokeWidth={2} className="text-aksen" />}
        </svg>
      )}
    </div>
  )
}

/** Waktu dipisah dari pita supaya hanya teks ini yang digambar ulang di setiap bingkai layar. */
function Waktu({ suara, awal, total }: { suara: Suara; awal: number; total: number }) {
  return (
    <span className="block text-kecil text-teks-2 tabular-nums">
      <span className="text-teks">{jam(awal + useDetik(suara))}</span>
      <span className="max-lebar:hidden"> / {jam(total)}</span>
    </span>
  )
}

export function TombolPutar({ main, label, onClick, disabled, utama, className = '' }: { main: boolean; label: string; onClick: () => void; disabled?: boolean; utama?: boolean; className?: string }) {
  const Gambar = main ? Pause : Play
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-bulat ${utama ? 'bg-(--suara) text-di-suara hover:opacity-90 disabled:bg-angkat disabled:text-teks-2' : 'hover:bg-angkat active:bg-aksen-lembut'} ${className}`}
    >
      <Gambar className={`size-4.5 ${main ? '' : 'translate-x-px'}`} fill="currentColor" strokeWidth={main ? 0 : 1.5} aria-hidden />
    </button>
  )
}

type Props = { bagian: Bagian[]; urutan: PitaProps['urutan']; kendali: Kendali; speed: number; rincian: PitaProps['rincian']; putar: () => void; children: ReactNode; className: string }

export function Pemutar({ bagian, urutan, kendali, speed, rincian, putar, children, className }: Props) {
  const { suara, kini, ke } = kendali
  const akhir = kendali.ruas.at(-1)
  const dibuka = bagian.find((b) => b.id === kini?.id)
  return (
    <section aria-label="Pemutar" className={`flex items-center gap-3 px-3 pt-3 [grid-area:pemutar] lebar:m-2 lebar:gap-4 lebar:rounded-panel lebar:border lebar:border-garis lebar:bg-panel lebar:p-3 lebar:shadow-panel ${className}`}>
      <TombolPutar utama main={suara.main} label={suara.main ? 'Jeda' : 'Putar'} onClick={putar} disabled={!kini} className={warnaSuara(dibuka ? urutan(dibuka) : 0)} />
      <div className="shrink-0 max-lebar:order-1 lebar:w-28">
        {kini && (
          <span className="block truncate font-medium max-lebar:hidden">
            {dibuka?.speaker || `Bagian ${kini.nomor} dari ${bagian.length}`}
          </span>
        )}
        <Waktu suara={suara} awal={kini?.awal ?? 0} total={akhir ? akhir.awal + akhir.detik : 0} />
      </div>
      <Pita bagian={bagian} urutan={urutan} suara={suara} kini={kini?.id} speed={speed} rincian={rincian} ke={ke} label="Posisi putar" />
      {children}
    </section>
  )
}
