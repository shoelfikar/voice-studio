import { useSyncExternalStore } from 'react'
import { api, pesan } from '../api'
import type { Transkrip } from '../transkrip'
import { baca, batasMenit, laju, potong } from './chunk'
import { bukaMikrofon, type Mikrofon } from './mikrofon'

/** Rekaman yang belum dikirim. Disimpan di luar komponen, supaya tidak hilang saat berpindah halaman. */
export type Rekaman =
  | { jenis: 'kosong'; galat?: string }
  | { jenis: 'meminta' | 'menyiapkan' }
  | ({ jenis: 'merekam' } & Mikrofon)
  | { jenis: 'siap' | 'mengirim'; judul: string; detik: number; potongan: Blob[]; galat?: string }

let kini: Rekaman = { jenis: 'kosong' }
let giliran = 0 // naik saat dibatalkan, supaya pekerjaan yang masih berjalan tidak menimpa keadaan baru
const pendengar = new Set<() => void>()

const tahan = (e: BeforeUnloadEvent) => e.preventDefault()
function pasang(r: Rekaman) {
  kini = r
  if (r.jenis === 'kosong') removeEventListener('beforeunload', tahan)
  else addEventListener('beforeunload', tahan)
  pendengar.forEach((f) => f())
}

export const useRekaman = () =>
  useSyncExternalStore(
    (f) => {
      pendengar.add(f)
      return () => pendengar.delete(f)
    },
    () => kini,
  )

export function kosongkanRekaman() {
  giliran++
  const lama = kini
  if (lama.jenis === 'kosong' && !lama.galat) return
  pasang({ jenis: 'kosong' })
  if (lama.jenis === 'merekam') lama.hentikan()
}

async function siapkan(berkas: Blob, judul: string, pangkas: boolean, milikku: number) {
  pasang({ jenis: 'menyiapkan' })
  await new Promise((f) => setTimeout(f, 50)) // supaya "Menyiapkan…" sempat tampil sebelum hitungannya
  if (milikku !== giliran) return
  try {
    const pcm = await baca(berkas, pangkas)
    if (milikku === giliran) pasang({ jenis: 'siap', judul, detik: pcm.length / laju, potongan: potong(pcm) })
  } catch (e) {
    if (milikku === giliran) pasang({ jenis: 'kosong', galat: pesan(e) })
  }
}

export const unggah = (berkas: File) => siapkan(berkas, berkas.name.replace(/\.\w+$/, ''), false, ++giliran)

export async function rekam() {
  const milikku = ++giliran
  pasang({ jenis: 'meminta' })
  let mik: Mikrofon
  try {
    mik = await bukaMikrofon(batasMenit * 60)
  } catch (e) {
    if (milikku === giliran) pasang({ jenis: 'kosong', galat: pesan(e) })
    return
  }
  if (milikku !== giliran) return mik.hentikan()
  const kapan = new Date().toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  pasang({ jenis: 'merekam', ...mik })
  const isi = await mik.hasil
  if (milikku === giliran) siapkan(isi, `Rekaman ${kapan}`, true, milikku)
}

/** Mengirim rekaman yang siap. `request` potongan pertama dikerjakan sekarang, sisanya ditahan. */
export async function kirim(bahasa: string, request: number): Promise<Transkrip | undefined> {
  if (kini.jenis !== 'siap') return
  const milikku = ++giliran
  const { judul, detik, potongan } = kini
  pasang({ jenis: 'mengirim', judul, detik, potongan })
  const isi = new FormData()
  isi.append('title', judul)
  isi.append('language', bahasa)
  isi.append('requests', String(request))
  potongan.forEach((p) => isi.append('part', p, 'rekaman.wav'))
  try {
    const t = await api<Transkrip>('POST', '/transcripts', isi)
    if (milikku === giliran) pasang({ jenis: 'kosong' })
    return t
  } catch (e) {
    if (milikku === giliran) pasang({ jenis: 'siap', judul, detik, potongan, galat: pesan(e) })
  }
}
