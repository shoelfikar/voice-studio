import { baca, wav, type Aturan } from './chunk'

/** Batas contoh suara dalam detik. Sama dengan internal/web/clones.go, begitu juga lajunya. */
export const batasContoh = { min: 10, maks: 60 }
const aturan: Aturan = { laju: 44_100, batas: batasContoh.maks, panjang: (d) => `Rekamannya ${Math.floor(d)} detik. Potong sampai maksimal ${batasContoh.maks} detik.` }

/** Bunyi pernyataan ini disimpan server bersama suaranya, dan harus sama persis dengan miliknya. */
export const pernyataanIzin = 'Pemilik suara ini mengizinkan suaranya ditiru di aplikasi ini.'

export function jadikanContoh(pcm: Float32Array) {
  const isi = pcm.subarray(0, aturan.batas * aturan.laju)
  const detik = isi.length / aturan.laju
  if (detik < batasContoh.min) throw new Error(`Rekamannya ${Math.floor(detik)} detik. Butuh minimal ${batasContoh.min} detik.`)
  return { wav: wav(isi, aturan.laju), detik }
}

export const siapkanContoh = async (berkas: Blob, pangkas = false) => jadikanContoh(await baca(berkas, pangkas, aturan))
