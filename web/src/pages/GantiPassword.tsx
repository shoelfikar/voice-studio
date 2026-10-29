import { useState, type FormEvent } from 'react'
import { api, Galat, pesan } from '../api'
import { Isian } from '../components/dasar/Isian'
import { Tombol } from '../components/dasar/Tombol'
import { Depan } from '../components/Depan'
import { pergi } from '../useAlamat'

export function GantiPassword({ wajib, selesai }: { wajib?: boolean; selesai: () => Promise<void> }) {
  const [galat, setGalat] = useState<{ kode: string; pesan: string }>()
  const [sibuk, setSibuk] = useState(false)

  const kirim = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (sibuk) return
    const f = new FormData(e.currentTarget)
    if (f.get('baru') !== f.get('ulang')) {
      setGalat({ kode: 'ulang', pesan: 'Kedua password baru belum sama.' })
      return
    }
    setSibuk(true)
    setGalat(undefined)
    try {
      await api('POST', '/me/password', { old: f.get('lama') ?? '', new: f.get('baru') })
      if (!wajib) pergi('/')
      await selesai()
    } catch (e) {
      const kode = e instanceof Galat ? e.kode : ''
      if (kode === 'belum_masuk') return selesai()
      setGalat({ kode, pesan: pesan(e) })
      setSibuk(false)
    }
  }
  const di = (kode: string) => (galat?.kode === kode ? galat.pesan : undefined)

  const isi = (
    <form onSubmit={kirim} className="flex max-w-form flex-col gap-4">
      {!wajib && <Isian label="Password sekarang" name="lama" type="password" autoComplete="current-password" required autoFocus galat={di('password_lama')} />}
      <Isian label="Password baru" name="baru" type="password" autoComplete="new-password" minLength={10} required autoFocus={wajib} bantuan="Minimal 10 karakter." galat={di('password_baru')} />
      <Isian label="Ulangi password baru" name="ulang" type="password" autoComplete="new-password" required galat={di('ulang')} />
      {galat && !['password_lama', 'password_baru', 'ulang'].includes(galat.kode) && (
        <p role="alert" className="text-gagal">
          {galat.pesan}
        </p>
      )}
      <Tombol utama type="submit" sibuk={sibuk && 'Menyimpan…'}>
        Simpan password
      </Tombol>
      {!wajib && <Tombol onClick={() => pergi('/')}>Batal</Tombol>}
      <p className="text-teks-2">Setelah disimpan, perangkat lain harus masuk lagi.</p>
    </form>
  )
  if (wajib) return <Depan judul="Buat password barumu">{isi}</Depan>
  return (
    <>
      <h1 className="mb-6 text-judul font-semibold tracking-nama">Ganti password</h1>
      {isi}
    </>
  )
}
