import { tanpaTag, type Bagian } from './naskah'

export type Kata = { text: string; start: number; end: number }
/** Data satu versi audio selain audionya. words null berarti waktu tiap kata tidak tersedia; peaks dalam persen. */
export type Rincian = { words: Kata[] | null; peaks: number[] }

/** Satu kata di naskah beserta spasi sesudahnya. mulai kosong bila kata itu tidak ada di words. */
export type Token = { teks: string; spasi: string; mulai?: number }

const huruf = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const jauh = 60 // huruf yang boleh dilewati saat mencari kata berikutnya

/** Memasangkan words dengan kata di naskah lewat hurufnya, karena words tidak memuat tanda baca dan tag. */
export function cocokkan(teks: string, words: Kata[] | null): Token[] {
  const token: Token[] = [...teks.matchAll(/(\S+)(\s*)/g)].map((m) => ({ teks: m[1], spasi: m[2] }))
  const milik: number[] = [] // indeks token untuk tiap huruf di semua
  const semua = token
    .map((t, i) => {
      const h = huruf(t.teks)
      for (let k = 0; k < h.length; k++) milik.push(i)
      return h
    })
    .join('')
  let pos = 0
  for (const w of words ?? []) {
    const h = huruf(w.text)
    if (!h) continue
    let k = semua.indexOf(h, pos)
    while (k > pos && milik[k - 1] === milik[k]) k = semua.indexOf(h, k + 1) // hanya di awal kata
    if (k < 0 || k - pos > jauh) continue
    token[milik[k]].mulai ??= w.start
    pos = k + h.length
  }
  return token
}

/** Indeks kata yang sedang dibacakan, atau -1. Di sela antarkata, kata terakhir tetap menyala. */
export function kataAktif(token: Token[], detik: number) {
  return token.findLastIndex((t) => t.mulai !== undefined && t.mulai <= detik)
}

export const jam = (detik: number) => `${Math.floor(detik / 60)}:${String(Math.floor(detik) % 60).padStart(2, '0')}`

/** Bagian yang bisa diputar, dengan titik mulainya bila semuanya disambung. */
export function susunan(bagian: Bagian[]) {
  let awal = 0
  return bagian
    .map((b, i) => ({ id: b.id, nomor: i + 1, audio: b.audio, detik: b.duration_ms / 1000, ready: b.ready }))
    .filter((b) => b.ready)
    .map(({ ready: _, ...b }) => {
      awal += b.detik
      return { ...b, awal: awal - b.detik }
    })
}
export type Ruas = ReturnType<typeof susunan>[number]
export type Titik = { id: string; detik: number }

/** Titik pada waktu gabungan, dijepit di awal dan akhir. */
export function titikDi(ruas: Ruas[], detik: number): Titik {
  const r = ruas.findLast((r) => r.awal <= detik) ?? ruas[0]
  return { id: r.id, detik: Math.max(0, Math.min(detik - r.awal, r.detik)) }
}

export type Petak = { id: string; status: Bagian['status']; audio: string; ready: boolean; x: number; lebar: number }

/** Membagi lebar pita. Bagian yang belum punya audio diperkirakan dari jumlah hurufnya (E7). */
export function susunPita(bagian: Bagian[], lebar: number, speed: number): Petak[] {
  const bobot = bagian.map((b) => (b.ready ? b.duration_ms : (tanpaTag(b.text).length * 72) / speed) || 1)
  const total = bobot.reduce((a, b) => a + b, 0)
  const rata = lebar / bagian.length
  const sela = rata > 16 ? 4 : rata > 6 ? 2 : 0
  const isi = lebar - sela * (bagian.length - 1)
  let x = 0
  return bagian.map((b, i) => {
    const p = { id: b.id, status: b.status, audio: b.audio, ready: b.ready, x, lebar: (bobot[i] / total) * isi }
    x += p.lebar + sela
    return p
  })
}

/** Titik yang ditunjuk di pita. Bagian yang belum jadi dilewati ke bagian berikutnya. */
export function titikPita(petak: Petak[], ruas: Ruas[], x: number): Titik | undefined {
  const i = Math.max(0, petak.findLastIndex((p) => p.x <= x))
  const p = petak[i]
  const kena = ruas.find((r) => r.id === p?.id)
  if (kena) return { id: p.id, detik: kena.detik * Math.max(0, Math.min(1, (x - p.x) / p.lebar)) }
  const lain = petak.slice(i).find((q) => q.ready) ?? petak.slice(0, i).findLast((q) => q.ready)
  return lain && { id: lain.id, detik: 0 }
}

/** Tinggi batang gelombang (0 sampai 1) untuk n batang. */
export function batang(peaks: number[], n: number) {
  return Array.from({ length: n }, (_, k) => {
    const dari = Math.floor((k * peaks.length) / n)
    const sampai = Math.max(dari + 1, Math.floor(((k + 1) * peaks.length) / n))
    return Math.max(0, ...peaks.slice(dari, sampai)) / 100
  })
}
