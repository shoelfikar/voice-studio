import { ArrowLeft, Copy, Download, FileText, Mic, Square, Upload } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, pesan } from '../api'
import { alasanRekam, kirim, kosongkanRekaman, rekam, unggah, useRekaman, type Rekaman } from '../audio/rekaman'
import { batasMenit } from '../audio/chunk'
import { TombolLaci } from '../components/Kerangka'
import { Konfirmasi } from '../components/dasar/Konfirmasi'
import { GagalMuat, Kosong, Memuat } from '../components/dasar/Keadaan'
import { Pilihan } from '../components/dasar/Pilihan'
import { Status } from '../components/dasar/Status'
import { Tombol, TombolHapus } from '../components/dasar/Tombol'
import { teksTahan } from '../naskah'
import { jam } from '../pemutar'
import { useDaftar } from '../pustaka'
import { alasanGagal, berjalan, daftarTranskrip, letak, namaBerkas, perluLanjut, ringkas, suntingan, teksHapus, teksKurang, teksUtuh, type Transkrip } from '../transkrip'
import { pergi } from '../useAlamat'
import { useGantiHari } from '../useGantiHari'

type Props = { id: string; sisa: number; berubah: () => Promise<void> }

/** Di laptop rekaman baru dan daftarnya selalu di kiri; di ponsel hasilnya menggantikan seluruh halaman. */
export function Transkripsi({ id, sisa, berubah }: Props) {
  useGantiHari(berubah)
  return (
    <div className="flex min-h-0 flex-1">
      <div className={`min-w-0 flex-1 overflow-y-auto lebar:w-80 lebar:flex-none lebar:border-r lebar:border-garis ${id ? 'max-lebar:hidden' : ''}`}>
        <div className="flex items-center pr-4 pl-1 lebar:hidden">
          <TombolLaci />
          <span className="ml-auto text-kecil text-teks-2 tabular-nums">Sisa {sisa} request</span>
        </div>
        <div className="p-4 lebar:px-5 lebar:py-6">
          <h1 className="mb-5 text-judul font-semibold tracking-nama">Transkripsi</h1>
          <RekamanBaru sisa={sisa} berubah={berubah} />
          <Daftar kini={id} />
        </div>
      </div>
      {id ? (
        <Hasil key={id} id={id} sisa={sisa} berubah={berubah} />
      ) : (
        <div className="grid min-w-0 flex-1 place-items-center p-8 max-lebar:hidden">
          <Kosong Gambar={FileText}>Pilih transkrip di kiri untuk membacanya, atau buat yang baru dari rekaman.</Kosong>
        </div>
      )}
    </div>
  )
}

