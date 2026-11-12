import { Mic, Pencil, Plus, Upload } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { api, pesan } from '../api'
import { batasContoh, pernyataanIzin, siapkanContoh } from '../audio/contoh'
import { alasanRekam, bukaMikrofon, type Mikrofon } from '../audio/mikrofon'
import { Dialog } from '../components/dasar/Dialog'
import { Isian } from '../components/dasar/Isian'
import { GagalMuat, Memuat } from '../components/dasar/Keadaan'
import { Konfirmasi } from '../components/dasar/Konfirmasi'
import { Tombol, TombolHapus } from '../components/dasar/Tombol'
import { TombolPutar } from '../components/Pemutar'
import { SedangMerekam } from '../components/SedangMerekam'
import { BarisSuara } from '../components/SuaraTim'
import { tanggal } from '../naskah'
import { jam } from '../pemutar'
import { useContoh, type Tiruan } from '../suara'

const urut = (d: Tiruan[]) => d.toSorted((a, b) => a.name.localeCompare(b.name, 'id'))

/** Suara tiruan milik akun ini. Form langsung terbuka selama belum ada satu pun. */
export function Suara() {
  const [daftar, setDaftar] = useState<Tiruan[]>()
  const [galat, setGalat] = useState('')
  const [baru, setBaru] = useState(false)
  const [ubah, setUbah] = useState<Tiruan>()
  const [hapus, setHapus] = useState<Tiruan>()
  const contoh = useContoh()
  const muat = useCallback(async () => {
    setGalat('')
    try {
      setDaftar(await api<Tiruan[]>('GET', '/clones'))
    } catch (e) {
      setGalat(pesan(e))
    }
  }, [])
  useEffect(() => void muat(), [muat])

  const kosong = daftar?.length === 0
  const form = baru || kosong
  return (
    <>
      <div className="mb-2 flex min-h-11 items-center justify-between gap-4 lebar:min-h-9">
        <h1 className="text-judul font-semibold tracking-nama">Suara</h1>
        {daftar && !form && (
          <Tombol
            utama
            onClick={() => {
              contoh.berhenti()
              setBaru(true)
            }}
          >
            <Plus className="size-4" aria-hidden />
            Buat suara
          </Tombol>
        )}
      </div>
      <p className="mb-6 max-w-naskah text-teks-2">Tiru suara dari rekaman pendek, lalu pilih di Studio. Hanya kamu yang bisa melihat dan memakainya.</p>
      {galat ? (
        <GagalMuat pesan={galat} ulang={muat} />
      ) : !daftar ? (
        <Memuat label="Memuat suara" />
      ) : (
        <div className="lebar:flex lebar:items-start lebar:gap-10">
          {!kosong && (
            <ul aria-label="Suaramu" className={`-mx-2 min-w-0 flex-1 ${form ? 'max-lebar:hidden' : ''}`}>
              {daftar.map((s) => (
                <BarisSuara
                  key={s.id}
                  suara={{ ...s, gender: '' }}
                  ket={`${jam(s.duration_ms / 1000)}, dibuat ${tanggal(s.created_at)}`}
                  main={contoh.diputar === s.id}
                  gagal={contoh.gagal === s.id}
                  putar={() => contoh.putar(s.id, `/clones/${s.id}/audio`)}
                >
                  <Tombol onClick={() => setUbah(s)} aria-label={`Ubah nama ${s.name}`} title={`Ubah nama ${s.name}`} className="shrink-0 px-0! text-teks-2 hover:text-teks max-lebar:w-11 lebar:w-9">
                    <Pencil className="size-4" aria-hidden />
                  </Tombol>
                  <TombolHapus label={`Hapus ${s.name}`} onClick={() => setHapus(s)} />
                </BarisSuara>
              ))}
            </ul>
          )}
          {form && (
            <SuaraBaru
              jadi={(s) => {
                setDaftar(urut([...daftar, s]))
                setBaru(false)
              }}
              batal={kosong ? undefined : () => setBaru(false)}
            />
          )}
        </div>
      )}
      {ubah && (
        <UbahNama
          suara={ubah}
          tutup={() => setUbah(undefined)}
          jadi={(s) => {
            setDaftar(urut(daftar!.map((x) => (x.id === s.id ? s : x))))
            setUbah(undefined)
          }}
        />
      )}
      {hapus && (
        <Konfirmasi
          bahaya
          judul={`Hapus suara ${hapus.name}?`}
          teks="Rekamannya dihapus dari server ini. Data yang sudah dikirim ke OpenRouter dan Fish Audio tidak bisa ditarik. Audio yang sudah dibuat tetap ada, tetapi naskah yang memakainya perlu memilih suara lain untuk membuat audio baru."
          aksi="Hapus suara"
          sibuk="Menghapus…"
          tutup={() => setHapus(undefined)}
          jalankan={async () => {
            contoh.berhenti()
            await api('DELETE', `/clones/${hapus.id}`)
            setDaftar(daftar!.filter((x) => x.id !== hapus.id))
            setHapus(undefined)
          }}
        />
      )}
    </>
  )
}

