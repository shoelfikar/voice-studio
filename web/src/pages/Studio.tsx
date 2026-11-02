import { ChevronDown, Download, PanelRight, Pencil, Users } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, Galat, pesan, unduh } from '../api'
import { BandingVersi } from '../components/BandingVersi'
import { DaftarBagian } from '../components/DaftarBagian'
import { Konfirmasi } from '../components/dasar/Konfirmasi'
import { Pilihan } from '../components/dasar/Pilihan'
import { Tombol, TombolHapus } from '../components/dasar/Tombol'
import { AturPembicara, EditorDialog } from '../components/EditorDialog'
import { EditorNaskah } from '../components/EditorNaskah'
import { TombolLaci } from '../components/Kerangka'
import { PaletTag } from '../components/PaletTag'
import { Pemutar } from '../components/Pemutar'
import { PilihSuara } from '../components/PilihSuara'
import { TampilanBaca } from '../components/TampilanBaca'
import { aktif, alasanUnduh, contoh, contohDialog, jumlahKarakter, perluDibuat, teksTahan, terapkan, type Bagian, type Isi, type Naskah } from '../naskah'
import { pustaka } from '../pustaka'
import { useDaftarSuara } from '../suara'
import { gantiAlamat, useAlamat } from '../useAlamat'
import { usePemutar, useRincian } from '../usePemutar'

type Tanya = { judul: string; teks: string; aksi: string; sibuk?: string; bahaya?: boolean; jalankan: () => Promise<void> }

const kosong: Naskah = { id: '', title: '', updated_at: '', mode: 'narasi', body: '', speed: 1, segments: [], problems: [] }
const batas = 20_000
const beda = (a: Isi, b: Isi) => a.body !== b.body || a.dialog !== b.dialog || a.speed !== b.speed || (a.voice ?? '') !== (b.voice ?? '')
const kecepatan = Array.from({ length: 16 }, (_, i) => (i + 5) / 10)
const angka = (n: number) => n.toLocaleString('id-ID', { minimumFractionDigits: 1 })
const ambilIsi = ({ body, voice, dialog, speed }: Isi): Isi => ({ body, voice, dialog, speed })
const hariIni = () => new Date().toISOString().slice(0, 10)

/** Suntingan yang belum sempat tersimpan saat halaman ditutup, misalnya karena sesinya berakhir. */
let draf: { akun: number; id: string; isi: Isi } | undefined
/** Penyimpanan draf terakhir yang masih berjalan. */
let menyimpanDraf: Promise<void> | undefined
/** Naskah yang diminta lewat alamat: ID naskah lama, atau isi awal naskah baru. */
const diminta = (alamat: string): { id?: string; awal?: Isi } => ({
  id: /^\/naskah\/(\w+)$/.exec(alamat)?.[1],
  awal: alamat === '/baru' ? kosong : alamat === '/baru-dialog' ? { body: '', dialog: contohDialog, speed: 1 } : undefined,
})
const alamatNaskah = (id: string) => (id ? `/naskah/${id}` : '/')

