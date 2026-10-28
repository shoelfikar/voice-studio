import { Plus, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Dialog as IsiDialog, Giliran, Masalah } from '../naskah'
import { Dialog } from './dasar/Dialog'
import { Inisial } from './dasar/Inisial'
import { Isian } from './dasar/Isian'
import { Pilihan } from './dasar/Pilihan'
import { Tombol } from './dasar/Tombol'
import { PilihSuara } from './PilihSuara'
import { warnaSuara, type Suara } from '../suara'
import { DaftarMasalah, Kotak, type Area } from './EditorNaskah'

const maksGiliran = 200
const maksPembicara = 20

type Props = {
  area: Area
  dialog: IsiDialog
  ubah: (d: IsiDialog) => void
  masalah: Masalah[]
  /** Teks giliran yang diperiksa server; posisi masalah hanya berlaku untuk teks itu. */
  diperiksa?: Giliran[]
  /** Meminta persetujuan sebelum giliran yang berisi teks dihapus. */
  tanyaHapus: (nomor: number, hapus: () => void) => void
  className: string
}

export function EditorDialog({ area, dialog, ubah, masalah, diperiksa, tanyaHapus, className }: Props) {
  const { speakers, turns } = dialog
  const daftar = useRef<HTMLOListElement>(null)
  // Kunci tetap per giliran, supaya riwayat undo dan fokus tidak berpindah saat giliran di atasnya dihapus.
  const kunci = useRef<number[]>([])
  const berikut = useRef(0)
  while (kunci.current.length < turns.length) kunci.current.push(berikut.current++)
  kunci.current.length = turns.length

  const baru = useRef(false)
  useEffect(() => {
    if (!baru.current) return
    baru.current = false
    daftar.current!.querySelector<HTMLTextAreaElement>('li:last-child textarea')!.focus()
  }, [turns.length])

  const ganti = (i: number, g: Partial<Giliran>) => ubah({ ...dialog, turns: turns.map((t, k) => (k === i ? { ...t, ...g } : t)) })
  const tambah = () => {
    // Percakapan biasanya bergantian, jadi pembicaranya disamakan dengan giliran sebelum yang terakhir.
    const akhir = turns.at(-1)!.speaker
    baru.current = true
    ubah({ ...dialog, turns: [...turns, { speaker: turns.at(-2)?.speaker ?? (akhir + 1) % speakers.length, text: '' }] })
  }
  const hapus = (i: number) => {
    const jalankan = () => {
      kunci.current.splice(i, 1)
      ubah({ ...dialog, turns: turns.filter((_, k) => k !== i) })
    }
    if (turns[i].text.trim()) tanyaHapus(i + 1, jalankan)
    else jalankan()
  }

  return (
    <section aria-label="Dialog" className={`flex min-h-0 flex-col overflow-hidden [grid-area:editor] ${className}`}>
      <div className="min-h-0 flex-1 overflow-y-auto lebar:flex-auto">
        <ol ref={daftar} className="mx-auto max-w-halaman pt-1 lebar:px-2">
          {turns.map((g, i) => (
            <li key={kunci.current[i]} className={`grid grid-cols-[1fr_auto] items-start px-2 pb-2 lebar:grid-cols-[10rem_minmax(0,1fr)_auto] rounded-kontrol transition-colors duration-200 lebar:py-1 focus-within:bg-(--suara)/8 ${warnaSuara(g.speaker)}`}>
              <div className="flex min-h-11 min-w-0 items-center gap-1 pl-1">
                <Inisial nama={speakers[g.speaker].name} urutan={g.speaker} />
                <Pilihan aria-label={`Pembicara giliran ${i + 1}`} value={g.speaker} onChange={(e) => ganti(i, { speaker: Number(e.target.value) })} className="max-w-28 font-medium max-lebar:text-naskah">
                {speakers.map((s, k) => (
                  <option key={k} value={k}>
                    {s.name}
                  </option>
                ))}
                </Pilihan>
              </div>
              <div className="relative max-lebar:col-span-2 max-lebar:row-start-2 max-lebar:-mx-1">
                <Kotak
                  tumbuh
                  area={area}
                  teks={g.text}
                  ubah={(text) => ganti(i, { text })}
                  masalah={diperiksa?.[i]?.text === g.text ? masalah.filter((m) => m.turn === i) : []}
                  label={`Teks giliran ${i + 1}`}
                  petunjuk={`Tulis ucapan ${speakers[g.speaker].name}.`}
                />
              </div>
              <button
                type="button"
                disabled={turns.length === 1}
                onClick={() => hapus(i)}
                aria-label={`Hapus giliran ${i + 1}`}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-bulat text-teks-2 hover:bg-angkat hover:text-teks disabled:invisible max-lebar:col-start-2 max-lebar:row-start-1"
              >
                <X className="size-4.5" aria-hidden />
              </button>
            </li>
          ))}
        </ol>
        <div className="mx-auto max-w-halaman px-3 pt-1 pb-3 lebar:pl-44">
          <Tombol garis disabled={turns.length >= maksGiliran} onClick={tambah} className="px-3.5!">
            <Plus className="size-4" aria-hidden />
            Tambah giliran
          </Tombol>
          {turns.length >= maksGiliran && <p className="px-2 text-kecil text-teks-2">Satu dialog paling banyak {maksGiliran} giliran.</p>}
        </div>
      </div>
      <DaftarMasalah masalah={masalah} />
    </section>
  )
}

