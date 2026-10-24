import { useCallback, useEffect, useRef, useState } from 'react'
import { api, Galat, pesan } from '../api'
import { DaftarBagian } from '../components/DaftarBagian'
import { Konfirmasi } from '../components/dasar/Konfirmasi'
import { kelasIsiMenu, Menu } from '../components/dasar/Menu'
import { Tombol } from '../components/dasar/Tombol'
import { EditorNaskah } from '../components/EditorNaskah'
import { PaletTag } from '../components/PaletTag'
import { aktif, contoh, perluDibuat, teksTahan, terapkan, type Naskah } from '../naskah'

type Isi = { body: string; speed: number }
type Info = { id: string; title: string }
type Tanya = { judul: string; teks: string; aksi: string; sibuk?: string; bahaya?: boolean; jalankan: () => Promise<void> }

const kosong: Naskah = { id: '', title: '', mode: 'narasi', body: '', speed: 1, segments: [], problems: [] }
const batas = 20_000
const kecepatan = Array.from({ length: 16 }, (_, i) => (i + 5) / 10)
const angka = (n: number) => n.toLocaleString('id-ID', { minimumFractionDigits: 1 })
const hariIni = () => new Date().toISOString().slice(0, 10)

/** Suntingan yang belum sempat tersimpan saat halaman ditutup, misalnya karena sesinya berakhir. */
let draf: (Isi & { akun: number; id: string }) | undefined

