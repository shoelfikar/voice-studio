import { useCallback, useEffect, useState } from 'react'
import { api, pesan } from '../api'
import { Konfirmasi } from '../components/dasar/Konfirmasi'
import { Tombol } from '../components/dasar/Tombol'
import type { Naskah } from '../naskah'
import { pergi } from '../useAlamat'

type Info = Pick<Naskah, 'id' | 'title' | 'mode'> & { updated_at: string }

const tanggal = (iso: string) => {
  const t = new Date(iso)
  return t.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: t.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}

export function Riwayat({ berubah }: { berubah: () => Promise<void> }) {
  const [daftar, setDaftar] = useState<Info[]>()
  const [galat, setGalat] = useState('')
  const [hapus, setHapus] = useState<Info>()

  const muat = useCallback(async () => {
    setGalat('')
    try {
      setDaftar(await api<Info[]>('GET', '/scripts'))
    } catch (e) {
      setGalat(pesan(e))
    }
  }, [])
  useEffect(() => void muat(), [muat])

  return (
    <>
      <h1 className="mb-4 text-judul font-semibold">Riwayat</h1>
      {galat ? (
        <div role="alert" className="rounded-kontrol bg-gagal-latar p-4">
          <p className="mb-2 text-gagal">{galat}</p>
          <Tombol onClick={muat}>Coba lagi</Tombol>
        </div>
      ) : !daftar ? (
        <div role="status" aria-label="Memuat riwayat">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex min-h-16 items-center border-b border-garis">
              <span className="h-4 w-40 rounded-tag bg-angkat" />
            </div>
          ))}
        </div>
      ) : daftar.length === 0 ? (
        <div className="py-6">
          <p className="mb-4 text-teks-2">Belum ada apa-apa di sini. Naskah yang kamu tulis di Studio muncul di halaman ini.</p>
          <Tombol utama onClick={() => pergi('/')}>
            Buka Studio
          </Tombol>
        </div>
      ) : (
        <ul aria-label="Naskah" className="border-t border-garis">
          {daftar.map((n) => (
            <li key={n.id} className="flex items-center gap-2 border-b border-garis">
              <a
                href={`/naskah/${n.id}`}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) return
                  e.preventDefault()
                  pergi(`/naskah/${n.id}`)
                }}
                className="min-w-0 flex-1 rounded-kontrol px-2 py-2 hover:bg-angkat lebar:grid lebar:grid-cols-[minmax(0,1fr)_6rem_7rem] lebar:items-center lebar:gap-4"
              >
                <span className="block truncate font-semibold">{n.title}</span>
                <span className="text-kecil text-teks-2">{n.mode === 'dialog' ? 'Dialog' : 'Narasi'}</span>
                <span className="text-kecil text-teks-2 max-lebar:before:content-[',_']">{tanggal(n.updated_at)}</span>
              </a>
              <Tombol onClick={() => setHapus(n)} aria-label={`Hapus ${n.title}`} className="shrink-0 px-3!">
                Hapus
              </Tombol>
            </li>
          ))}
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
            setDaftar((d) => d!.filter((x) => x.id !== hapus.id))
            setHapus(undefined)
            await berubah() // bagian yang masih antre mengembalikan jatah
          }}
        />
      )}
    </>
  )
}
