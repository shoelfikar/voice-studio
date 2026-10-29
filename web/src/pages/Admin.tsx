import { Ellipsis, Plus, TriangleAlert, Users } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, pesan, type Akun, type KuotaAkun } from '../api'
import { Dialog } from '../components/dasar/Dialog'
import { Inisial } from '../components/dasar/Inisial'
import { Isian } from '../components/dasar/Isian'
import { GagalMuat, Kosong, Memuat } from '../components/dasar/Keadaan'
import { Konfirmasi } from '../components/dasar/Konfirmasi'
import { kelasIsiMenu, Menu } from '../components/dasar/Menu'
import { Status } from '../components/dasar/Status'
import { Tombol } from '../components/dasar/Tombol'
import { SuaraTim } from '../components/SuaraTim'

type Buka = { apa: 'buat' } | { apa: 'password'; username: string; password: string } | { apa: 'reset' | 'hapus'; akun: Akun }

const kolom = 'lebar:grid lebar:grid-cols-[minmax(0,1fr)_12rem_7rem_2.25rem] lebar:items-center lebar:gap-4'

export function Admin({ saya, berubah }: { saya: Akun; berubah: () => Promise<void> }) {
  const [daftar, setDaftar] = useState<Akun[]>()
  const [galat, setGalat] = useState('')
  const [buka, setBuka] = useState<Buka>()
  const tutup = () => setBuka(undefined)

  const muat = useCallback(async () => {
    setGalat('')
    try {
      setDaftar(await api<Akun[]>('GET', '/admin/users'))
    } catch (e) {
      setGalat(pesan(e))
    }
  }, [])
  useEffect(() => void muat(), [muat])

  const [kuota, setKuota] = useState<KuotaAkun | null>() // null: tidak diketahui
  useEffect(() => {
    api<KuotaAkun>('GET', '/admin/quota').then(setKuota, () => setKuota(null))
  }, [])

  const ubah = async (akun: Akun, isi: object) => {
    const r = await api<{ user: Akun; password?: string }>('PATCH', `/admin/users/${akun.id}`, isi)
    setDaftar((d) => d?.map((a) => (a.id === akun.id ? r.user : a)))
    if (akun.id === saya.id) await berubah() // sisa jatah di sidebar
    return r
  }

  return (
    <>
      <h1 className="mb-6 text-judul font-semibold tracking-nama">Admin</h1>
      <Kuota kuota={kuota} daftar={daftar} />

      <section aria-labelledby="judul-akun">
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 id="judul-akun" className="text-naskah font-semibold">
            Akun
          </h2>
          <Tombol utama onClick={() => setBuka({ apa: 'buat' })}>
            <Plus className="size-4" aria-hidden />
            Buat akun
          </Tombol>
        </div>
        {galat ? (
          <GagalMuat pesan={galat} ulang={muat} />
        ) : !daftar ? (
          <Memuat label="Memuat daftar akun" />
        ) : (
          <>
            <div aria-hidden className={`hidden pb-1 text-kecil text-teks-2 ${kolom}`}>
              <span>Nama</span>
              <span>Terpakai hari ini / batas</span>
              <span>Status</span>
            </div>
            <ul aria-label="Akun">
              {daftar.map((a) => (
                <Baris key={a.id} akun={a} saya={a.id === saya.id} ubah={ubah} buka={setBuka} />
              ))}
            </ul>
            {daftar.length === 1 && (
              <div className="mt-3">
                <Kosong Gambar={Users}>Baru ada akunmu di sini. Buat akun untuk timmu.</Kosong>
              </div>
            )}
          </>
        )}
      </section>

      <SuaraTim />

      {buka?.apa === 'buat' && (
        <BuatAkun
          tutup={tutup}
          selesai={(u, password) => {
            setBuka({ apa: 'password', username: u.username, password })
            void muat()
          }}
        />
      )}
      {buka?.apa === 'password' && <PasswordAwal {...buka} tutup={tutup} />}
      {buka?.apa === 'reset' && (
        <Konfirmasi
          key="reset"
          judul={`Reset password ${buka.akun.username}?`}
          teks="Password lamanya langsung tidak berlaku dan semua perangkatnya keluar. Kamu akan mendapat password awal baru untuk disampaikan."
          aksi="Reset password"
          sibuk="Mereset…"
          tutup={tutup}
          jalankan={async () => {
            const r = await ubah(buka.akun, { reset_password: true })
            setBuka({ apa: 'password', username: buka.akun.username, password: r.password! })
          }}
        />
      )}
      {buka?.apa === 'hapus' && (
        <Konfirmasi
          key="hapus"
          bahaya
          judul={`Hapus akun ${buka.akun.username}?`}
          teks="Semua suara, naskah, dan audionya ikut terhapus dan tidak bisa dikembalikan."
          aksi="Hapus akun"
          sibuk="Menghapus…"
          tutup={tutup}
          jalankan={async () => {
            await api('DELETE', `/admin/users/${buka.akun.id}`)
            setDaftar((d) => d?.filter((a) => a.id !== buka.akun.id))
            tutup()
          }}
        />
      )}
    </>
  )
}

