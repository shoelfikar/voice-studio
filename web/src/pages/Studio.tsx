import { useCallback, useEffect, useRef, useState } from 'react'
import { api, Galat, pesan, unduh } from '../api'
import { BandingVersi } from '../components/BandingVersi'
import { DaftarBagian } from '../components/DaftarBagian'
import { Konfirmasi } from '../components/dasar/Konfirmasi'
import { kelasIsiMenu, Menu } from '../components/dasar/Menu'
import { Tombol } from '../components/dasar/Tombol'
import { AturPembicara, EditorDialog } from '../components/EditorDialog'
import { EditorNaskah } from '../components/EditorNaskah'
import { PaletTag } from '../components/PaletTag'
import { Pemutar } from '../components/Pemutar'
import { TampilanBaca } from '../components/TampilanBaca'
import { aktif, alasanUnduh, contoh, contohDialog, jumlahKarakter, perluDibuat, teksTahan, terapkan, type Isi, type Naskah } from '../naskah'
import { usePemutar, useRincian } from '../usePemutar'

type Info = { id: string; title: string }
type Tanya = { judul: string; teks: string; aksi: string; sibuk?: string; bahaya?: boolean; jalankan: () => Promise<void> }

const kosong: Naskah = { id: '', title: '', updated_at: '', mode: 'narasi', body: '', speed: 1, segments: [], problems: [] }
const batas = 20_000
const beda = (a: Isi, b: Isi) => a.body !== b.body || a.dialog !== b.dialog || a.speed !== b.speed
const kecepatan = Array.from({ length: 16 }, (_, i) => (i + 5) / 10)
const angka = (n: number) => n.toLocaleString('id-ID', { minimumFractionDigits: 1 })
const ambilIsi = ({ body, dialog, speed }: Isi): Isi => ({ body, dialog, speed })
const hariIni = () => new Date().toISOString().slice(0, 10)

