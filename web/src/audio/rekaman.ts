import { useSyncExternalStore } from 'react'
import { api, pesan } from '../api'
import type { Transkrip } from '../transkrip'
import { baca, batasMenit, laju, potong } from './chunk'

/** Rekaman yang belum dikirim. Disimpan di luar komponen, supaya tidak hilang saat berpindah halaman. */
export type Rekaman =
  | { jenis: 'kosong'; galat?: string }
  | { jenis: 'meminta' | 'menyiapkan' }
  | { jenis: 'merekam'; sejak: number; level: () => number; hentikan: () => void }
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

/** Alasan tombol Rekam tidak bisa dipakai, atau kosong. */
export const alasanRekam = () => (navigator.mediaDevices ? '' : 'Rekam hanya bisa lewat HTTPS. Kamu tetap bisa mengunggah rekaman.')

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
  let aliran: MediaStream
  try {
    aliran = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch (e) {
    const ditolak = e instanceof DOMException && e.name === 'NotAllowedError'
    if (milikku === giliran)
      pasang({ jenis: 'kosong', galat: ditolak ? 'Browser memblokir mikrofon. Izinkan lewat pengaturan situs, atau unggah rekaman.' : 'Mikrofon tidak ditemukan. Sambungkan mikrofon, atau unggah rekaman.' })
    return
  }
  const lepas = () => aliran.getTracks().forEach((t) => t.stop())
  if (milikku !== giliran) return lepas()

  const konteks = new AudioContext()
  const ukur = konteks.createAnalyser()
  ukur.fftSize = 8192 // lebih panjang dari jeda antarbacaan, supaya tidak ada suara yang terlewat
  const data = new Float32Array(ukur.fftSize)
  konteks.createMediaStreamSource(aliran).connect(ukur)

  const isi: Blob[] = []
  const perekam = new MediaRecorder(aliran)
  const awal = new Date()
  const habis = setTimeout(() => hentikan(), batasMenit * 60_000)
  const hentikan = () => perekam.state !== 'inactive' && perekam.stop()
  perekam.ondataavailable = (e) => isi.push(e.data)
  // Juga terpanggil bila mikrofonnya dicabut.
  perekam.onstop = () => {
    clearTimeout(habis)
    lepas()
    konteks.close()
    if (milikku !== giliran) return
    const kapan = awal.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    siapkan(new Blob(isi, { type: perekam.mimeType }), `Rekaman ${kapan}`, true, milikku)
  }
  perekam.start()
  pasang({
    jenis: 'merekam',
    sejak: performance.now(),
    hentikan,
    level: () => {
      ukur.getFloatTimeDomainData(data)
      return Math.sqrt(data.reduce((a, x) => Math.max(a, Math.abs(x)), 0))
    },
  })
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
