import { tanpaTag, teksGagal, type Bagian } from '../naskah'
import { kelasIsiMenu, Menu } from './dasar/Menu'
import { Ikon } from './dasar/Ikon'
import { Status } from './dasar/Status'
import { Tombol } from './dasar/Tombol'
import { jam } from '../pemutar'
import { TombolPutar } from './Pemutar'

type Props = {
  bagian: Bagian[]
  /** Alasan jatah tidak bisa dipakai sekarang; selama ada, membuat ulang dinonaktifkan. */
  terhalang: boolean
  /** Bagian yang sedang dibuka di pemutar. */
  dibuka: string
  main: boolean
  putar: (id: string) => void
  buat: (id: string) => void
  banding: (id: string) => void
}

export function DaftarBagian({ bagian, terhalang, dibuka, main, putar, buat, banding }: Props) {
  if (bagian.length === 0) return <p className="p-4 text-teks-2">Bagian naskah muncul di sini setelah kamu menulis.</p>
  return (
    <ol>
      {bagian.map((b, i) => {
        const nomor = i + 1
        const terbuka = b.id === dibuka
        const ulang = (label: string) => (
          <Tombol disabled={terhalang} onClick={() => buat(b.id)} aria-label={`${label} bagian ${nomor} (1 request)`} className="shrink-0 px-2! text-kecil">
            {label} (1 request)
          </Tombol>
        )
        return (
          <li
            key={b.id}
            id={`bagian-${b.id}`}
            tabIndex={-1}
            className={`flex min-h-16 flex-wrap items-center border-b border-garis py-1 pr-2 pl-4 focus:animate-nyala ${terbuka ? 'bg-aksen-lembut' : b.status === 'gagal' ? 'bg-gagal-latar' : ''}`}
          >
            <span className="min-w-0 flex-1">
              <span className="flex gap-2">
                <span className="text-teks-2 tabular-nums">{nomor}</span>
                <span className="truncate">{tanpaTag(b.text) || b.text}</span>
              </span>
              <span className="flex items-center gap-2 text-kecil text-teks-2 tabular-nums">
                <Status nilai={b.status} />
                {b.ready && jam(b.duration_ms / 1000)}
                {b.speaker && <span className="truncate">{b.speaker}</span>}
              </span>
            </span>
            {b.status === 'berubah' && ulang('Buat ulang')}
            {b.status === 'gagal' && ulang('Coba lagi')}
            {b.ready && <TombolPutar main={terbuka && main} label={`${terbuka && main ? 'Jeda' : 'Putar'} bagian ${nomor}`} onClick={() => putar(b.id)} className="lebar:min-h-9 lebar:min-w-9" />}
            {(b.status === 'selesai' || b.versions > 1) && (
              <Menu label={`Tindakan untuk bagian ${nomor}`} tombol={<Ikon nama="menu" />}>
                {b.status === 'selesai' && (
                  <button type="button" disabled={terhalang} onClick={() => buat(b.id)} className={`${kelasIsiMenu} disabled:cursor-not-allowed disabled:text-teks-2`}>
                    Buat ulang (1 request)
                  </button>
                )}
                {b.versions > 1 && (
                  <button type="button" onClick={() => banding(b.id)} className={kelasIsiMenu}>
                    Bandingkan versi
                  </button>
                )}
              </Menu>
            )}
            {b.status === 'gagal' && <p className="basis-full pr-3 pb-1 text-kecil">{teksGagal[b.error] ?? teksGagal.layanan}</p>}
          </li>
        )
      })}
    </ol>
  )
}
