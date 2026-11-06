import { api } from './api'
import { jamReset } from './naskah'
import { buatDaftar } from './pustaka'

export type StatusPotongan = 'antre' | 'dibuat' | 'selesai' | 'gagal' | 'tertahan'
export type Potongan = { id: string; status: StatusPotongan; error: string; text: string; start_ms: number; duration_ms: number }
/** text adalah hasil suntingan, atau gabungan potongan yang sudah selesai. */
export type Transkrip = { id: string; title: string; language: string; created_at: string; text: string; parts: Potongan[] }
/** active adalah jumlah potongan yang masih dikerjakan. */
export type InfoTranskrip = Pick<Transkrip, 'id' | 'title' | 'created_at'> & { part_count: number; done_count: number; active: number }

export const berjalan = (p: Potongan) => p.status === 'antre' || p.status === 'dibuat'
export const perluLanjut = (t: Transkrip) => t.parts.filter((p) => p.status === 'gagal' || p.status === 'tertahan')

export const ringkas = (t: Transkrip): InfoTranskrip => ({
  id: t.id,
  title: t.title,
  created_at: t.created_at,
  part_count: t.parts.length,
  done_count: t.parts.filter((p) => p.status === 'selesai').length,
  active: t.parts.filter(berjalan).length,
})

export const daftarTranskrip = buatDaftar<InfoTranskrip>('/transcripts')

/** "Menit 10–12", atau "Rekaman ini" bila hanya satu potongan. */
export function letak(t: Transkrip, p: Potongan) {
  if (t.parts.length === 1) return 'Rekaman ini'
  const menit = (ms: number) => Math.round(ms / 60_000)
  const mulai = menit(p.start_ms)
  return `Menit ${mulai}–${Math.max(mulai + 1, menit(p.start_ms + p.duration_ms))}`
}

/** Teks untuk disalin dan diunduh. Potongan yang belum jadi ditandai, supaya kekurangannya tidak luput. */
export const teksUtuh = (t: Transkrip) =>
  t.parts.every((p) => p.status === 'selesai')
    ? t.text
    : t.parts.map((p) => (p.status === 'selesai' ? p.text : `[${letak(t, p)} belum ditranskripsi]`)).filter(Boolean).join('\n\n')

export const namaBerkas = (judul: string) => `${judul.replace(/[/\\:*?"<>|\p{Cc}]/gu, '').replace(/^[ .]+|[ .]+$/g, '') || 'transkrip'}.txt`

export const teksHapus = (judul: string) => `Hapus transkrip "${judul}"? Teks dan rekamannya ikut terhapus dan tidak bisa dikembalikan.`

export const alasanGagal: Record<string, string> = {
  layanan: 'Fish Audio tidak bisa memprosesnya.',
  tanpa_jawaban: 'Tidak ada jawaban setelah 2 menit.',
  tak_terhubung: 'Server tidak bisa menghubungi OpenRouter.',
  aplikasi_berhenti: 'Aplikasi berhenti saat mengerjakannya.',
}

export const teksKurang = (butuh: number, sisa: number) =>
  `Butuh ${butuh} request, sisa jatahmu ${sisa}. ${sisa ? 'Sisanya' : 'Rekamannya'} disimpan, dan bisa kamu lanjutkan setelah pukul ${jamReset()}.`

// Suntingan yang belum sampai ke server, per transkrip.
const draf = new Map<string, string>()
let urut: Promise<unknown> = Promise.resolve()

export const suntingan = {
  ambil: (id: string) => draf.get(id),
  taruh: (id: string, teks: string) => draf.set(id, teks),
  buang: (id: string) => draf.delete(id),
  kosongkan: () => draf.clear(),
  /** Mengirim suntingan terakhir. Satu per satu, supaya yang lama tidak menimpa yang baru. */
  simpan(id: string): Promise<void> {
    const kirim = async () => {
      const text = draf.get(id)
      if (text === undefined) return
      await api('PATCH', `/transcripts/${id}`, { text })
      if (draf.get(id) === text) draf.delete(id)
    }
    const hasil = urut.then(kirim)
    urut = hasil.catch(() => {})
    return hasil
  },
  /** Selesai setelah semua kiriman yang sudah diminta dijawab. */
  tenang: () => urut,
}
