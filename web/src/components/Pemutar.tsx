import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { Bagian } from '../naskah'
import { batang, jam, susunan, susunPita, titikDi, titikPita, type Petak, type Rincian, type Titik } from '../pemutar'
import { useDetik, type Pemutar as Kendali, type Suara } from '../usePemutar'
import { Ikon } from './dasar/Ikon'

const tinggi = 32
const tengah = tinggi / 2

/** Garis yang menggambar satu bagian. Bentuknya berbeda tiap status, jadi terbaca tanpa warna. */
function garis(p: Petak, r?: Rincian) {
  if (p.ready) {
    const n = Math.max(1, Math.floor(p.lebar / 4))
    const jarak = p.lebar / n
    return batang(r?.peaks ?? [], n)
      .map((v, k) => {
        const h = Math.max(1, Math.min(1, v * 1.5) * (tengah - 2)) // suara orang jarang mencapai puncak skala
        return `M${(p.x + (k + 0.5) * jarak).toFixed(1)} ${(tengah - h).toFixed(1)}v${(2 * h).toFixed(1)}`
      })
      .join('')
  }
  const [a, b] = [p.x + 1, p.x + Math.max(1, p.lebar - 1)]
  if (p.status === 'gagal') return `M${a} 5v${tinggi - 10}M${b} 5v${tinggi - 10}`
  return `M${a} ${tengah}H${b}`
}
const putus = (p: Petak) => (p.ready || p.status === 'gagal' ? undefined : p.status === 'tertahan' ? '0 5' : '4 4')
const warna = (p: Petak) => (p.ready ? 'text-batas' : p.status === 'gagal' ? 'text-gagal' : p.status === 'tertahan' ? 'text-tahan' : 'text-teks-2')

type PitaProps = {
  bagian: Bagian[]
  suara: Suara
  /** Bagian yang sedang dibuka. */
  kini?: string
  speed: number
  rincian: (audio: string) => Rincian | undefined
  ke: (t: Titik) => void
  label: string
}

/** Pita bagian: satu slider untuk seluruh naskah, dan lebar tiap bagian mengikuti panjangnya. */
export function Pita({ bagian, suara, kini, speed, rincian, ke, label }: PitaProps) {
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
    const gambar = (q: Petak, kelas: string) => (
      <path key={q.id + q.audio} d={garis(q, rincian(q.audio))} strokeDasharray={putus(q)} className={`${kelas} ${q.ready && !adaSejakAwal.current.has(q.audio) ? 'origin-center animate-tumbuh' : ''}`} />
    )
    return [petak.map((q) => gambar(q, warna(q))), petak.filter((q) => q.ready).map((q) => gambar(q, 'text-aksen'))]
  }, [petak, rincian])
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
          <g>{semua}</g>
          <g style={{ clipPath: `inset(0 ${lebar - jarum}px 0 0)` }}>{terputar}</g>
          {r && <path d={`M${jarum} 0V${tinggi}`} className="text-aksen" />}
        </svg>
      )}
    </div>
  )
}

/** Waktu dipisah dari pita supaya hanya teks ini yang digambar ulang di setiap bingkai layar. */
function Waktu({ suara, awal }: { suara: Suara; awal: number }) {
  return <span className="text-kecil tabular-nums">{jam(awal + useDetik(suara))}</span>
}

export function TombolPutar({ main, label, onClick, disabled, className = '' }: { main: boolean; label: string; onClick: () => void; disabled?: boolean; className?: string }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-kontrol text-aksen hover:bg-angkat active:bg-aksen-lembut disabled:text-teks-2 ${className}`}
    >
      <Ikon nama={main ? 'jeda' : 'putar'} />
    </button>
  )
}

type Props = { bagian: Bagian[]; kendali: Kendali; speed: number; rincian: PitaProps['rincian']; putar: () => void; children: ReactNode; className: string }

export function Pemutar({ bagian, kendali, speed, rincian, putar, children, className }: Props) {
  const { suara, kini, ke } = kendali
  return (
    <section aria-label="Pemutar" className={`flex items-center gap-2 border-t border-garis bg-panel pr-4 pl-1 [grid-area:pemutar] lebar:pl-2 ${className}`}>
      <TombolPutar main={suara.main} label={suara.main ? 'Jeda' : 'Putar'} onClick={putar} disabled={!kini} />
      <Pita bagian={bagian} suara={suara} kini={kini?.id} speed={speed} rincian={rincian} ke={ke} label="Posisi putar" />
      <Waktu suara={suara} awal={kini?.awal ?? 0} />
      {children}
    </section>
  )
}