function RekamanBaru({ sisa, berubah }: Omit<Props, 'id'>) {
  const r = useRekaman()
  const [bahasa, setBahasa] = useState('id')
  const berkas = useRef<HTMLInputElement>(null)
  const tanpaRekam = alasanRekam()
  const galat = 'galat' in r ? r.galat : ''

  const jalankan = async (request: number) => {
    const t = await kirim(bahasa, request)
    if (!t) return
    daftarTranskrip.taruh(ringkas(t))
    pergi(`/transkripsi/${t.id}`)
    await berubah()
  }

  return (
    <section aria-label="Rekaman baru">
      {r.jenis === 'merekam' ? (
        <SedangMerekam r={r} />
      ) : r.jenis === 'siap' || r.jenis === 'mengirim' ? (
        <Siap r={r} sisa={sisa} jalankan={jalankan} />
      ) : (
        <>
          <div className="flex gap-2">
            <Tombol utama disabled={tanpaRekam !== '' || r.jenis === 'menyiapkan'} sibuk={r.jenis === 'meminta' && 'Meminta izin…'} onClick={rekam} className="flex-1">
              <Mic className="size-4" aria-hidden />
              Rekam
            </Tombol>
            <Tombol garis disabled={r.jenis === 'meminta'} sibuk={r.jenis === 'menyiapkan' && 'Menyiapkan…'} onClick={() => berkas.current!.click()} className="flex-1">
              <Upload className="size-4" aria-hidden />
              Unggah
            </Tombol>
          </div>
          <input
            ref={berkas}
            type="file"
            aria-label="Berkas rekaman"
            accept="audio/*,video/mp4,video/webm,.m4a,.opus,.ogg"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = '' // supaya berkas yang sama bisa dipilih lagi
              if (f) unggah(f)
            }}
          />
          <p className="mt-2 text-kecil text-teks-2">{tanpaRekam || `Hingga ${batasMenit} menit.`}</p>
        </>
      )}
      {galat && (
        <p role="alert" className="mt-3 rounded-kontrol bg-gagal-latar px-3 py-2 text-kecil">
          {galat}
        </p>
      )}
      <label className="mt-3 flex items-center justify-between gap-2">
        Bahasa
        <Pilihan value={bahasa} disabled={r.jenis === 'mengirim'} onChange={(e) => setBahasa(e.target.value)}>
          <option value="id">Indonesia</option>
          <option value="en">Inggris</option>
          <option value="">Deteksi otomatis</option>
        </Pilihan>
      </label>
      <p className="mt-1 text-kecil text-teks-2">Rekaman dikirim ke OpenRouter dan Fish Audio. Salinan di server ini dihapus setelah transkripnya jadi.</p>
    </section>
  )
}

function SedangMerekam({ r }: { r: Extract<Rekaman, { jenis: 'merekam' }> }) {
  const [detik, setDetik] = useState(0)
  const [level, setLevel] = useState(0)
  useEffect(() => {
    const t = setInterval(() => {
      setDetik((performance.now() - r.sejak) / 1000)
      setLevel(r.level())
    }, 100)
    return () => clearInterval(t)
  }, [r])
  return (
    <div className="rounded-panel bg-latar p-4">
      <p className="flex items-center gap-2">
        <span className="size-2 rounded-bulat bg-gagal" />
        <span role="status">Merekam</span>
        <span role="timer" className="ml-auto text-naskah font-semibold tabular-nums">
          {jam(detik)}
        </span>
      </p>
      <div aria-hidden className="mt-3 mb-4 h-1.5 overflow-hidden rounded-bulat bg-aksen-lembut">
        <div className="h-full origin-left rounded-bulat bg-aksen" style={{ transform: `scaleX(${level})` }} />
      </div>
      <Tombol utama onClick={r.hentikan} className="w-full">
        <Square className="size-3.5 fill-current" aria-hidden />
        Selesai
      </Tombol>
    </div>
  )
}

function Siap({ r, sisa, jalankan }: { r: Extract<Rekaman, { potongan: Blob[] }>; sisa: number; jalankan: (request: number) => void }) {
  const butuh = r.potongan.length
  const kini = Math.min(butuh, sisa)
  return (
    <div className="rounded-panel bg-latar p-4">
      <p className="truncate font-medium">{r.judul}</p>
      <p className="mb-4 text-kecil text-teks-2 tabular-nums">{jam(r.detik)}</p>
      {kini < butuh && <p className="mb-3 rounded-kontrol bg-tahan-latar px-3 py-2 text-kecil">{teksKurang(butuh, sisa)}</p>}
      <Tombol utama sibuk={r.jenis === 'mengirim' && 'Mengirim…'} onClick={() => jalankan(kini)} className="w-full">
        {kini ? `Transkripsikan (${kini} request)` : 'Simpan dulu'}
      </Tombol>
      {r.jenis === 'siap' && (
        <Tombol onClick={kosongkanRekaman} className="mt-1 w-full">
          Batal
        </Tombol>
      )}
    </div>
  )
}

