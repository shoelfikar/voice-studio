import { AudioLines, History, MessagesSquare, Mic } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { api, pesan } from '../api'
import { Konfirmasi } from '../components/dasar/Konfirmasi'
import { GagalMuat, Kosong, Memuat } from '../components/dasar/Keadaan'
import { Tombol, TombolHapus } from '../components/dasar/Tombol'
import { pustaka, useDaftar } from '../pustaka'
import { daftarTranskrip, suntingan, teksHapus } from '../transkrip'
import { pergi } from '../useAlamat'

const tanggal = (iso: string) => {
  const t = new Date(iso)
  return t.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: t.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}

type Baris = { id: string; judul: string; jenis: 'Narasi' | 'Dialog' | 'Transkrip'; waktu: string }
const gambar = { Narasi: AudioLines, Dialog: MessagesSquare, Transkrip: Mic }
const alamat = (b: Baris) => `/${b.jenis === 'Transkrip' ? 'transkripsi' : 'naskah'}/${b.id}`

export function Riwayat({ berubah }: { berubah: () => Promise<void> }) {
  const naskah = useDaftar(pustaka)
  const transkrip = useDaftar(daftarTranskrip)
  const [siap, setSiap] = useState(false)
  const daftar =
    siap && naskah && transkrip
      ? [
          ...naskah.map((n): Baris => ({ id: n.id, judul: n.title, jenis: n.mode === 'dialog' ? 'Dialog' : 'Narasi', waktu: n.updated_at })),
          ...transkrip.map((t): Baris => ({ id: t.id, judul: t.title, jenis: 'Transkrip', waktu: t.created_at })),
        ].sort((a, b) => b.waktu.localeCompare(a.waktu))
      : undefined
  const [galat, setGalat] = useState('')
  const [hapus, setHapus] = useState<Baris>()

  const muat = useCallback(async () => {
    setGalat('')
    try {
      await Promise.all([pustaka.muat(), daftarTranskrip.muat()])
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
          Belum ada apa-apa di sini. Naskah dari Studio dan hasil transkripsi muncul di halaman ini.
        </Kosong>
      ) : (
        <ul aria-label="Riwayat" className="-mx-2">
          {daftar.map((n) => {
            const Gambar = gambar[n.jenis]
            return (
              <li key={n.id} className="flex items-center gap-1 rounded-kontrol pr-1 hover:bg-angkat">
                <a
                  href={alamat(n)}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey) return
                    e.preventDefault()
                    pergi(alamat(n))
                  }}
                  className="flex min-h-15 min-w-0 flex-1 items-center gap-3 rounded-kontrol px-2 py-2"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-kontrol border border-garis bg-latar text-teks-2">
                    <Gambar className="size-4.5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{n.judul || 'Tanpa judul'}</span>
                    <span className="block text-kecil text-teks-2">
                      {n.jenis}, {tanggal(n.waktu)}
                    </span>
                  </span>
                </a>
                <TombolHapus label={`Hapus ${n.judul || 'naskah tanpa judul'}`} onClick={() => setHapus(n)} />
              </li>
            )
          })}
        </ul>
      )}
      {hapus && (
        <Konfirmasi
          bahaya
          judul={hapus.jenis === 'Transkrip' ? 'Hapus transkrip' : 'Hapus naskah'}
          teks={hapus.jenis === 'Transkrip' ? teksHapus(hapus.judul) : `Hapus naskah "${hapus.judul}"? Audionya ikut terhapus dan tidak bisa dikembalikan.`}
          aksi="Hapus"
          sibuk="Menghapus…"
          tutup={() => setHapus(undefined)}
          jalankan={async () => {
            if (hapus.jenis === 'Transkrip') {
              await api('DELETE', `/transcripts/${hapus.id}`)
              suntingan.buang(hapus.id)
              daftarTranskrip.buang(hapus.id)
            } else {
              await api('DELETE', `/scripts/${hapus.id}`)
              pustaka.buang(hapus.id)
            }
            setHapus(undefined)
            await berubah() // bagian yang masih antre mengembalikan jatah
          }}
        />
      )}
    </>
  )
}