/** Mengatur nama dan suara pembicara. Perubahannya berlaku untuk semua gilirannya. */
export function AturPembicara({ dialog, suara, simpan, tutup }: { dialog: IsiDialog; suara: Suara[] | null | undefined; simpan: (d: IsiDialog) => void; tutup: () => void }) {
  const [daftar, setDaftar] = useState(() => dialog.speakers.map((s, asal) => ({ nama: s.name, voice: s.voice, asal })))
  const [diperiksa, setDiperiksa] = useState(false)
  const nama = daftar.map((d) => d.nama.trim())
  const galat = nama.map((n, i) => (!n ? 'Isi namanya.' : nama.indexOf(n) !== i ? 'Nama ini sudah dipakai pembicara lain.' : ''))

  const kirim = (e: FormEvent) => {
    e.preventDefault()
    setDiperiksa(true)
    if (galat.some(Boolean)) return
    simpan({ speakers: nama.map((name, i) => ({ name, voice: daftar[i].voice })), turns: dialog.turns.map((g) => ({ ...g, speaker: daftar.findIndex((d) => d.asal === g.speaker) })) })
    tutup()
  }
  return (
    <Dialog judul="Pembicara" tutup={tutup}>
      <p className="mb-4 text-teks-2">Nama hanya tampil di sini dan tidak ikut dibacakan. Mengganti suara membuat audio gilirannya perlu dibuat ulang.</p>
      <form onSubmit={kirim} noValidate>
        <ul>
          {daftar.map((d, i) => {
            const dipakai = dialog.turns.filter((g) => g.speaker === d.asal).length
            return (
              <li key={d.asal} className="mb-4 flex flex-wrap items-start gap-x-2 gap-y-1">
                <Isian
                  label={`Pembicara ${i + 1}`}
                  value={d.nama}
                  maxLength={40}
                  autoComplete="off"
                  onChange={(e) => setDaftar(daftar.map((x) => (x === d ? { ...x, nama: e.target.value } : x)))}
                  galat={diperiksa ? galat[i] : ''}
                  className="flex-1"
                />
                {dipakai > 0 ? (
                  <span className="mt-6.5 flex min-h-11 w-20 items-center text-kecil text-teks-2 lebar:min-h-9">{dipakai} giliran</span>
                ) : (
                  <Tombol onClick={() => setDaftar(daftar.filter((x) => x !== d))} disabled={daftar.length === 1} aria-label={`Hapus pembicara ${i + 1}`} className="mt-6.5 w-20 px-2!">
                    Hapus
                  </Tombol>
                )}
                <PilihSuara
                  label={`Suara ${d.nama || `pembicara ${i + 1}`}`}
                  nilai={d.voice ?? ''}
                  ubah={(voice) => setDaftar(daftar.map((x) => (x === d ? { ...x, voice } : x)))}
                  daftar={suara}
                  className="basis-full justify-start! bg-latar"
                />
              </li>
            )
          })}
        </ul>
        {daftar.length < maksPembicara && (
          <Tombol onClick={() => setDaftar([...daftar, { nama: `Pembicara ${daftar.length + 1}`, voice: undefined, asal: Math.max(...daftar.map((d) => d.asal), dialog.speakers.length - 1) + 1 }])} garis className="px-3.5!">
            <Plus className="size-4" aria-hidden />
            Tambah pembicara
          </Tombol>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Tombol onClick={tutup}>Batal</Tombol>
          <Tombol utama type="submit">
            Simpan
          </Tombol>
        </div>
      </form>
    </Dialog>
  )
}
