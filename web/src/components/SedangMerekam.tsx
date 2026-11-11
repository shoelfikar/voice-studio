import { Square } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Mikrofon } from '../audio/mikrofon'
import { jam } from '../pemutar'
import { Tombol } from './dasar/Tombol'

/** Waktu, meter level, dan tombol berhenti selama mikrofon menyala. */
export function SedangMerekam({ r, batas }: { r: Pick<Mikrofon, 'sejak' | 'level' | 'hentikan'>; batas?: number }) {
  const [detik, setDetik] = useState(0)
  const [level, setLevel] = useState(0)
  useEffect(() => {
    const t = setInterval(() => {
      setDetik((performance.now() - r.sejak) / 1000)
      setLevel(r.level())
    }, 100)
    return () => clearInterval(t)
  }, [r])
  return (
    <div className="rounded-panel bg-latar p-4">
      <p className="flex items-center gap-2">
        <span className="size-2 rounded-bulat bg-gagal" />
        <span role="status">Merekam</span>
        <span className="ml-auto text-naskah tabular-nums">
          <span role="timer" className="font-semibold">
            {jam(detik)}
          </span>
          {batas && <span className="text-teks-2"> / {jam(batas)}</span>}
        </span>
      </p>
      <div aria-hidden className="mt-3 mb-4 h-1.5 overflow-hidden rounded-bulat bg-aksen-lembut">
        <div className="h-full origin-left rounded-bulat bg-aksen" style={{ transform: `scaleX(${level})` }} />
      </div>
      <Tombol utama onClick={r.hentikan} className="w-full">
        <Square className="size-3.5 fill-current" aria-hidden />
        Selesai
      </Tombol>
    </div>
  )
}
