import type { ReactNode } from 'react'
import { contohDialog, teksBaca } from '../naskah'
import { warnaSuara } from '../suara'
import { Inisial } from './dasar/Inisial'
import { NamaAplikasi } from './Kerangka'

/** Layar sebelum masuk: isinya di panel, dan di laptop ditemani cuplikan dialog. */
export const Depan = ({ judul, children }: { judul: string; children: ReactNode }) => (
  <div className="grid min-h-dvh lebar:grid-cols-2 lebar:p-2">
    <main className="flex flex-col bg-panel p-4 lebar:rounded-panel lebar:border lebar:border-garis lebar:p-6">
      <NamaAplikasi />
      <div className="mx-auto w-full max-w-form pt-14 lebar:my-auto lebar:pt-0">
        <h1 className="mb-6 text-judul font-semibold tracking-nama">{judul}</h1>
        {children}
      </div>
    </main>
    <Cuplikan />
  </div>
)

const batang = (benih: number) =>
  Array.from({ length: 48 }, (_, i) => {
    const t = 2 + 12 * Math.abs(Math.sin(i * 0.9 + benih * 2) * Math.sin(i * 0.23 + benih))
    return `M${i * 7 + 4} ${(16 - t).toFixed(1)}v${(2 * t).toFixed(1)}`
  }).join('')

/** Hiasan: contoh dialog dengan warna tiap suara, dan giliran kedua seperti sedang diputar. */
const Cuplikan = () => (
  <div aria-hidden className="hidden items-center justify-center p-10 lebar:flex">
    <ul className="flex w-full max-w-md flex-col gap-3">
      {contohDialog.turns.map((g, i) => (
        <li key={i} className={`rounded-panel p-4 ${warnaSuara(g.speaker)} ${i === 1 ? 'bg-(--suara)/8' : ''}`}>
          <span className="flex items-center gap-2 font-medium">
            <Inisial nama={contohDialog.speakers[g.speaker].name} urutan={g.speaker} />
            {contohDialog.speakers[g.speaker].name}
          </span>
          <p className="my-2 text-naskah">
            {teksBaca(g.text)
              .split(' ')
              .map((kata, k) => (
                <span key={k}>
                  <span className={i === 1 && k === 1 ? 'rounded-tag bg-(--suara) text-di-suara' : ''}>{kata}</span>{' '}
                </span>
              ))}
          </p>
          <svg viewBox="0 0 337 32" className="block w-full stroke-(--suara)" strokeWidth="3" strokeLinecap="round">
            <path d={batang(i + 1)} />
          </svg>
        </li>
      ))}
    </ul>
  </div>
)