/** Suntingan yang belum sempat tersimpan saat halaman ditutup, misalnya karena sesinya berakhir. */
let draf: { akun: number; id: string; isi: Isi } | undefined
/** Penyimpanan draf terakhir yang masih berjalan. */
let menyimpanDraf: Promise<void> | undefined
/** Naskah yang diminta lewat alamat, misalnya dari Riwayat. */
const diminta = () => /^\/naskah\/(\w+)$/.exec(location.pathname)?.[1]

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
  const [baca, setBaca] = useState(false)
  const [banding, setBanding] = useState('')
  const [aturPembicara, setAturPembicara] = useState(false)
  const [mintaUnduh, setMintaUnduh] = useState(false)
  const [diam, setDiam] = useState(0) // berapa kali berturut-turut semua pekerjaan masih antre
  const area = useRef<HTMLTextAreaElement>(null)
  const pemutar = usePemutar(naskah.segments, () => setGalat({ pesan: 'Audio bagian ini tidak bisa diputar. Coba lagi.' }))
  const rincian = useRincian(naskah.segments.filter((b) => b.ready).map((b) => b.audio))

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
      const d = await api<Info[]>('GET', '/scripts')
      const tujuan = d.find((x) => x.id === diminta())
      const n = d[0] ? await api<Naskah>('GET', `/scripts/${(tujuan ?? d[0]).id}`) : kosong
      const sisaDraf = draf?.akun === akun && (draf.id === n.id || (draf.id === '' && !tujuan)) ? draf : undefined
      if (sisaDraf || draf?.akun !== akun) draf = undefined
      pasang(sisaDraf?.id === '' ? kosong : n, sisaDraf?.isi ?? (d[0] ? n : { body: contoh, speed: 1 }))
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
        kini.current.kotor = beda(kini.current.isi, isi)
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
    const { body, dialog, problems } = kini.current.naskah
    return { ...n, body, dialog, problems }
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

  /** Membuka naskah lain, atau naskah baru dengan isi awal. */
  const ganti = async (id: string, awal: Isi = kosong) => {
    setGalat(undefined)
    try {
      const lama = await simpan()
      if (lama.id) setDaftar((d) => [lama, ...d!.filter((x) => x.id !== lama.id)])
      if (id) pasang(await api<Naskah>('GET', `/scripts/${id}`))
      else pasang(kosong, awal)
      history.replaceState(null, '', id ? `/naskah/${id}` : '/') // supaya memuat ulang halaman membuka naskah yang sama
      if (!id && !awal.dialog) area.current!.focus()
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
        history.replaceState(null, '', '/')
        setTanya(undefined)
        await berubah()
        if (lain[0]) await ganti(lain[0].id)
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
    requestAnimationFrame(() => document.getElementById(`bagian-${id}`)?.focus())
  }

  const alasan = alasanUnduh(naskah)
  const tombolUnduh = (kelas: string) => (
    <Tombol onClick={unduhGabungan} aria-disabled={alasan !== '' || undefined} className={`shrink-0 px-3! ${alasan ? 'text-teks-2' : 'font-semibold text-aksen'} ${kelas}`}>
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
  const lainnya = daftar.filter((x) => x.id !== naskah.id)
  const total = naskah.segments.length
  const dibanding = naskah.segments.find((b) => b.id === banding)

  return (
    <div className="kisi-studio">
      <div className="flex min-w-0 items-center gap-2 border-b border-garis pl-4 [grid-area:kontrol] max-lebar:pr-2 lebar:min-h-12">
        <h1 className="font-semibold">{isi.dialog ? 'Dialog' : 'Narasi'}</h1>
        <Menu label={`Naskah: ${naskah.title || 'Naskah baru'}`} tombol={<span className="truncate">{naskah.title || 'Naskah baru'} ▾</span>} className="min-w-0 shrink">
          <button type="button" className={kelasIsiMenu} onClick={() => ganti('')}>
            Narasi baru
          </button>
          <button type="button" className={kelasIsiMenu} onClick={() => ganti('', { body: '', dialog: contohDialog, speed: 1 })}>
            Dialog baru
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
        {isi.dialog && (
          <Tombol onClick={() => setAturPembicara(true)} className="shrink-0 px-2!">
            Pembicara: {isi.dialog.speakers.length}
          </Tombol>
        )}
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
        onFocus={(e) => {
          if (!e.target.matches('textarea, input')) return
          setMengetik(true)
          setPanel(false)
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setMengetik(false)
        }}
      >
        {/* Editor tetap terpasang selama diputar, supaya riwayat undo bawaannya tidak hilang. */}
        <PaletTag area={area} className={baca ? 'hidden' : mengetik ? '' : 'max-lebar:hidden'} />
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
      </div>
      {baca && (
        <>
          <TampilanBaca bagian={naskah.segments} kendali={pemutar} rincian={rincian} ke={(t) => pemutar.ke(t, true)} className="" />
          <div className="flex min-h-11 items-center gap-2 border-garis px-2 text-kecil text-teks-2 [grid-area:palet] max-lebar:border-t max-lebar:bg-panel lebar:border-b lebar:py-1">
            <Tombol onClick={sunting} className="px-3! text-dasar font-semibold text-aksen">
              Sunting
            </Tombol>
            {tanpaSorotan && <span role="status">Sorot kata tidak tersedia untuk bagian ini.</span>}
          </div>
        </>
      )}

      <section aria-label="Daftar bagian" className={`overflow-y-auto [grid-area:daftar] lebar:border-r lebar:border-garis ${panel ? 'panel-bagian' : 'max-lebar:hidden'}`}>
        {adaAudio && <div className="flex justify-end border-b border-garis px-2 lebar:hidden">{tombolUnduh('')}</div>}
        <DaftarBagian
          bagian={naskah.segments}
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
        {contohTampil && !baca && (
          <div className="flex flex-wrap items-center gap-x-2 px-4 text-kecil text-teks-2">
            Ini naskah contoh. Ubah sesukamu, atau
            <Tombol
              onClick={() => {
                const { dialog } = isi
                if (dialog) setIsi({ ...isi, dialog: { ...dialog, turns: dialog.turns.map((g) => ({ ...g, text: '' })) } })
                else terapkan(area.current!, { dari: 0, sampai: contoh.length, ganti: '', pilih: [0, 0] })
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

      {adaAudio && (
        <Pemutar key={naskah.id} bagian={naskah.segments} kendali={pemutar} speed={naskah.speed} rincian={rincian} putar={() => putar()} className={mengetik ? 'max-lebar:hidden' : ''}>
          {tombolUnduh('max-lebar:hidden')}
        </Pemutar>
      )}
      <audio {...suara.sifat} />
      {aturPembicara && isi.dialog && <AturPembicara dialog={isi.dialog} simpan={(dialog) => setIsi((i) => ({ ...i, dialog }))} tutup={() => setAturPembicara(false)} />}
      {dibanding && (
        <BandingVersi
          bagian={dibanding}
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
