import { Ellipsis, GitCompareArrows, RotateCw } from 'lucide-react'
import { tanpaTag, teksGagal, type Bagian } from '../naskah'
import { kelasIsiMenu, Menu } from './dasar/Menu'
import { Status } from './dasar/Status'
import { Tombol } from './dasar/Tombol'
import { jam } from '../pemutar'
import { warnaSuara } from '../suara'
import { TombolPutar } from './Pemutar'

type Props = {
  bagian: Bagian[]
  /** Urutan pembicara tiap bagian, untuk warnanya. */
  urutan: (b: Bagian) => number
  /** Alasan jatah tidak bisa dipakai sekarang; selama ada, membuat ulang dinonaktifkan. */
  terhalang: boolean
  /** Bagian yang sedang dibuka di pemutar. */
  dibuka: string
  main: boolean
  putar: (id: string) => void
  buat: (id: string) => void
  banding: (id: string) => void
}

export function DaftarBagian({ bagian, urutan, terhalang, dibuka, main, putar, buat, banding }: Props) {
  if (bagian.length === 0) return <p className="px-4 py-2 text-teks-2">Bagian naskah muncul di sini setelah kamu menulis.</p>
  return (
    <ol className="px-2 pb-2">
      {bagian.map((b, i) => {
        const nomor = i + 1
        const terbuka = b.id === dibuka
        const ulang = (label: string) => (
          <Tombol garis disabled={terhalang} onClick={() => buat(b.id)} aria-label={`${label} bagian ${nomor} (1 request)`} className="shrink-0 px-2.5! text-kecil lebar:min-h-8!">
            {label} (1 request)
          </Tombol>
        )
        return (
          <li
            key={b.id}
            id={`bagian-${b.id}`}
            tabIndex={-1}
            className={`mb-0.5 flex min-h-14 flex-wrap items-center gap-x-1 rounded-kontrol py-1 pr-1 pl-2.5 focus:animate-nyala ${warnaSuara(urutan(b))} ${terbuka ? 'bg-(--suara)/12' : b.status === 'gagal' ? 'bg-gagal-latar' : 'hover:bg-angkat'}`}
          >
            <span className="min-w-0 flex-1">
              <span className="flex gap-2">
                <span className="min-w-4.5 text-teks-2 tabular-nums">{nomor}</span>
                <span className="truncate">{tanpaTag(b.text) || b.text}</span>
              </span>
              <span className="mt-0.5 flex items-center gap-2 pl-6.5 text-kecil text-teks-2 tabular-nums">
                <Status nilai={b.status} />
                {b.ready && jam(b.duration_ms / 1000)}
                {b.speaker && (
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="size-2 shrink-0 rounded-bulat bg-(--suara)" />
                    <span className="truncate">{b.speaker}</span>
                  </span>
                )}
              </span>
            </span>
            {b.status === 'berubah' && ulang('Buat ulang')}
            {b.status === 'gagal' && ulang('Coba lagi')}
            {b.ready && <TombolPutar main={terbuka && main} label={`${terbuka && main ? 'Jeda' : 'Putar'} bagian ${nomor}`} onClick={() => putar(b.id)} className="lebar:min-h-9 lebar:min-w-9" />}
            {(b.status === 'selesai' || b.versions > 1) && (
              <Menu label={`Tindakan untuk bagian ${nomor}`} tombol={<Ellipsis className="size-4.5" aria-hidden />}>
                {b.status === 'selesai' && (
                  <button type="button" disabled={terhalang} onClick={() => buat(b.id)} className={`${kelasIsiMenu} disabled:cursor-not-allowed disabled:text-teks-2`}>
                    <RotateCw className="size-4 text-teks-2" aria-hidden />
                    Buat ulang (1 request)
                  </button>
                )}
                {b.versions > 1 && (
                  <button type="button" onClick={() => banding(b.id)} className={kelasIsiMenu}>
                    <GitCompareArrows className="size-4 text-teks-2" aria-hidden />
                    Bandingkan versi
                  </button>
                )}
              </Menu>
            )}
            {b.status === 'gagal' && <p className="basis-full pr-3 pb-1 pl-6.5 text-kecil">{teksGagal[b.error] ?? teksGagal.layanan}</p>}
          </li>
        )
      })}
    </ol>
  )
}
