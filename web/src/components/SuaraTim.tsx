import { Plus, Search } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { api, pesan } from '../api'
import { namaGender, useContoh, type Suara } from '../suara'
import { Dialog } from './dasar/Dialog'
import { Konfirmasi } from './dasar/Konfirmasi'
import { Pilihan } from './dasar/Pilihan'
import { Tombol } from './dasar/Tombol'
import { TombolPutar } from './Pemutar'

/** Suara yang bisa dipilih semua anggota. Hanya admin yang mengubahnya. */
export function SuaraTim() {
  const [daftar, setDaftar] = useState<Suara[]>()
  const [galat, setGalat] = useState('')
  const [cari, setCari] = useState(false)
  const [hapus, setHapus] = useState<Suara>()
  const contoh = useContoh()
  const muat = useCallback(async () => {
    setGalat('')
    try {
      setDaftar(await api<Suara[]>('GET', '/voices'))
    } catch (e) {
      setGalat(pesan(e))
    }
  }, [])
  useEffect(() => void muat(), [muat])

  return (
    <section aria-labelledby="judul-suara" className="mt-10">
      <div className="mb-2 flex items-center justify-between gap-4">
        <h2 id="judul-suara" className="text-naskah font-semibold">
          Suara
        </h2>
        <Tombol
          garis
          disabled={!daftar}
          onClick={() => {
            contoh.berhenti()
            setCari(true)
          }}
        >
          <Plus className="size-4" aria-hidden />
          Tambah suara
        </Tombol>
      </div>
      <p className="mb-3 text-teks-2">Suara di daftar ini bisa dipilih semua anggota, selain suara bawaan.</p>
      {galat && (
        <div role="alert" className="rounded-kontrol bg-gagal-latar p-4">
          <p className="mb-2 text-gagal">{galat}</p>
          <Tombol onClick={muat}>Coba lagi</Tombol>
        </div>
      )}
      {daftar?.length === 0 && <p className="rounded-panel bg-latar p-6 text-teks-2">Belum ada suara tambahan. Tambahkan suara supaya timmu bisa memilih.</p>}
      <ul aria-label="Suara tim">
        {daftar?.map((s) => (
          <BarisSuara key={s.id} suara={s} main={contoh.diputar === s.id} gagal={contoh.gagal === s.id} putar={() => contoh.putar(s.id, `/voices/${s.id}/sample`)}>
            <Tombol onClick={() => setHapus(s)} aria-label={`Hapus ${s.name}`} className="shrink-0 px-3! text-teks-2 hover:text-teks">
              Hapus
            </Tombol>
          </BarisSuara>
        ))}
      </ul>
      {cari && daftar && <CariSuara dipakai={daftar} ubah={setDaftar} tutup={() => setCari(false)} />}
      {hapus && (
        <Konfirmasi
          bahaya
          judul={`Hapus ${hapus.name}?`}
          teks="Suara ini tidak bisa dipilih lagi. Audio yang sudah dibuat tetap ada, tetapi naskah yang memakainya perlu memilih suara lain untuk membuat audio baru."
          aksi="Hapus suara"
          sibuk="Menghapus…"
          tutup={() => setHapus(undefined)}
          jalankan={async () => {
            setDaftar(await api<Suara[]>('DELETE', `/admin/voices/${hapus.id}`))
            setHapus(undefined)
          }}
        />
      )}
    </section>
  )
}

function BarisSuara({ suara, ket, main, gagal, putar, children }: { suara: Suara; ket?: string; main: boolean; gagal: boolean; putar: () => void; children: React.ReactNode }) {
  return (
    <li className="flex min-h-14 items-center gap-2 rounded-kontrol py-1 pr-1 hover:bg-angkat">
      <TombolPutar main={main} label={`${main ? 'Hentikan' : 'Putar'} contoh ${suara.name}`} onClick={putar} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{suara.name}</span>
        <span className="block truncate text-kecil text-teks-2">{[namaGender[suara.gender], ket].filter(Boolean).join('. ')}</span>
        {gagal && (
          <span role="alert" className="block text-kecil text-gagal">
            Contoh suara ini tidak bisa diputar.
          </span>
        )}
      </span>
      {children}
    </li>
  )
}

type Hasil = Suara & { description: string }