function UbahNama({ suara, jadi, tutup }: { suara: Tiruan; jadi: (s: Tiruan) => void; tutup: () => void }) {
  const [nama, setNama] = useState(suara.name)
  const [galat, setGalat] = useState('')
  const [kerja, setKerja] = useState(false)
  const kirim = async (e: FormEvent) => {
    e.preventDefault()
    if (kerja) return
    setKerja(true)
    try {
      jadi(await api<Tiruan>('PATCH', `/clones/${suara.id}`, { name: nama }))
    } catch (e) {
      setGalat(pesan(e))
      setKerja(false)
    }
  }
  return (
    <Dialog judul="Ubah nama suara" tutup={tutup}>
      <form onSubmit={kirim} noValidate>
        <Isian label="Nama suara" value={nama} maxLength={40} autoComplete="off" onChange={(e) => setNama(e.target.value)} galat={galat} />
        <div className="mt-5 flex justify-end gap-2">
          <Tombol onClick={tutup}>Batal</Tombol>
          <Tombol utama type="submit" sibuk={kerja && 'Menyimpan…'}>
            Simpan
          </Tombol>
        </div>
      </form>
    </Dialog>
  )
}

type Contoh = { jenis: 'kosong'; galat?: string } | { jenis: 'meminta' | 'menyiapkan' } | { jenis: 'merekam'; mik: Mikrofon } | { jenis: 'siap'; wav: Blob; detik: number; alamat: string }

/** Contoh suara yang sedang direkam atau disiapkan. Mikrofon dilepas saat formnya ditutup. */
function useBuatContoh() {
  const [contoh, setContoh] = useState<Contoh>({ jenis: 'kosong' })
  const giliran = useRef(0) // naik saat dibatalkan, supaya pekerjaan lama tidak menimpa keadaan baru
  const mik = useRef<Mikrofon>(undefined)
  const batal = () => {
    giliran.current++
    mik.current?.hentikan()
  }
  useEffect(() => batal, [])
  const alamat = contoh.jenis === 'siap' ? contoh.alamat : ''
  useEffect(() => () => URL.revokeObjectURL(alamat), [alamat])

  const siapkan = async (ambil: () => Promise<Blob>, pangkas: boolean) => {
    batal()
    const milikku = giliran.current
    const pasang = (c: Contoh) => milikku === giliran.current && setContoh(c)
    try {
      const berkas = await ambil()
      pasang({ jenis: 'menyiapkan' })
      const hasil = await siapkanContoh(berkas, pangkas)
      if (milikku === giliran.current) setContoh({ jenis: 'siap', ...hasil, alamat: URL.createObjectURL(hasil.wav) })
    } catch (e) {
      pasang({ jenis: 'kosong', galat: pesan(e) })
    }
  }
  return {
    contoh,
    unggah: (f: File) => siapkan(async () => f, false),
    rekam: () =>
      siapkan(async () => {
        const milikku = giliran.current
        setContoh({ jenis: 'meminta' })
        const m = await bukaMikrofon(batasContoh.maks)
        if (milikku !== giliran.current) m.hentikan()
        else {
          mik.current = m
          setContoh({ jenis: 'merekam', mik: m })
        }
        return m.hasil
      }, true),
    buang: () => {
      batal()
      setContoh({ jenis: 'kosong' })
    },
  }
}

