import { expect, test } from 'vitest'
import { laju, potong, titikPotong } from './chunk'

/** Suara tetap sepanjang `detik`, dengan jeda sunyi 0,6 detik yang dimulai pada detik-detik yang disebut. */
function rekaman(detik: number, jeda: number[] = []) {
  const pcm = new Float32Array(detik * laju)
  for (let i = 0; i < pcm.length; i++) pcm[i] = i % 2 ? 0.4 : -0.4
  for (const j of jeda) pcm.fill(0.001, j * laju, (j + 0.6) * laju)
  return pcm
}
const detik = (titik: number[]) => titik.map((t) => t / laju)

test('titik potong jatuh di tengah jeda bicara di sekitar tiap 5 menit', () => {
  const [a, b, ...sisa] = detik(titikPotong(rekaman(720, [150, 297.2, 306, 603.5])))
  expect(a).toBeGreaterThanOrEqual(297.3)
  expect(a).toBeLessThanOrEqual(297.7)
  expect(b).toBeGreaterThanOrEqual(603.6)
  expect(b).toBeLessThanOrEqual(604)
  expect(sisa).toEqual([])
})

test('tanpa jeda, titik potong tepat di 5 menit', () => {
  expect(detik(titikPotong(rekaman(700)))).toEqual([300, 600])
})

test('sisa sampai 10 detik tidak menjadi request sendiri', () => {
  expect(titikPotong(rekaman(300))).toHaveLength(0)
  expect(titikPotong(rekaman(310))).toHaveLength(0)
  expect(titikPotong(rekaman(311))).toHaveLength(1)
  expect(titikPotong(new Float32Array(1800 * laju))).toHaveLength(5)
})

test('jumlah dan isi sampel sama sebelum dan sesudah dipotong', async () => {
  const pcm = rekaman(640, [298, 601])
  pcm.forEach((_, i) => (pcm[i] = ((i % 2001) - 1000) / 1000))
  pcm[5] = 1.7 // sampel di luar rentang dibatasi, bukan berputar menjadi negatif
  const wav = await Promise.all(potong(pcm).map((b) => b.arrayBuffer()))
  expect(wav).toHaveLength(3)
  const isi = wav.flatMap((b) => {
    const v = new DataView(b)
    expect(v.getUint32(40, true)).toBe(b.byteLength - 44)
    return [new Int16Array(b.slice(44))]
  })
  expect(isi.reduce((n, x) => n + x.length, 0)).toBe(pcm.length)
  let i = 0
  let beda = 0
  for (const x of isi) for (const s of x) if (Math.abs(s / 0x7fff - Math.min(1, pcm[i++])) > 0.0001) beda++
  expect(beda).toBe(0)
})
