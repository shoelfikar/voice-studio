/** Laju sampel yang dikirim ke server; harus sama dengan uploadRate di internal/web/transcripts.go. */
export const laju = 16_000
export const batasMenit = 30

const jarak = 300 * laju // satu potongan sekitar 5 menit, jadi satu request
const tepi = 5 * laju // titik potong boleh bergeser sejauh ini demi jeda bicara
const petak = laju / 20 // 50 ms
const lebarJeda = 6 // petak

/** Titik potong di sekitar tiap 5 menit, di tengah 300 ms yang paling sunyi. Sisa sampai 10 detik ikut potongan terakhir. */
export function titikPotong(pcm: Float32Array): number[] {
  const titik: number[] = []
  for (let tanda = jarak; pcm.length - tanda > 2 * tepi; tanda += jarak) {
    const awal = tanda - tepi
    const energi = Array.from({ length: (2 * tepi) / petak }, (_, i) => {
      let e = 0
      for (let j = awal + i * petak, akhir = j + petak; j < akhir; j++) e += pcm[j] * pcm[j]
      return e
    })
    let terbaik = 0
    let terkecil = Infinity
    const jauh = (i: number) => Math.abs(i + lebarJeda / 2 - energi.length / 2)
    for (let i = 0; i + lebarJeda <= energi.length; i++) {
      const e = energi.slice(i, i + lebarJeda).reduce((a, b) => a + b)
      if (e < terkecil || (e === terkecil && jauh(i) < jauh(terbaik))) {
        terkecil = e
        terbaik = i
      }
    }
    titik.push(awal + (terbaik + lebarJeda / 2) * petak)
  }
  return titik
}

/** Memotong rekaman menjadi beberapa WAV 16-bit mono. Tidak ada sampel yang hilang atau terulang. */
export function potong(pcm: Float32Array): Blob[] {
  const batas = [0, ...titikPotong(pcm), pcm.length]
  return batas.slice(1).map((akhir, i) => wav(pcm.subarray(batas[i], akhir), laju))
}

export function wav(pcm: Float32Array, laju: number): Blob {
  const n = pcm.length * 2
  const b = new DataView(new ArrayBuffer(44 + n))
  const teks = (di: number, s: string) => [...s].forEach((c, i) => b.setUint8(di + i, c.charCodeAt(0)))
  teks(0, 'RIFF')
  b.setUint32(4, 36 + n, true)
  teks(8, 'WAVEfmt ')
  b.setUint32(16, 16, true)
  b.setUint16(20, 1, true) // PCM
  b.setUint16(22, 1, true) // mono
  b.setUint32(24, laju, true)
  b.setUint32(28, laju * 2, true)
  b.setUint16(32, 2, true)
  b.setUint16(34, 16, true)
  teks(36, 'data')
  b.setUint32(40, n, true)
  for (let i = 0; i < pcm.length; i++) {
    const x = Math.max(-1, Math.min(1, pcm[i]))
    b.setInt16(44 + i * 2, Math.round(x * 0x7fff), true)
  }
  return new Blob([b], { type: 'audio/wav' })
}

/** `batas` dalam detik; `panjang` adalah pesan untuk rekaman yang melewatinya. */
export type Aturan = { laju: number; batas: number; panjang: (detik: number) => string }
const aturanTranskripsi: Aturan = { laju, batas: batasMenit * 60, panjang: (d) => `Rekamannya ${Math.ceil(d / 60)} menit. Batasnya ${batasMenit} menit, jadi potong dulu.` }

/** Lama berkas dari metadatanya, atau NaN bila tidak tertulis, seperti pada hasil rekam browser. */
const lamaBerkas = (berkas: Blob) =>
  new Promise<number>((jadi) => {
    const a = new Audio()
    const alamat = URL.createObjectURL(berkas)
    const selesai = () => {
      URL.revokeObjectURL(alamat)
      jadi(Number.isFinite(a.duration) ? a.duration : NaN)
    }
    a.onloadedmetadata = selesai
    a.onerror = selesai
    a.preload = 'metadata'
    a.src = alamat
  })

/** Mengubah berkas apa pun yang dikenali browser menjadi mono. `pangkas` membuang kelebihannya alih-alih menolak. */
export async function baca(berkas: Blob, pangkas = false, { laju, batas, panjang }: Aturan = aturanTranskripsi): Promise<Float32Array> {
  // Berkas berjam-jam ditolak sebelum dibuka, karena hasil bukaannya bisa menghabiskan memori.
  const lama = await lamaBerkas(berkas)
  if (!pangkas && lama >= batas + 1) throw new Error(panjang(lama))
  let a: AudioBuffer
  try {
    const isi = await berkas.arrayBuffer()
    a = await new OfflineAudioContext(1, 1, laju).decodeAudioData(isi) // sekaligus mengubah lajunya
  } catch (e) {
    if (e instanceof DOMException && e.name === 'EncodingError') throw new Error('Berkas ini tidak bisa dibaca. Coba MP3, WAV, atau M4A.')
    throw new Error('Perangkat ini tidak sanggup memproses rekaman sepanjang itu. Potong rekamannya, lalu coba lagi.')
  }
  if (!pangkas && a.length >= (batas + 1) * laju) throw new Error(panjang(a.duration))
  const pcm = a.getChannelData(0).subarray(0, pangkas ? batas * laju : undefined)
  for (let k = 1; k < a.numberOfChannels; k++) {
    const lain = a.getChannelData(k)
    for (let i = 0; i < pcm.length; i++) pcm[i] += lain[i]
  }
  let puncak = 0
  for (let i = 0; i < pcm.length; i++) {
    pcm[i] /= a.numberOfChannels
    puncak = Math.max(puncak, Math.abs(pcm[i]))
  }
  // Rekaman tanpa suara tetap memakai request, jadi ditolak di sini.
  if (puncak < 0.005) throw new Error('Tidak ada suara di rekaman ini. Periksa mikrofon atau berkasnya, lalu coba lagi.')
  return pcm
}
