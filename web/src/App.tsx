import { useCallback, useEffect, useState } from 'react'
import { api, Galat, pesan, sisaJatah, type Akun } from './api'
import { Depan } from './components/Depan'
import { Kerangka } from './components/Kerangka'
import { Tombol } from './components/dasar/Tombol'
import { Admin } from './pages/Admin'
import { GantiPassword } from './pages/GantiPassword'
import { Masuk } from './pages/Masuk'
import { Riwayat } from './pages/Riwayat'
import { Studio } from './pages/Studio'
import { Suara } from './pages/Suara'
import { Transkripsi } from './pages/Transkripsi'
import { kosongkanRekaman } from './audio/rekaman'
import { pustaka } from './pustaka'
import { useJagaFokus } from './fokus'
import { daftarTranskrip, suntingan } from './transkrip'
import { useAlamat } from './useAlamat'

type Sesi = { jenis: 'memuat' | 'keluar' | 'wajib-ganti' } | { jenis: 'gagal'; pesan: string } | { jenis: 'masuk'; akun: Akun }

export function App() {
  const [sesi, setSesi] = useState<Sesi>({ jenis: 'memuat' })
  const [alamat] = useAlamat()
  useJagaFokus()

  const muat = useCallback(async () => {
    try {
      setSesi({ jenis: 'masuk', akun: await api<Akun>('GET', '/me') })
    } catch (e) {
      const kode = e instanceof Galat ? e.kode : ''
      if (kode === 'belum_masuk') setSesi({ jenis: 'keluar' })
      else if (kode === 'wajib_ganti_password') setSesi({ jenis: 'wajib-ganti' })
      // Gangguan sesaat tidak boleh menutup halaman yang sedang dipakai.
      else setSesi((s) => (s.jenis === 'masuk' ? s : { jenis: 'gagal', pesan: pesan(e) }))
    }
  }, [])

  useEffect(() => void muat(), [muat])

  const masuk = sesi.jenis === 'masuk'
  useEffect(() => {
    if (!masuk) {
      // Akun berikutnya bisa orang lain.
      for (const x of [pustaka, daftarTranskrip, suntingan]) x.kosongkan()
      return kosongkanRekaman()
    }
    // Sesi bisa berakhir di tengah pemakaian, misalnya karena akun dinonaktifkan.
    addEventListener('sesi-berubah', muat)
    return () => removeEventListener('sesi-berubah', muat)
  }, [masuk, muat])

  switch (sesi.jenis) {
    case 'memuat':
      return null
    case 'keluar':
      return <Masuk selesai={muat} />
    case 'wajib-ganti':
      return <GantiPassword wajib selesai={muat} />
    case 'gagal':
      return (
        <Depan judul="Studio Suara tidak bisa dimuat">
          <p className="mb-6 text-teks-2">{sesi.pesan}</p>
          <Tombol utama onClick={muat}>Coba lagi</Tombol>
        </Depan>
      )
    case 'masuk': {
      const { akun } = sesi
      const password = alamat === '/password'
      const admin = alamat === '/admin' && akun.is_admin
      const riwayat = alamat === '/riwayat'
      const suara = alamat === '/suara'
      const transkrip = /^\/transkripsi(?:\/(\w+))?$/.exec(alamat)
      return (
        <Kerangka akun={akun} penuh={!admin && !riwayat && !suara && !password} keluar={() => setSesi({ jenis: 'keluar' })}>
          {password ? (
            <GantiPassword selesai={muat} />
          ) : admin ? (
            <Admin saya={akun} berubah={muat} />
          ) : riwayat ? (
            <Riwayat berubah={muat} />
          ) : suara ? (
            <Suara />
          ) : transkrip ? (
            <Transkripsi id={transkrip[1] ?? ''} sisa={sisaJatah(akun)} berubah={muat} />
          ) : (
            <Studio akun={akun.id} admin={akun.is_admin} sisa={sisaJatah(akun)} berubah={muat} />
          )}
        </Kerangka>
      )
    }
  }
}