function CariSuara({ dipakai, ubah, tutup }: { dipakai: Suara[]; ubah: (s: Suara[]) => void; tutup: () => void }) {
  const [minta, setMinta] = useState({ q: '', gender: '', page: 1 })
  const [hasil, setHasil] = useState<{ items: Hasil[]; more: boolean }>()
  const [memuat, setMemuat] = useState(true)
  const [menambah, setMenambah] = useState('')
  const [galat, setGalat] = useState('')
  const contoh = useContoh()
  const urutan = useRef(0)

  const muat = useCallback(async (m: typeof minta) => {
    const milikku = ++urutan.current
    setMinta(m)
    setMemuat(true)
    setGalat('')
    if (m.page === 1) setHasil(undefined)
    try {
      const r = await api<{ items: Hasil[]; more: boolean }>('GET', '/admin/library?' + new URLSearchParams({ ...m, page: String(m.page) }))
      if (milikku !== urutan.current) return
      setHasil((h) => ({ ...r, items: [...(m.page > 1 ? (h?.items ?? []) : []), ...r.items].filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i) }))
    } catch (e) {
      if (milikku === urutan.current) setGalat(pesan(e))
    } finally {
      if (milikku === urutan.current) setMemuat(false)
    }
  }, [])
  useEffect(() => void muat({ q: '', gender: '', page: 1 }), [muat])

  const cari = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    contoh.berhenti()
    void muat({ ...minta, q: String(new FormData(e.currentTarget).get('q')).trim(), page: 1 })
  }
  const tambah = async (s: Hasil) => {
    setMenambah(s.id)
    setGalat('')
    try {
      ubah(await api<Suara[]>('POST', '/admin/voices', { id: s.id }))
    } catch (e) {
      setGalat(pesan(e))
    }
    setMenambah('')
  }
  return (
    <Dialog judul="Tambah suara" tutup={tutup} className="lebar:max-w-2xl!">
      <p className="mb-4 rounded-kontrol bg-tahan-latar px-3 py-2 text-kecil">
        Suara di pustaka Fish Audio diunggah orang lain, dan sebagian menirukan tokoh nyata. Pilih hanya suara yang kamu yakin boleh dipakai.
      </p>
      <form onSubmit={cari} className="flex gap-2">
        <input name="q" type="search" aria-label="Cari nama suara" placeholder="Cari nama, misalnya narator" maxLength={100} className="min-h-11 min-w-0 flex-1 rounded-kontrol border border-batas bg-panel px-3 text-naskah hover:border-teks-2 lebar:min-h-9 lebar:text-dasar" />
        <Pilihan aria-label="Jenis suara" value={minta.gender} onChange={(e) => muat({ ...minta, gender: e.target.value, page: 1 })} className="max-lebar:text-naskah">
          <option value="">Semua</option>
          <option value="female">Wanita</option>
          <option value="male">Pria</option>
        </Pilihan>
        <Tombol garis type="submit" aria-label="Cari" className="min-w-11 shrink-0 px-3!">
          <Search className="size-4" aria-hidden />
        </Tombol>
      </form>
      <div className="mt-3 h-96 max-h-[50vh] overflow-y-auto">
        <ul aria-label="Hasil pencarian">
          {hasil?.items.map((s) => {
            const ada = dipakai.some((d) => d.id === s.id)
            return (
              <BarisSuara key={s.id} suara={s} ket={s.description} main={contoh.diputar === s.id} gagal={contoh.gagal === s.id} putar={() => contoh.putar(s.id, `/admin/library/${s.id}/sample`)}>
                <Tombol garis={!ada} disabled={ada} sibuk={menambah === s.id && 'Menambah…'} onClick={() => tambah(s)} aria-label={menambah === s.id ? undefined : `${ada ? 'Ditambahkan' : 'Tambah'}: ${s.name}`} className="shrink-0 px-3!">
                  {ada ? 'Ditambahkan' : 'Tambah'}
                </Tombol>
              </BarisSuara>
            )
          })}
        </ul>
        <div role="status" className="text-teks-2">
          {memuat && <p className="p-3">Mencari suara…</p>}
          {!memuat && !galat && hasil?.items.length === 0 && <p className="p-3">Tidak ada suara yang cocok. Coba kata lain.</p>}
        </div>
        {galat && (
          <p role="alert" className="p-3 text-gagal">
            {galat}
          </p>
        )}
        {!memuat && (galat || hasil?.more) && (
          <Tombol onClick={() => muat(galat ? minta : { ...minta, page: minta.page + 1 })} className="px-3!">
            {galat ? 'Coba lagi' : 'Muat lagi'}
          </Tombol>
        )}
      </div>
      <div className="mt-4 flex justify-end">
        <Tombol utama onClick={tutup}>
          Selesai
        </Tombol>
      </div>
    </Dialog>
  )
}