function Daftar({ kini }: { kini: string }) {
  const daftar = useDaftar(daftarTranskrip)
  const [galat, setGalat] = useState('')
  const muat = useCallback(async () => {
    setGalat('')
    await daftarTranskrip.muat().catch((e) => setGalat(pesan(e)))
  }, [])
  useEffect(() => void muat(), [muat])

  // Transkrip yang terbuka memperbarui barisnya sendiri.
  const menunggu = daftar?.some((t) => t.active > 0 && t.id !== kini)
  useEffect(() => {
    if (!menunggu) return
    const t = setInterval(() => daftarTranskrip.muat().catch(() => {}), 1500)
    return () => clearInterval(t)
  }, [menunggu])

  if (daftar?.length === 0) return null
  return (
    <section className="mt-6 border-t border-garis pt-4">
      <h2 className="mb-1 text-kecil text-teks-2">Transkrip</h2>
      {galat ? (
        <GagalMuat pesan={galat} ulang={muat} />
      ) : !daftar ? (
        <Memuat label="Memuat transkrip" />
      ) : (
        <ul className="-mx-2.5">
          {daftar.map((t) => (
            <li key={t.id}>
              <a
                href={`/transkripsi/${t.id}`}
                aria-current={t.id === kini || undefined}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) return
                  e.preventDefault()
                  if (t.id !== kini) pergi(`/transkripsi/${t.id}`)
                }}
                className="flex min-h-14 flex-col justify-center rounded-kontrol px-2.5 py-1.5 hover:bg-angkat aria-[current]:bg-angkat"
              >
                <span className="truncate font-medium">{t.title}</span>
                <span className="text-kecil text-teks-2 tabular-nums">
                  {t.done_count < t.part_count ? `${t.done_count} dari ${t.part_count} potongan` : new Date(t.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Hasil({ id, sisa, berubah }: Props) {
  const [t, setT] = useState<Transkrip>()
  const [galat, setGalat] = useState('')
  const [salin, setSalin] = useState('')
  const [hapus, setHapus] = useState(false)
  const [mengirim, setMengirim] = useState(false)
  const nomor = useRef(0) // jawaban yang lebih tua dari permintaan terakhir diabaikan

  const pasang = useCallback((x: Transkrip) => {
    nomor.current++
    setT(x)
    daftarTranskrip.ganti(ringkas(x))
  }, [])
  const segarkan = useCallback(async () => {
    const milikku = ++nomor.current
    const x = await api<Transkrip>('GET', `/transcripts/${id}`)
    if (milikku === nomor.current) pasang(x)
  }, [id, pasang])
  const muat = useCallback(async () => {
    setGalat('')
    try {
      await suntingan.tenang()
      await segarkan()
    } catch (e) {
      setGalat(pesan(e))
    }
  }, [segarkan])
  useEffect(() => void muat(), [muat])
  useGantiHari(() => void segarkan().catch(() => {}))

  const aktif = t?.parts.some(berjalan)
  useEffect(() => {
    if (!aktif) return
    const i = setInterval(() => segarkan().catch(() => {}), 1500) // gangguan sesaat dicoba lagi di putaran berikutnya
    return () => {
      clearInterval(i)
      berubah() // potongan yang gagal bisa mengembalikan jatah
    }
  }, [aktif, segarkan, berubah])

  const kembali = (
    <Tombol onClick={() => pergi('/transkripsi')} aria-label="Kembali ke daftar" className="w-11 shrink-0 px-0! lebar:hidden">
      <ArrowLeft className="size-5" aria-hidden />
    </Tombol>
  )
  if (!t)
    return (
      <div className="min-w-0 flex-1 p-1 lebar:p-8">
        <h1 className="sr-only lebar:hidden">Transkrip</h1>
        {kembali}
        <div className="max-lebar:p-3">{galat ? <GagalMuat pesan={galat} ulang={muat} /> : <Memuat label="Memuat transkrip" />}</div>
      </div>
    )

  const sisanya = perluLanjut(t)
  const tertahan = t.parts.filter((p) => p.status === 'tertahan')
  const kode = tertahan.find((p) => p.error)?.error ?? ''
  const terhalang = sisa === 0 || kode === 'kuota_akun'
  const selesai = t.parts.filter((p) => p.status === 'selesai').length
  const utuh = selesai === t.parts.length

  const ulangi = async (ids: string[]) => {
    setMengirim(true)
    setGalat('')
    try {
      pasang(await api<Transkrip>('POST', `/transcripts/${id}/retry`, { part_ids: ids }))
      await berubah()
    } catch (e) {
      await segarkan().catch(() => {})
      setGalat(pesan(e))
    } finally {
      setMengirim(false)
    }
  }
  const lanjut = sisanya.slice(0, sisa || undefined).map((p) => p.id)
  const teks = () => suntingan.ambil(id) ?? teksUtuh(t)

  return (
    <article aria-labelledby="judul-transkrip" className="flex min-w-0 flex-1 flex-col">
      <h1 className="sr-only lebar:hidden">Transkrip</h1>
      <header className="flex items-center gap-1 py-1 pr-2 pl-1 lebar:mx-auto lebar:w-full lebar:max-w-naskah lebar:px-4 lebar:pt-6">
        {kembali}
        <div className="min-w-0 flex-1">
          <h2 id="judul-transkrip" className="truncate font-semibold tracking-nama lebar:text-naskah">
            {t.title}
          </h2>
          <p role="status" className="text-kecil text-teks-2 tabular-nums">
            {utuh ? `${t.parts.length} potongan selesai` : `${selesai} dari ${t.parts.length} potongan`}
          </p>
        </div>
        <TombolHapus label="Hapus transkrip ini" onClick={() => setHapus(true)} />
      </header>

      {utuh ? (
        <Penyunting t={t} pasang={pasang} />
      ) : (
        <ol className="min-h-0 flex-1 overflow-y-auto px-4 py-3 lebar:mx-auto lebar:w-full lebar:max-w-naskah">
          {t.parts.map((p) => (
            <li key={p.id} className="mb-4">
              {p.status === 'selesai' ? (
                <p className="text-naskah wrap-break-word whitespace-pre-wrap">{p.text}</p>
              ) : p.status === 'gagal' ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-kontrol bg-gagal-latar px-3 py-2">
                  <p className="min-w-0 flex-1 basis-60">
                    {letak(t, p)} gagal ditranskripsi. {alasanGagal[p.error] ?? alasanGagal.layanan}
                  </p>
                  <Tombol garis disabled={terhalang || mengirim} onClick={() => ulangi([p.id])}>
                    Coba lagi (1 request)
                  </Tombol>
                </div>
              ) : (
                <p className={`flex min-h-11 items-center justify-between gap-3 rounded-kontrol px-3 py-2 ${p.status === 'tertahan' ? 'bg-tahan-latar' : 'bg-latar text-teks-2'}`}>
                  {letak(t, p)}
                  <Status nilai={p.status === 'dibuat' ? 'ditranskripsi' : p.status} />
                </p>
              )}
            </li>
          ))}
        </ol>
      )}

      <footer className="p-3 lebar:mx-auto lebar:w-full lebar:max-w-naskah lebar:px-4 lebar:pb-6">
        {galat && (
          <p role="alert" className="mb-2 rounded-kontrol bg-gagal-latar px-3 py-2 text-kecil">
            {galat}
          </p>
        )}
        {(tertahan.length > 0 || (sisa === 0 && !utuh)) && !aktif && <p className="mb-2 rounded-kontrol bg-tahan-latar px-3 py-2 text-kecil">{teksTahan(kode, sisa, 'Potongan', 'transkripsi')}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span role="status" className="mr-auto text-kecil text-teks-2">
            {salin}
          </span>
          {!aktif && teks() && selesai > 0 && (
            <>
              <Tombol
                garis
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(teks())
                    setSalin('Tersalin')
                  } catch {
                    setSalin('Tidak bisa menyalin. Pilih teksnya, lalu salin sendiri.')
                  }
                }}
              >
                <Copy className="size-4" aria-hidden />
                Salin
              </Tombol>
              <Tombol
                garis
                onClick={() => {
                  const a = document.createElement('a')
                  a.href = URL.createObjectURL(new Blob([teks()], { type: 'text/plain;charset=utf-8' }))
                  a.download = namaBerkas(t.title)
                  a.click()
                  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
                }}
              >
                <Download className="size-4" aria-hidden />
                Unduh
              </Tombol>
            </>
          )}
          {tertahan.length > 0 && !aktif && (
            <Tombol utama disabled={terhalang} sibuk={mengirim && 'Mengirim…'} onClick={() => ulangi(lanjut)} className="max-lebar:w-full">
              Lanjutkan ({lanjut.length} request)
            </Tombol>
          )}
        </div>
      </footer>

      {hapus && (
        <Konfirmasi
          bahaya
          judul="Hapus transkrip"
          teks={teksHapus(t.title)}
          aksi="Hapus"
          sibuk="Menghapus…"
          tutup={() => setHapus(false)}
          jalankan={async () => {
            await api('DELETE', `/transcripts/${id}`)
            nomor.current++
            suntingan.buang(id)
            daftarTranskrip.buang(id)
            pergi('/transkripsi')
            await berubah()
          }}
        />
      )}
    </article>
  )
}

/** Suntingan disimpan sendiri, dan tetap ada bila halamannya ditinggalkan sebelum tersimpan. */
function Penyunting({ t, pasang }: { t: Transkrip; pasang: (t: Transkrip) => void }) {
  const [teks, setTeks] = useState(() => suntingan.ambil(t.id) ?? t.text)
  const [keadaan, setKeadaan] = useState<'' | 'Menyimpan…' | 'Tersimpan' | { galat: string }>('')
  const gagal = typeof keadaan === 'object'

  useEffect(() => {
    if (suntingan.ambil(t.id) === undefined) return
    const kirim = async () => {
      setKeadaan('Menyimpan…')
      try {
        await suntingan.simpan(t.id)
        if (suntingan.ambil(t.id) !== undefined) return // sudah disunting lagi
        setKeadaan('Tersimpan')
        pasang({ ...t, text: teks })
      } catch (e) {
        setKeadaan({ galat: pesan(e) })
      }
    }
    const jeda = setTimeout(kirim, gagal ? 5000 : 600)
    return () => clearTimeout(jeda)
  }, [t, teks, gagal, pasang])

  useEffect(() => {
    const tahan = (e: BeforeUnloadEvent) => suntingan.ambil(t.id) !== undefined && e.preventDefault()
    addEventListener('beforeunload', tahan)
    return () => {
      removeEventListener('beforeunload', tahan)
      suntingan.simpan(t.id).catch(() => {}) // drafnya masih ada
    }
  }, [t.id])

  return (
    <>
      <textarea
        aria-label="Teks transkrip"
        value={teks}
        placeholder="Tidak ada ucapan yang terdengar di rekaman ini."
        onChange={(e) => {
          suntingan.taruh(t.id, e.target.value)
          setTeks(e.target.value)
        }}
        className="min-h-0 w-full flex-1 resize-none bg-transparent px-4 py-3 text-naskah outline-none placeholder:text-teks-2 lebar:mx-auto lebar:max-w-naskah"
      />
      <p role={gagal ? 'alert' : 'status'} className={`min-h-5 px-4 text-kecil lebar:mx-auto lebar:w-full lebar:max-w-naskah ${gagal ? 'text-gagal' : 'text-teks-2'}`}>
        {gagal ? `Suntinganmu belum tersimpan. ${keadaan.galat}` : keadaan}
      </p>
    </>
  )
}
