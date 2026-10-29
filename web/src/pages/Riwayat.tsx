import { AudioLines, History, MessagesSquare } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { api, pesan } from '../api'
import { Konfirmasi } from '../components/dasar/Konfirmasi'
import { GagalMuat, Kosong, Memuat } from '../components/dasar/Keadaan'
import { Tombol, TombolHapus } from '../components/dasar/Tombol'
import { pustaka, usePustaka, type Info } from '../pustaka'
import { pergi } from '../useAlamat'

const tanggal = (iso: string) => {
  const t = new Date(iso)
  return t.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: t.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}

export function Riwayat({ berubah }: { berubah: () => Promise<void> }) {
  const isi = usePustaka()
  const [siap, setSiap] = useState(false)
  const daftar = siap ? isi : undefined
  const [galat, setGalat] = useState('')
  const [hapus, setHapus] = useState<Info>()

  const muat = useCallback(async () => {
    setGalat('')
    try {
      await pustaka.muat()
      setSiap(true)
    } catch (e) {
      setGalat(pesan(e))
    }
  }, [])
  useEffect(() => void muat(), [muat])

  return (
    <>
      <h1 className="mb-6 text-judul font-semibold tracking-nama">Riwayat</h1>
      {galat ? (
        <GagalMuat pesan={galat} ulang={muat} />
      ) : !daftar ? (
        <Memuat label="Memuat riwayat" />
      ) : daftar.length === 0 ? (
        <Kosong
          Gambar={History}
          aksi={
            <Tombol utama onClick={() => pergi('/')}>
              Buka Studio
            </Tombol>
          }
        >
          Belum ada apa-apa di sini. Naskah yang kamu tulis di Studio muncul di halaman ini.
        </Kosong>
      ) : (
        <ul aria-label="Naskah" className="-mx-2">
          {daftar.map((n) => {
            const Gambar = n.mode === 'dialog' ? MessagesSquare : AudioLines
            return (
              <li key={n.id} className="flex items-center gap-1 rounded-kontrol pr-1 hover:bg-angkat">
                <a
                  href={`/naskah/${n.id}`}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey) return
                    e.preventDefault()
                    pergi(`/naskah/${n.id}`)
                  }}
                  className="flex min-h-15 min-w-0 flex-1 items-center gap-3 rounded-kontrol px-2 py-2"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-kontrol border border-garis bg-latar text-teks-2">
                    <Gambar className="size-4.5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{n.title || 'Tanpa judul'}</span>
                    <span className="block text-kecil text-teks-2">
                      {n.mode === 'dialog' ? 'Dialog' : 'Narasi'}, {tanggal(n.updated_at)}
                    </span>
                  </span>
                </a>
                <TombolHapus label={`Hapus ${n.title || 'naskah tanpa judul'}`} onClick={() => setHapus(n)} />
              </li>
            )
          })}
        </ul>
      )}
      {hapus && (
        <Konfirmasi
          bahaya
          judul="Hapus naskah"
          teks={`Hapus naskah "${hapus.title}"? Audionya ikut terhapus dan tidak bisa dikembalikan.`}
          aksi="Hapus"
          sibuk="Menghapus…"
          tutup={() => setHapus(undefined)}
          jalankan={async () => {
            await api('DELETE', `/scripts/${hapus.id}`)
            pustaka.buang(hapus.id)
            setHapus(undefined)
            await berubah() // bagian yang masih antre mengembalikan jatah
          }}
        />
      )}
    </>
  )
}
