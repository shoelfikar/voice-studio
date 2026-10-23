import { tanpaTag, teksGagal, type Bagian } from '../naskah'
import { kelasIsiMenu, Menu } from './dasar/Menu'
import { Status } from './dasar/Status'
import { Tombol } from './dasar/Tombol'

type Props = {
  bagian: Bagian[]
  /** Alasan jatah tidak bisa dipakai sekarang; selama ada, membuat ulang dinonaktifkan. */
  terhalang: boolean
  terputar: string
  putar: (audio: string) => void
  buat: (id: string) => void
}

export const Ikon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" className="size-5" fill="currentColor" aria-hidden>
    <path d={d} />
  </svg>
)

const durasi = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

export function DaftarBagian({ bagian, terhalang, terputar, putar, buat }: Props) {
  if (bagian.length === 0) return <p className="p-4 text-teks-2">Bagian naskah muncul di sini setelah kamu menulis.</p>
  return (
    <ol>
      {bagian.map((b, i) => {
        const nomor = i + 1
        const main = b.audio !== '' && b.audio === terputar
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
            className={`flex min-h-16 flex-wrap items-center border-b border-garis py-1 pr-2 pl-4 focus:animate-nyala ${main ? 'bg-aksen-lembut' : b.status === 'gagal' ? 'bg-gagal-latar' : ''}`}
          >
            <span className="min-w-0 flex-1">
              <span className="flex gap-2">
                <span className="text-teks-2 tabular-nums">{nomor}</span>
                <span className="truncate">{tanpaTag(b.text) || b.text}</span>
              </span>
              <span className="flex items-center gap-2 text-kecil text-teks-2 tabular-nums">
                <Status nilai={b.status} />
                {b.status === 'selesai' && durasi(b.duration_ms)}
              </span>
            </span>
            {b.status === 'berubah' && ulang('Buat ulang')}
            {b.status === 'gagal' && ulang('Coba lagi')}
            {b.status === 'selesai' && (
              <>
                <button
                  type="button"
                  onClick={() => putar(b.audio)}
                  aria-label={`${main ? 'Jeda' : 'Putar'} bagian ${nomor}`}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-kontrol text-aksen hover:bg-angkat lebar:min-h-9 lebar:min-w-9"
                >
                  <Ikon d={main ? 'M4 3h3v10H4zM9 3h3v10H9z' : 'M4 2.5v11l9-5.5z'} />
                </button>
                <Menu label={`Tindakan untuk bagian ${nomor}`} tombol={<Ikon d="M8 2a1.3 1.3 0 1 1 0 2.6A1.3 1.3 0 0 1 8 2zM8 6.7a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6zM8 11.4A1.3 1.3 0 1 1 8 14a1.3 1.3 0 0 1 0-2.6z" />}>
                  <button type="button" disabled={terhalang} onClick={() => buat(b.id)} className={`${kelasIsiMenu} disabled:cursor-not-allowed disabled:text-teks-2`}>
                    Buat ulang (1 request)
                  </button>
                </Menu>
              </>
            )}
            {b.status === 'gagal' && <p className="basis-full pr-3 pb-1 text-kecil">{teksGagal[b.error] ?? teksGagal.layanan}</p>}
          </li>
        )
      })}
    </ol>
  )
}