const alasanTahan = {
  '': '',
  batas_key: 'Batas belanja API key di OpenRouter terlalu rendah, jadi pekerjaan tim tertahan. Naikkan batasnya di OpenRouter, lalu minta timmu menekan Lanjutkan.',
  key_ditolak: 'OpenRouter menolak API key, jadi pekerjaan tim tertahan. Ganti API key di server, lalu minta timmu menekan Lanjutkan.',
  model_hilang: 'Model suara sedang tidak tersedia di OpenRouter, jadi pekerjaan tim tertahan. Minta timmu menekan Lanjutkan setelah modelnya kembali.',
}

/** Kuota akun OpenRouter dan peringatannya. Akun nonaktif tidak bisa memakai kuota, jadi batasnya tidak dihitung. */
function Kuota({ kuota, daftar }: { kuota?: KuotaAkun | null; daftar?: Akun[] }) {
  const akun = kuota?.account
  const total = daftar?.reduce((n, a) => n + (a.disabled ? 0 : a.daily_limit), 0) ?? 0
  const peringatan = [kuota ? alasanTahan[kuota.held] : '', akun && total > akun.limit ? `Total batas akun aktif (${total}) melebihi kuota (${akun.limit}).` : '']
  return (
    <div className="mb-8 rounded-panel bg-latar p-4">
      <p className="text-pretty tabular-nums">
        {akun ? `Akun OpenRouter: ${akun.used} dari ${akun.limit} terpakai hari ini` : kuota === undefined ? 'Memeriksa kuota akun OpenRouter…' : 'Kuota akun tidak diketahui.'}
      </p>
      {akun && (
        <div aria-hidden className="mt-3 h-1.5 overflow-hidden rounded-bulat bg-aksen-lembut">
          <div className="h-full rounded-bulat bg-aksen" style={{ width: `${Math.min(100, (100 * akun.used) / Math.max(1, akun.limit))}%` }} />
        </div>
      )}
      <div role="status">
        {peringatan.filter(Boolean).map((p) => (
          <p key={p} className="mt-3 flex gap-2 rounded-kontrol bg-tahan-latar p-3 text-tahan">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {p}
          </p>
        ))}
      </div>
    </div>
  )
}

type BarisProps = { akun: Akun; saya: boolean; ubah: (a: Akun, isi: object) => Promise<unknown>; buka: (b: Buka) => void }