export function Studio({ akun, admin, sisa, berubah }: { akun: number; admin: boolean; sisa: number; berubah: () => Promise<void> }) {
  const [alamat] = useAlamat()
  const [siap, setSiap] = useState(false)
  const [naskah, setNaskah] = useState(kosong)
  const [isi, setIsi] = useState<Isi>(kosong)
  const [dasar, setDasar] = useState<Isi>(kosong) // isi yang terakhir sama dengan server
  const [menyimpan, setMenyimpan] = useState(false)
  const [galat, setGalat] = useState<{ pesan: string; simpan?: boolean }>()
  const [tanya, setTanya] = useState<Tanya>()
  const [mengirim, setMengirim] = useState(false)
  const [mengetik, setMengetik] = useState(false)
  const [panel, setPanel] = useState(false) // daftar bagian di ponsel
  const [daftarTutup, setDaftarTutup] = useState(() => localStorage.getItem('daftar') === 'tutup') // di laptop
  const [baca, setBaca] = useState(false)
  const [banding, setBanding] = useState('')
  const [aturPembicara, setAturPembicara] = useState(false)
  const [mintaUnduh, setMintaUnduh] = useState(false)
  const [diam, setDiam] = useState(0) // berapa kali berturut-turut semua pekerjaan masih antre
  const area = useRef<HTMLTextAreaElement>(null)
  const pemutar = usePemutar(naskah.segments, () => setGalat({ pesan: 'Audio bagian ini tidak bisa diputar. Coba lagi.' }))
  const rincian = useRincian(naskah.segments.filter((b) => b.ready).map((b) => b.audio))

  const suaraTim = useDaftarSuara()
  const pembicara = naskah.dialog?.speakers
  const urutanSuara = useCallback((b: Bagian) => pembicara?.findIndex((s) => s.name === b.speaker) ?? 0, [pembicara])

  const kotor = beda(isi, dasar)
  const terlaluPanjang = jumlahKarakter(isi) > batas
  const kini = useRef({ naskah, isi, kotor, terlaluPanjang })
  kini.current = { naskah, isi, kotor, terlaluPanjang }
  const urutan = useRef(0) // naik tiap kali isi dikirim atau naskah diganti, supaya jawaban yang lebih tua diabaikan
  const penyimpanan = useRef<Promise<Naskah> | undefined>(undefined)

  const { lepas } = pemutar.suara
  const pasang = useCallback((n: Naskah, i: Isi = n) => {
    urutan.current++
    lepas()
    setNaskah(n)
    setIsi(ambilIsi(i))
    setDasar(ambilIsi(n))
    setDiam(0)
    setBaca(false)
    setMintaUnduh(false)
    setGalat(undefined)
  }, [lepas])

  const muat = useCallback(async () => {
    setGalat(undefined)
    try {
      await menyimpanDraf
      const ke = location.pathname
      const { id, awal } = diminta(ke)
      const d = await pustaka.muat()
      const tujuan = d.find((x) => x.id === id)
      const n = d[0] && !awal ? await api<Naskah>('GET', `/scripts/${(tujuan ?? d[0]).id}`) : kosong
      const sisaDraf = draf?.akun === akun && (draf.id === n.id || (draf.id === '' && !tujuan)) ? draf : undefined
      if (sisaDraf || draf?.akun !== akun) draf = undefined
      const dibuka = sisaDraf?.id === '' ? kosong : n
      // Bila sudah meminta naskah lain selagi memuat, alamatnya dibiarkan dan naskah itu dibuka setelah ini.
      gantiAlamat(location.pathname === ke ? alamatNaskah(dibuka.id) : location.pathname, () => {
        pasang(dibuka, sisaDraf?.isi ?? awal ?? (d[0] ? n : { body: contoh, speed: 1 }))
        setSiap(true)
      })
    } catch (e) {
      setGalat({ pesan: pesan(e) })
    }
  }, [akun, pasang])
  useEffect(() => void muat(), [muat])

  /** Menyimpan sampai server memegang teks di layar, lalu mengembalikan naskah terbarunya. */
  const simpan = useCallback(async (): Promise<Naskah> => {
    while (penyimpanan.current) await penyimpanan.current
    const { naskah, isi, kotor } = kini.current
    if (!kotor) return naskah
    const kirim = async () => {
      setMenyimpan(true)
      const milikku = ++urutan.current
      try {
        const n = await api<Naskah>(naskah.id ? 'PUT' : 'POST', naskah.id ? `/scripts/${naskah.id}` : '/scripts', isi)
        if (milikku !== urutan.current) return n // naskahnya sudah diganti atau dihapus
        kini.current.naskah = n
        kini.current.kotor = beda(kini.current.isi, isi)
        setNaskah(n)
        setDasar(isi)
        pustaka.taruh(n)
        setGalat((g) => (g?.simpan ? undefined : g))
        return n
      } finally {
        penyimpanan.current = undefined
        setMenyimpan(false)
      }
    }
    penyimpanan.current = kirim()
    return penyimpanan.current
  }, [])

  const gagalSimpan = (e: unknown) =>
    setGalat({ simpan: true, pesan: e instanceof Galat && e.kode === 'jaringan' ? 'Tidak bisa terhubung ke server. Naskahmu masih ada di layar ini.' : pesan(e) })

  useEffect(() => {
    if (!siap || !kotor || menyimpan || terlaluPanjang) return
    const t = setTimeout(() => simpan().catch(gagalSimpan), galat?.simpan ? 5000 : 600)
    return () => clearTimeout(t)
  }, [siap, kotor, menyimpan, terlaluPanjang, isi, galat, simpan])

  useEffect(() => {
    if (!kotor) return
    const tahan = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', tahan)
    return () => removeEventListener('beforeunload', tahan)
  }, [kotor])
  useEffect(
    () => () => {
      const { naskah, isi, kotor, terlaluPanjang } = kini.current
      if (!kotor) return
      const milikku = (draf = { isi, akun, id: naskah.id })
      if (terlaluPanjang) return
      const kirim = async () => {
        await penyimpanan.current?.catch(() => {}) // naskah baru bisa saja sedang mendapat ID
        const { id } = kini.current.naskah
        milikku.id = id
        await api(id ? 'PUT' : 'POST', id ? `/scripts/${id}` : '/scripts', isi)
        if (draf === milikku) draf = undefined
      }
      menyimpanDraf = kirim().catch(() => {}) // drafnya masih ada
    },
    [akun],
  )

  /** Mengambil status terbaru. Teks dari tab lain dipakai bila di sini tidak ada suntingan. */
  const gabung = (n: Naskah) => {
    const { body, voice, dialog, problems } = kini.current.naskah
    return { ...n, body, voice, dialog, problems }
  }
  const segarkan = useCallback(async () => {
    const mulai = urutan.current
    const { id } = kini.current.naskah
    if (!id || penyimpanan.current) return
    const n = await api<Naskah>('GET', `/scripts/${id}`)
    if (mulai !== urutan.current) return
    if (kini.current.kotor) {
      setNaskah(gabung(n))
      return
    }
    setNaskah(n)
    setIsi(ambilIsi(n))
    setDasar(ambilIsi(n))
    setDiam((d) => (n.segments.some((b) => b.status === 'antre') && !n.segments.some((b) => b.status === 'dibuat') ? d + 1 : 0))
  }, [])

  const berjalan = naskah.segments.some(aktif)
  useEffect(() => {
    if (!berjalan) return
    const t = setInterval(() => segarkan().catch(() => {}), 1500) // gangguan sesaat dicoba lagi di putaran berikutnya
    return () => {
      clearInterval(t)
      berubah() // pekerjaan yang gagal bisa mengembalikan jatah
    }
  }, [berjalan, segarkan, berubah])

  useEffect(() => {
    // Kuota direset pukul 00.00 UTC, juga saat halaman ini dibiarkan terbuka.
    let hari = hariIni()
    const t = setInterval(() => {
      if (hari === hariIni()) return
      hari = hariIni()
      berubah()
      segarkan().catch(() => {})
    }, 30_000)
    return () => clearInterval(t)
  }, [berubah, segarkan])

  useEffect(() => {
    // Safari iOS menaruh keyboard di atas halaman, jadi tingginya diikuti sendiri.
    const v = visualViewport
    if (!v) return
    const akar = document.documentElement.style
    const ikuti = () => {
      if (v.scale !== 1) return
      akar.setProperty('--tinggi', `${v.height}px`)
      akar.setProperty('--atas', `${v.offsetTop}px`)
    }
    v.addEventListener('resize', ikuti)
    v.addEventListener('scroll', ikuti)
    return () => {
      v.removeEventListener('resize', ikuti)
      v.removeEventListener('scroll', ikuti)
      akar.removeProperty('--tinggi')
      akar.removeProperty('--atas')
    }
  }, [])

  /** Membuka naskah yang diminta alamat, setelah suntingan di naskah sekarang tersimpan. */
  const ganti = async (ke: string) => {
    const { id, awal } = diminta(ke)
    const milik = naskah.id
    if (!awal && (!id || id === milik)) return gantiAlamat(alamatNaskah(milik))
    setGalat(undefined)
    try {
      await simpan()
      const n = id && (await api<Naskah>('GET', `/scripts/${id}`))
      if (location.pathname !== ke) return // sudah meminta naskah atau halaman lain
      if (n) return pasang(n)
      gantiAlamat('/', () => pasang(kosong, awal))
      if (!awal?.dialog) area.current!.focus()
    } catch (e) {
      if (location.pathname !== ke) return
      gantiAlamat(alamatNaskah(kini.current.naskah.id))
      setGalat({ pesan: pesan(e) })
    }
  }

  // Naskah dibuka lewat alamat, jadi sidebar, Riwayat, dan tombol kembali memakai jalan yang sama.
  const bukaAlamat = useRef(ganti)
  bukaAlamat.current = ganti
  useEffect(() => {
    if (siap) bukaAlamat.current(alamat)
  }, [siap, alamat, naskah.id])

  if (!siap)
    return galat ? (
      <div className="p-4">
        <TombolLaci />
        <p role="alert" className="mb-4">
          {galat.pesan}
        </p>
        <Tombol onClick={muat}>Coba lagi</Tombol>
      </div>
    ) : (
      <div className="p-1">
        <TombolLaci />
        <p role="status" className="p-3 text-teks-2">
          Memuat naskah…
        </p>
      </div>
    )

  const sisanya = perluDibuat(naskah)
  const selesai = naskah.segments.filter((b) => b.status === 'selesai').length
  const gagal = naskah.segments.filter((b) => b.status === 'gagal')
  const tertahan = naskah.segments.filter((b) => b.status === 'tertahan')
  const kodeTahan = tertahan.find((b) => b.error)?.error ?? ''
  const terhalang = sisa === 0 || kodeTahan === 'kuota_akun'
  const aksi = tertahan.length > 0 ? 'Lanjutkan' : 'Buat audio'
  const label = (n: number) => `${aksi} (${n} request)`

  const kirim = async (id: string, ids: string[]) => {
    const n = await api<Naskah>('POST', `/scripts/${id}/generate`, { segment_ids: ids })
    urutan.current++
    setNaskah(kini.current.kotor ? gabung(n) : n)
    setDiam(0)
    setMintaUnduh(false)
    await berubah()
  }

  /** Mengirim bagian yang dilihat pengguna. Bila jumlahnya berubah atau jatahnya kurang, bertanya dulu. */
  const mulai = async (satu?: string) => {
    setMengirim(true)
    setGalat(undefined)
    try {
      const terlihat = satu ? 1 : sisanya.length
      const n = await simpan()
      const ids = satu ? [satu] : perluDibuat(n).map((b) => b.id)
      if (n.problems.length > 0 || ids.length === 0) return
      const jalan = (pilih: string[]) => async () => {
        await kirim(n.id, pilih)
        setTanya(undefined)
      }
      if (ids.length > sisa)
        setTanya({ judul: 'Jatahmu kurang', teks: `Butuh ${ids.length} request, sisa jatahmu ${sisa}. Buat ${sisa} bagian pertama dulu?`, aksi: label(sisa), jalankan: jalan(ids.slice(0, sisa)) })
      else if (ids.length !== terlihat)
        setTanya({ judul: 'Jumlah request berubah', teks: `Naskahnya berubah, jadi sekarang butuh ${ids.length} request. Buat audio?`, aksi: label(ids.length), jalankan: jalan(ids) })
      else await kirim(n.id, ids)
    } catch (e) {
      if (e instanceof Galat && e.kode === 'naskah_berubah') await segarkan().catch(() => {})
      setGalat({ pesan: pesan(e) })
    } finally {
      setMengirim(false)
    }
  }

  const hapus = () =>
    setTanya({
      judul: 'Hapus naskah',
      teks: `Hapus naskah "${naskah.title}"? Audionya ikut terhapus dan tidak bisa dikembalikan.`,
      aksi: 'Hapus',
      sibuk: 'Menghapus…',
      bahaya: true,
      jalankan: async () => {
        while (penyimpanan.current) await penyimpanan.current.catch(() => {})
        await api('DELETE', `/scripts/${naskah.id}`)
        pustaka.buang(naskah.id)
        gantiAlamat(alamatNaskah(pustaka.isi()?.[0]?.id ?? ''), () => {
          pasang(kosong)
          setTanya(undefined)
        })
        await berubah()
      },
    })

  const putar = (id?: string) => {
    setGalat(undefined)
    setBaca(true)
    pemutar.putar(id)
  }
  const sunting = () => {
    pemutar.suara.jeda()
    setBaca(false)
    requestAnimationFrame(() => area.current?.focus())
  }

  const unduhGabungan = async () => {
    setGalat(undefined)
    try {
      const n = await simpan()
      if (alasanUnduh(n)) setMintaUnduh(true)
      else await unduh(`/scripts/${n.id}/audio`)
    } catch (e) {
      setGalat({ pesan: pesan(e) })
    }
  }

  const lihat = (id: string) => {
    setPanel(true)
    setDaftarTutup(false)
    requestAnimationFrame(() => document.getElementById(`bagian-${id}`)?.focus())
  }

  const alasan = alasanUnduh(naskah)
  const tombolUnduh = (kelas: string) => (
    <Tombol onClick={unduhGabungan} aria-disabled={alasan !== '' || undefined} garis className={`shrink-0 px-3.5! ${alasan ? 'text-teks-2' : ''} ${kelas}`}>
      <Download className="size-4" aria-hidden />
      Unduh
    </Tombol>
  )
  const { suara } = pemutar
  const adaAudio = naskah.segments.some((b) => b.status !== 'belum')
  const tanpaSorotan = baca && pemutar.kini && rincian(pemutar.kini.audio)?.words === null
  const contohTampil = isi.dialog ? JSON.stringify(isi.dialog) === JSON.stringify(contohDialog) : isi.body === contoh

  const info =
    terlaluPanjang ? 'Naskahmu lebih dari 20.000 karakter. Pecah menjadi dua naskah.'
    : (sisa === 0 && sisanya.length > 0) || (tertahan.length > 0 && !berjalan) ? teksTahan(kodeTahan, sisa)
    : mintaUnduh && alasan ? alasan
    : diam >= 5 ? 'Menunggu giliran, sekitar 1 menit.'
    : ''
  const total = naskah.segments.length
  const dibanding = naskah.segments.find((b) => b.id === banding)
  const tombolSunting = (className: string) => (
    <Tombol garis onClick={sunting} className={`shrink-0 px-3.5! ${className}`}>
      <Pencil className="size-4" aria-hidden />
      Sunting
    </Tombol>
  )

  return (
    <div className="kisi-studio" data-dok={(adaAudio && !mengetik) || undefined}>
      <div className="flex min-w-0 items-center gap-1 py-1 pl-1 [grid-area:kontrol] lebar:sr-only">
        <TombolLaci />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-semibold tracking-nama">{naskah.title || 'Naskah baru'}</h1>
          <p className="truncate text-kecil text-teks-2 tabular-nums lebar:hidden">Sisa {sisa} request</p>
        </div>
      </div>

      {/* Di laptop tinggi naskah mengikuti isinya, supaya tombol Buat audio tetap dekat dengan teks yang pendek. */}
      <div className="contents lebar:flex lebar:min-h-0 lebar:flex-col lebar:[grid-area:kolom]">
        <div
          className="contents"
          onFocus={(e) => {
            if (!e.target.matches('textarea, input')) return
            setMengetik(true)
            setPanel(false)
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setMengetik(false)
          }}
        >
          <PaletTag area={area} className={baca ? 'hidden' : mengetik ? '' : 'max-lebar:hidden'} />
          {baca && (
            <div className={`flex min-h-11 items-center gap-3 px-4 py-1 text-kecil text-teks-2 [grid-area:palet] lebar:mx-auto lebar:w-full lebar:max-w-naskah ${tanpaSorotan ? '' : 'max-lebar:hidden'}`}>
              {tombolSunting('text-dasar text-teks max-lebar:hidden')}
              {tanpaSorotan && <span role="status">Sorot kata tidak tersedia untuk bagian ini.</span>}
            </div>
          )}
          {/* Editor tetap terpasang selama diputar, supaya riwayat undo bawaannya tidak hilang. */}
          {isi.dialog ? (
            <EditorDialog
              area={area}
              dialog={isi.dialog}
              ubah={(dialog) => setIsi((i) => ({ ...i, dialog }))}
              masalah={naskah.problems}
              diperiksa={naskah.dialog?.turns}
              tanyaHapus={(nomor, jalankan) =>
                setTanya({
                  judul: 'Hapus giliran',
                  teks: `Hapus giliran ${nomor} beserta teksnya?`,
                  aksi: 'Hapus',
                  sibuk: 'Menghapus…',
                  bahaya: true,
                  jalankan: async () => {
                    jalankan()
                    setTanya(undefined)
                  },
                })
              }
              className={baca ? 'hidden' : ''}
            />
          ) : (
            <EditorNaskah area={area} teks={isi.body} ubah={(body) => setIsi((i) => ({ ...i, body }))} masalah={naskah.problems} selaras={isi.body === naskah.body} className={baca ? 'hidden' : ''} />
          )}
          {baca && <TampilanBaca bagian={naskah.segments} urutan={urutanSuara} kendali={pemutar} rincian={rincian} ke={(t) => pemutar.ke(t, true)} className="" />}
        </div>

        <div className="[grid-area:pesan]">
          {galat && (
            <p role="alert" className="mx-2 mb-2 rounded-kontrol bg-gagal-latar px-3 py-2 text-kecil">
              {galat.pesan}
            </p>
          )}
          {info && (
            <p role="status" className="mx-2 mb-2 rounded-kontrol bg-tahan-latar px-3 py-2 text-kecil">
              {info}
            </p>
          )}
          {contohTampil && !baca && (
            <div className="mx-auto flex max-w-naskah flex-wrap items-center gap-x-2 px-4 text-kecil text-teks-2">
              Ini naskah contoh. Ubah sesukamu, atau
              <Tombol
                onClick={() => {
                  const { dialog } = isi
                  if (dialog) setIsi({ ...isi, dialog: { ...dialog, turns: dialog.turns.map((g) => ({ ...g, text: '' })) } })
                  else terapkan(area.current!, { dari: 0, sampai: contoh.length, ganti: '', pilih: [0, 0] })
                }}
                className="-ml-2 px-2! font-medium text-teks underline underline-offset-4"
              >
                Mulai dari kosong
              </Tombol>
            </div>
          )}
        </div>

        {/* Satu bilah selebar naskahnya; di ponsel setelannya ada di baris judul, dan digantikan tombol Sunting selama diputar. */}
        <div className={`contents lebar:mx-auto lebar:flex lebar:w-full lebar:max-w-naskah lebar:items-center lebar:justify-between lebar:px-4 lebar:gap-2 lebar:pt-1 ${adaAudio ? '' : 'lebar:pb-3'}`}>
          <div className="flex min-w-0 items-center justify-end gap-1 pr-1 [grid-area:setelan] lebar:-ml-2.5">
            {baca && tombolSunting('mr-1 lebar:hidden')}
            <div className={`flex min-w-0 items-center gap-1 ${baca ? 'max-lebar:hidden' : ''}`}>
              {isi.dialog && (
                <Tombol onClick={() => setAturPembicara(true)} aria-label={`Pembicara: ${isi.dialog.speakers.length}`} className="shrink-0 gap-1.5! px-2.5!">
                  <Users className="size-4 text-teks-2" aria-hidden />
                  <span className="max-lebar:hidden">Pembicara:</span> {isi.dialog.speakers.length}
                </Tombol>
              )}
              {!isi.dialog && (
                <PilihSuara label="Suara" nilai={isi.voice ?? ''} ubah={(voice) => setIsi({ ...isi, voice })} daftar={suaraTim} admin={admin} className="max-lebar:shrink-0 lebar:max-w-48" kelasNama="max-lebar:hidden" />
              )}
              <Pilihan aria-label="Kecepatan" value={isi.speed} onChange={(e) => setIsi({ ...isi, speed: Number(e.target.value) })} className="tabular-nums max-lebar:text-naskah">
                {kecepatan.map((k) => (
                  <option key={k} value={k}>
                    {angka(k)}×
                  </option>
                ))}
              </Pilihan>
            </div>
            {naskah.id && (
              <span className="max-lebar:hidden">
                <TombolHapus label="Hapus naskah ini" onClick={hapus} />
              </span>
            )}
          </div>
          <div className={`flex shrink-0 items-center justify-end p-2 [grid-area:aksi] lebar:p-0 ${mengetik ? 'max-lebar:hidden' : ''}`}>
            <Tombol
              utama
              disabled={(sisanya.length === 0 && !berjalan) || (sisanya.length > 0 && terhalang) || naskah.problems.length > 0 || terlaluPanjang}
              sibuk={(mengirim && 'Mengirim…') || (sisanya.length === 0 && berjalan && 'Membuat audio…')}
              onClick={() => mulai()}
            >
              {sisanya.length > 0 ? label(sisanya.length) : aksi}
            </Tombol>
          </div>
        </div>
      </div>

      <section aria-label="Daftar bagian" className={`overflow-y-auto [grid-area:daftar] lebar:w-80 ${daftarTutup ? 'lebar:hidden' : ''} ${panel ? 'panel-bagian' : 'max-lebar:hidden'}`}>
        {adaAudio && <div className="flex items-center justify-between p-3 pl-4 lebar:hidden">
            <h2 className="font-medium">Bagian naskah</h2>
            {tombolUnduh('')}</div>}
        <DaftarBagian
          bagian={naskah.segments}
          urutan={urutanSuara}
          terhalang={terhalang || mengirim}
          dibuka={baca ? (pemutar.kini?.id ?? '') : ''}
          main={suara.main}
          putar={putar}
          buat={mulai}
          banding={(id) => {
            suara.jeda()
            setBanding(id)
          }}
        />
      </section>

      <div className={`flex items-center gap-1 pl-2 text-kecil tabular-nums [grid-area:ringkasan] lebar:min-h-11 lebar:pr-2 ${mengetik ? 'max-lebar:hidden' : ''}`}>
        <button type="button" aria-expanded={panel} onClick={() => setPanel(!panel)} className="inline-flex min-h-11 items-center gap-1 rounded-kontrol px-2 whitespace-nowrap hover:bg-angkat lebar:hidden">
          {selesai} dari {total}
          <ChevronDown className={`size-4 text-teks-2 ${panel ? '' : 'rotate-180'}`} aria-hidden />
        </button>
        <button
          type="button"
          aria-expanded={!daftarTutup}
          onClick={() => {
            setDaftarTutup(!daftarTutup)
            localStorage.setItem('daftar', daftarTutup ? 'buka' : 'tutup')
          }}
          className="inline-flex min-h-9 items-center gap-2 rounded-kontrol px-2 hover:bg-angkat max-lebar:hidden"
        >
          <PanelRight className="size-4 text-teks-2" aria-hidden />
          {selesai} dari {total} bagian selesai
        </button>
        {gagal[0] && (
          <button type="button" onClick={() => lihat(gagal[0].id)} className="min-h-11 rounded-kontrol px-2 whitespace-nowrap text-gagal underline underline-offset-4 hover:bg-angkat lebar:min-h-9">
            {gagal.length} gagal
          </button>
        )}
      </div>

      {adaAudio && (
        <Pemutar key={naskah.id} bagian={naskah.segments} urutan={urutanSuara} kendali={pemutar} speed={naskah.speed} rincian={rincian} putar={() => putar()} className={mengetik ? 'max-lebar:hidden' : ''}>
          {tombolUnduh('max-lebar:hidden')}
        </Pemutar>
      )}
      <audio {...suara.sifat} />
      {aturPembicara && isi.dialog && <AturPembicara dialog={isi.dialog} suara={suaraTim} simpan={(dialog) => setIsi((i) => ({ ...i, dialog }))} tutup={() => setAturPembicara(false)} />}
      {dibanding && (
        <BandingVersi
          bagian={dibanding}
          urutan={urutanSuara}
          nomor={naskah.segments.indexOf(dibanding) + 1}
          tutup={() => setBanding('')}
          dipakai={(n) => {
            urutan.current++
            setNaskah(kini.current.kotor ? gabung(n) : n)
            setBanding('')
          }}
        />
      )}
      {tanya && <Konfirmasi {...tanya} sibuk={tanya.sibuk ?? 'Mengirim…'} tutup={() => setTanya(undefined)} />}
    </div>
  )
}