function SuaraBaru({ jadi, batal }: { jadi: (s: Tiruan) => void; batal?: () => void }) {
  const { contoh, unggah, rekam, buang } = useBuatContoh()
  const [nama, setNama] = useState('')
  const [isi, setIsi] = useState('')
  const [izin, setIzin] = useState(false)
  const [kerja, setKerja] = useState(false)
  const [galat, setGalat] = useState('')
  const berkas = useRef<HTMLInputElement>(null)
  const putaran = useContoh()
  const id = useId()
  const tanpaRekam = alasanRekam()

  const kirim = async (e: FormEvent) => {
    e.preventDefault()
    if (kerja || contoh.jenis !== 'siap') return
    putaran.berhenti()
    setKerja(true)
    setGalat('')
    const form = new FormData()
    form.append('name', nama)
    form.append('transcript', isi)
    form.append('consent', pernyataanIzin)
    form.append('sample', contoh.wav, 'contoh.wav')
    try {
      jadi(await api<Tiruan>('POST', '/clones', form))
    } catch (e) {
      setGalat(pesan(e))
      setKerja(false)
    }
  }

  return (
    <form onSubmit={kirim} noValidate aria-label="Suara baru" className="w-full max-w-form shrink-0">
      <Isian label="Nama suara" value={nama} maxLength={40} autoComplete="off" onChange={(e) => setNama(e.target.value)} />

      <div role="group" aria-label="Rekaman contoh" className="mt-5">
        {contoh.jenis === 'merekam' ? (
          <SedangMerekam r={contoh.mik} batas={batasContoh.maks} />
        ) : contoh.jenis === 'siap' ? (
          <div className="flex items-center gap-2 rounded-panel bg-latar p-2">
            <TombolPutar main={putaran.diputar !== ''} label={putaran.diputar ? 'Hentikan rekaman' : 'Putar rekaman'} onClick={() => putaran.putar('baru', contoh.alamat)} />
            <span className="min-w-0 flex-1 tabular-nums">Rekaman {jam(contoh.detik)}</span>
            <Tombol
              disabled={kerja}
              onClick={() => {
                putaran.berhenti()
                buang()
              }}
            >
              Ganti
            </Tombol>
          </div>
        ) : (
          <>
            <div className="flex gap-2">
              <Tombol garis disabled={tanpaRekam !== '' || contoh.jenis === 'menyiapkan'} sibuk={contoh.jenis === 'meminta' && 'Meminta izin…'} onClick={rekam} className="flex-1">
                <Mic className="size-4" aria-hidden />
                Rekam
              </Tombol>
              <Tombol garis disabled={contoh.jenis === 'meminta'} sibuk={contoh.jenis === 'menyiapkan' && 'Menyiapkan…'} onClick={() => berkas.current!.click()} className="flex-1">
                <Upload className="size-4" aria-hidden />
                Unggah
              </Tombol>
            </div>
            <input
              ref={berkas}
              type="file"
              aria-label="Berkas contoh suara"
              accept="audio/*,video/mp4,video/webm,.m4a,.opus,.ogg"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = '' // supaya berkas yang sama bisa dipilih lagi
                if (f) unggah(f)
              }}
            />
          </>
        )}
        {contoh.jenis === 'kosong' && contoh.galat && (
          <p role="alert" className="mt-2 rounded-kontrol bg-gagal-latar px-3 py-2 text-kecil">
            {contoh.galat}
          </p>
        )}
        {contoh.jenis !== 'siap' && (
          <div className="mt-2 text-kecil text-teks-2">
            <p>{tanpaRekam || `${batasContoh.min} sampai ${batasContoh.maks} detik, satu orang, tanpa musik. Kalau bingung mau bicara apa, baca ini dengan gaya bicaramu sendiri:`}</p>
            {!tanpaRekam && (
              <p className="mt-2 border-l-2 border-garis pl-3 text-dasar text-teks">
                Pagi ini aku berjalan ke pasar sebelum matahari terbit. Udaranya masih dingin, dan penjual kopi di ujung jalan sudah mulai menata gelas. Kami sempat mengobrol sebentar. Katanya, hujan semalam membuat jalanan sepi, tapi
                sebentar lagi pasti ramai. Kamu mau ikut besok?
              </p>
            )}
          </div>
        )}
      </div>

      <label htmlFor={id} className="mt-5 mb-1.5 block font-medium">
        Isi rekaman (opsional)
      </label>
      <textarea
        id={id}
        rows={3}
        value={isi}
        maxLength={2000}
        aria-describedby={id + '-ket'}
        onChange={(e) => setIsi(e.target.value)}
        className="block w-full resize-y rounded-kontrol border border-batas bg-panel px-3 py-2 text-naskah hover:border-teks-2 lebar:text-dasar"
      />
      <p id={id + '-ket'} className="mt-1 text-kecil text-teks-2">
        Ketik persis yang diucapkan di rekaman, supaya tiruannya lebih tepat.
      </p>

      <label className="mt-4 flex min-h-11 cursor-pointer items-start gap-3 py-2">
        <input type="checkbox" checked={izin} onChange={(e) => setIzin(e.target.checked)} className="size-5 shrink-0 accent-aksen" />
        {pernyataanIzin}
      </label>
      <p className="mt-1 mb-4 text-kecil text-teks-2">Rekaman ini disimpan di server sampai kamu menghapusnya, dan dikirim ke OpenRouter dan Fish Audio setiap kali audio dibuat dengan suara ini.</p>
      {galat && (
        <p role="alert" className="mb-3 rounded-kontrol bg-gagal-latar px-3 py-2 text-kecil">
          {galat}
        </p>
      )}
      <Tombol utama type="submit" disabled={!izin || !nama.trim() || contoh.jenis !== 'siap'} sibuk={kerja && 'Menyimpan…'} className="w-full">
        Simpan suara
      </Tombol>
      {batal && (
        <Tombol onClick={batal} disabled={kerja} className="mt-1 w-full">
          Batal
        </Tombol>
      )}
    </form>
  )
}