export function Studio({ akun, sisa, berubah }: { akun: number; sisa: number; berubah: () => Promise<void> }) {
  const [daftar, setDaftar] = useState<Info[]>()
  const [naskah, setNaskah] = useState(kosong)
  const [isi, setIsi] = useState<Isi>(kosong)
  const [dasar, setDasar] = useState<Isi>(kosong) // isi yang terakhir sama dengan server
  const [menyimpan, setMenyimpan] = useState(false)
  const [galat, setGalat] = useState<{ pesan: string; simpan?: boolean }>()
  const [tanya, setTanya] = useState<Tanya>()
  const [mengirim, setMengirim] = useState(false)
  const [mengetik, setMengetik] = useState(false)
  const [panel, setPanel] = useState(false)
  const [terputar, setTerputar] = useState('')
  const [diam, setDiam] = useState(0) // berapa kali berturut-turut semua pekerjaan masih antre
  const area = useRef<HTMLTextAreaElement>(null)
  const suara = useRef<HTMLAudioElement>(null)

  const kotor = isi.body !== dasar.body || isi.speed !== dasar.speed
  const terlaluPanjang = isi.body.length > batas && [...isi.body].length > batas
  const kini = useRef({ naskah, isi, kotor, terlaluPanjang })
  kini.current = { naskah, isi, kotor, terlaluPanjang }
  const urutan = useRef(0) // naik tiap kali isi dikirim atau naskah diganti, supaya jawaban yang lebih tua diabaikan
  const penyimpanan = useRef<Promise<Naskah> | undefined>(undefined)

  const pasang = useCallback((n: Naskah, i: Isi = n) => {
    urutan.current++
    setNaskah(n)
    setIsi({ body: i.body, speed: i.speed })
    setDasar({ body: n.body, speed: n.speed })
    setDiam(0)
    setGalat(undefined)
  }, [])

  const muat = useCallback(async () => {
    setGalat(undefined)
    try {
      const d = await api<Info[]>('GET', '/scripts')
      const n = d[0] ? await api<Naskah>('GET', `/scripts/${d[0].id}`) : kosong
      const sisaDraf = draf?.akun === akun && (draf.id === n.id || draf.id === '') ? draf : undefined
      draf = undefined
      pasang(sisaDraf?.id === '' ? kosong : n, sisaDraf ?? (d[0] ? n : { body: contoh, speed: 1 }))
      setDaftar(d)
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
        kini.current.kotor = kini.current.isi.body !== isi.body || kini.current.isi.speed !== isi.speed
        setNaskah(n)
        setDasar(isi)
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

  const siap = daftar !== undefined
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
      draf = { ...isi, akun, id: naskah.id }
      if (naskah.id && !terlaluPanjang) api('PUT', `/scripts/${naskah.id}`, isi).catch(() => {}) // drafnya masih ada
    },
    [akun],
  )

  /** Mengambil status terbaru. Teks dari tab lain dipakai bila di sini tidak ada suntingan. */
  const segarkan = useCallback(async () => {
    const mulai = urutan.current
    const { id } = kini.current.naskah
    if (!id || penyimpanan.current) return
    const n = await api<Naskah>('GET', `/scripts/${id}`)
    if (mulai !== urutan.current) return
    if (kini.current.kotor) {
      setNaskah({ ...n, body: kini.current.naskah.body, problems: kini.current.naskah.problems })
      return
    }
    setNaskah(n)
    setIsi({ body: n.body, speed: n.speed })
    setDasar({ body: n.body, speed: n.speed })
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

  if (!siap)
    return galat ? (
      <div className="p-4">
        <p role="alert" className="mb-4">
          {galat.pesan}
        </p>
        <Tombol onClick={muat}>Coba lagi</Tombol>
      </div>
    ) : (
      <p role="status" className="p-4 text-teks-2">
        Memuat naskah…
      </p>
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
    setNaskah(kini.current.kotor ? { ...n, body: kini.current.naskah.body, problems: kini.current.naskah.problems } : n)
    setDiam(0)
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

  const ganti = async (id: string) => {
    setGalat(undefined)
    try {
      const lama = await simpan()
      if (lama.id) setDaftar((d) => [lama, ...d!.filter((x) => x.id !== lama.id)])
      pasang(id ? await api<Naskah>('GET', `/scripts/${id}`) : kosong)
      suara.current!.pause()
      if (!id) area.current!.focus()
    } catch (e) {
      setGalat({ pesan: pesan(e) })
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
        const lain = daftar.filter((x) => x.id !== naskah.id)
        setDaftar(lain)
        pasang(kosong)
        setTanya(undefined)
        await berubah()
        if (lain[0]) await ganti(lain[0].id)
      },
    })

  const putar = (audio: string) => {
    const a = suara.current!
    if (audio === terputar) return a.pause()
    a.src = `/api/takes/${audio}/audio`
    setTerputar(audio)
    a.play().catch((e: Error) => {
      if (e.name === 'AbortError') return // diganti bagian lain sebelum sempat berbunyi
      setTerputar('')
      setGalat({ pesan: 'Audio bagian ini tidak bisa diputar. Coba lagi.' })
    })
  }

  const lihat = (id: string) => {
    setPanel(true)
    requestAnimationFrame(() => document.getElementById(`bagian-${id}`)?.focus())
  }

  const info =
    terlaluPanjang ? 'Naskahmu lebih dari 20.000 karakter. Pecah menjadi dua naskah.'
    : (sisa === 0 && sisanya.length > 0) || (tertahan.length > 0 && !berjalan) ? teksTahan(kodeTahan, sisa)
    : diam >= 5 ? 'Menunggu giliran, sekitar 1 menit.'
    : ''
  const lainnya = daftar.filter((x) => x.id !== naskah.id)
  const total = naskah.segments.length

  return (
    <div className="kisi-studio">
      <div className="flex min-w-0 items-center gap-2 border-b border-garis pl-4 [grid-area:kontrol] max-lebar:pr-2 lebar:min-h-12">
        <h1 className="font-semibold">Narasi</h1>
        <Menu label={`Naskah: ${naskah.title || 'Naskah baru'}`} tombol={<span className="truncate">{naskah.title || 'Naskah baru'} ▾</span>} className="min-w-0 shrink">
          <button type="button" className={kelasIsiMenu} onClick={() => ganti('')}>
            Naskah baru
          </button>
          {naskah.id && (
            <button type="button" className={kelasIsiMenu} onClick={hapus}>
              Hapus naskah ini
            </button>
          )}
          {lainnya.length > 0 && (
            <div className="mt-1 max-w-form border-t border-garis pt-1">
              {lainnya.map((x) => (
                <button key={x.id} type="button" className={kelasIsiMenu} onClick={() => ganti(x.id)}>
                  <span className="truncate">{x.title}</span>
                </button>
              ))}
            </div>
          )}
        </Menu>
        <select
          aria-label="Kecepatan"
          value={isi.speed}
          onChange={(e) => setIsi({ ...isi, speed: Number(e.target.value) })}
          className="ml-auto min-h-11 shrink-0 rounded-kontrol bg-transparent px-2 text-naskah tabular-nums hover:bg-angkat lebar:ml-0 lebar:min-h-9 lebar:text-dasar"
        >
          {kecepatan.map((k) => (
            <option key={k} value={k} className="bg-panel">
              {angka(k)}×
            </option>
          ))}
        </select>
      </div>

      <div
        className="contents"
        onFocus={() => {
          setMengetik(true)
          setPanel(false)
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setMengetik(false)
        }}
      >
        <PaletTag area={area} className={mengetik ? '' : 'max-lebar:hidden'} />
        <EditorNaskah area={area} teks={isi.body} ubah={(body) => setIsi((i) => ({ ...i, body }))} masalah={naskah.problems} selaras={isi.body === naskah.body} />
      </div>

      <section aria-label="Daftar bagian" className={`overflow-y-auto [grid-area:daftar] lebar:border-r lebar:border-garis ${panel ? 'panel-bagian' : 'max-lebar:hidden'}`}>
        <DaftarBagian bagian={naskah.segments} terhalang={terhalang || mengirim} terputar={terputar} putar={putar} buat={mulai} />
      </section>

      <div className="[grid-area:pesan]">
        {galat && (
          <p role="alert" className="bg-gagal-latar px-4 py-2 text-kecil">
            {galat.pesan}
          </p>
        )}
        {info && (
          <p role="status" className="bg-tahan-latar px-4 py-2 text-kecil">
            {info}
          </p>
        )}
        {isi.body === contoh && (
          <div className="flex flex-wrap items-center gap-x-2 px-4 text-kecil text-teks-2">
            Ini naskah contoh. Ubah sesukamu, atau
            <Tombol
              onClick={() => {
                terapkan(area.current!, { dari: 0, sampai: contoh.length, ganti: '', pilih: [0, 0] })
              }}
              className="-ml-2 px-2! font-semibold text-aksen"
            >
              Mulai dari kosong
            </Tombol>
          </div>
        )}
      </div>

      <div className={`flex items-center gap-1 border-garis pl-2 text-kecil tabular-nums [grid-area:ringkasan] max-lebar:border-t max-lebar:bg-panel lebar:border-r lebar:border-b lebar:pl-4 ${mengetik ? 'max-lebar:hidden' : ''}`}>
        <button type="button" aria-expanded={panel} onClick={() => setPanel(!panel)} className="min-h-11 rounded-kontrol px-2 underline underline-offset-4 hover:bg-angkat lebar:hidden">
          {selesai} dari {total}
        </button>
        <span className="max-lebar:hidden">
          {selesai} dari {total} bagian selesai
        </span>
        {gagal[0] && (
          <button type="button" onClick={() => lihat(gagal[0].id)} className="min-h-11 rounded-kontrol px-2 text-gagal underline underline-offset-4 hover:bg-angkat lebar:min-h-9">
            {gagal.length} gagal
          </button>
        )}
      </div>

      <div className={`flex items-center justify-end border-garis p-2 [grid-area:aksi] max-lebar:border-t max-lebar:bg-panel lebar:border-b lebar:px-4 lebar:py-1 ${mengetik ? 'max-lebar:hidden' : ''}`}>
        <Tombol
          utama
          disabled={(sisanya.length === 0 && !berjalan) || (sisanya.length > 0 && terhalang) || naskah.problems.length > 0 || terlaluPanjang}
          sibuk={(mengirim && 'Mengirim…') || (sisanya.length === 0 && berjalan && 'Membuat audio…')}
          onClick={() => mulai()}
        >
          {sisanya.length > 0 ? label(sisanya.length) : aksi}
        </Tombol>
      </div>

      <audio ref={suara} onEnded={() => setTerputar('')} onPause={() => setTerputar('')} />
      {tanya && <Konfirmasi {...tanya} sibuk={tanya.sibuk ?? 'Mengirim…'} tutup={() => setTanya(undefined)} />}
    </div>
  )
}