function Baris({ akun, saya, ubah, buka }: BarisProps) {
  const [galat, setGalat] = useState('')
  const coba = async (isi: object) => {
    setGalat('')
    try {
      await ubah(akun, isi)
      return true
    } catch (e) {
      setGalat(pesan(e))
      return false
    }
  }
  return (
    <li className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2 lebar:min-h-14 ${kolom}`}>
      <span className="flex min-h-11 min-w-0 items-center gap-3 lebar:min-h-9">
        <Inisial nama={akun.username} className="size-9" />
        <span className="font-medium wrap-anywhere">
          {akun.username}
          {saya && <span className="font-normal text-teks-2"> (kamu)</span>}
        </span>
      </span>
      <Batas akun={akun} simpan={(n) => coba({ daily_limit: n })} />
      <span className="max-lebar:col-start-2 max-lebar:row-start-2 max-lebar:justify-self-end">
        <Status nilai={akun.disabled ? 'nonaktif' : akun.used >= akun.daily_limit ? 'habis' : 'aktif'} />
      </span>
      {!saya && (
        <div className="max-lebar:col-start-2 max-lebar:row-start-1 max-lebar:justify-self-end">
          <Menu
            label={`Tindakan untuk ${akun.username}`}
            tombol={
              <Ellipsis className="size-4" aria-hidden />
            }
          >
            <button type="button" className={kelasIsiMenu} onClick={() => buka({ apa: 'reset', akun })}>
              Reset password
            </button>
            <button type="button" className={kelasIsiMenu} onClick={() => coba({ disabled: !akun.disabled })}>
              {akun.disabled ? 'Aktifkan' : 'Nonaktifkan'}
            </button>
            <button type="button" className={`${kelasIsiMenu} text-gagal`} onClick={() => buka({ apa: 'hapus', akun })}>
              Hapus
            </button>
          </Menu>
        </div>
      )}
      {galat && (
        <p role="alert" className="col-span-full text-kecil text-gagal">
          {galat}
        </p>
      )}
    </li>
  )
}

/** Batas tersimpan saat Enter ditekan atau fokus berpindah. */
function Batas({ akun, simpan }: { akun: Akun; simpan: (n: number) => Promise<boolean> }) {
  const [nilai, setNilai] = useState(String(akun.daily_limit))
  const [tersimpan, setTersimpan] = useState(false)
  const kirim = async () => {
    const n = Number(nilai)
    if (n === akun.daily_limit && nilai !== '') return
    if (nilai === '' || !Number.isInteger(n) || !(await simpan(n))) setNilai(String(akun.daily_limit))
    else setTersimpan(true)
  }
  return (
    <form
      className="flex items-center gap-2 tabular-nums max-lebar:row-start-2 max-lebar:pl-12"
      onSubmit={(e) => {
        e.preventDefault()
        void kirim()
      }}
    >
      <span className="min-w-9 lebar:text-right">{akun.used} /</span>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={1000}
        aria-label={`Batas harian ${akun.username}`}
        value={nilai}
        onChange={(e) => {
          setNilai(e.target.value)
          setTersimpan(false)
        }}
        onBlur={kirim}
        className="min-h-11 w-20 rounded-kontrol max-lebar:w-16 border border-batas bg-panel px-2 text-naskah hover:border-teks-2 lebar:min-h-9 lebar:text-dasar"
      />
      <span className={`whitespace-nowrap text-teks-2 lebar:hidden ${tersimpan ? 'hidden' : ''}`}>hari ini</span>
      <span role="status" className="text-kecil text-teks-2">
        {tersimpan && 'Tersimpan'}
      </span>
    </form>
  )
}

function BuatAkun({ tutup, selesai }: { tutup: () => void; selesai: (u: Akun, password: string) => void }) {
  const [galat, setGalat] = useState('')
  const [sibuk, setSibuk] = useState(false)
  const kirim = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (sibuk) return
    const username = String(new FormData(e.currentTarget).get('username')).trim().toLowerCase()
    setSibuk(true)
    setGalat('')
    try {
      const r = await api<{ user: Akun; password: string }>('POST', '/admin/users', { username })
      selesai(r.user, r.password)
    } catch (e) {
      setGalat(pesan(e))
      setSibuk(false)
    }
  }
  return (
    <Dialog judul="Buat akun" tutup={tutup}>
      <form onSubmit={kirim}>
        <Isian label="Username" name="username" autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={32} required autoFocus galat={galat} bantuan="Huruf kecil, angka, titik, garis bawah, atau strip." />
        <div className="mt-5 flex justify-end gap-2">
          <Tombol onClick={tutup}>Batal</Tombol>
          <Tombol utama type="submit" sibuk={sibuk && 'Membuat…'}>
            Buat akun
          </Tombol>
        </div>
      </form>
    </Dialog>
  )
}

function PasswordAwal({ username, password, tutup }: { username: string; password: string; tutup: () => void }) {
  const [salin, setSalin] = useState('')
  return (
    <Dialog judul={`Password awal ${username}`} tutup={tutup}>
      <p className="rounded-kontrol bg-latar p-4 text-naskah font-semibold break-all select-all">{password}</p>
      <p className="mt-3">Password ini tidak bisa dilihat lagi setelah ditutup. {username} wajib menggantinya saat pertama masuk.</p>
      <div className="mt-5 flex items-center justify-end gap-2">
        <span role="status" className="mr-auto text-kecil text-teks-2">
          {salin}
        </span>
        <Tombol onClick={tutup}>Tutup</Tombol>
        <Tombol
          utama
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(password)
              setSalin('Tersalin')
            } catch {
              setSalin('Tidak bisa menyalin. Pilih teksnya, lalu salin sendiri.')
            }
          }}
        >
          Salin
        </Tombol>
      </div>
    </Dialog>
  )
}
