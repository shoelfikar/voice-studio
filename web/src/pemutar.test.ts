import { expect, test } from 'vitest'
import { alasanUnduh, teksBaca, type Bagian, type Naskah } from './naskah'
import { batang, cocokkan, jam, kataAktif, susunan, susunPita, titikDi, titikPita, type Kata } from './pemutar'

const words = (...teks: string[]): Kata[] => teks.map((text, i) => ({ text, start: i, end: i + 0.5 }))
const waktu = (teks: string, w: Kata[] | null) => cocokkan(teksBaca(teks), w).map((t) => [t.teks, t.mulai])

test.each<[string, string, Kata[] | null, (number | undefined)[]]>([
  ['tag dan tanda baca', '[ceria] Selamat <slow>pagi,</slow> "semua"!', words('Selamat', 'pagi', 'semua'), [0, 1, 2]],
  ['kata yang tidak cocok dilewati', 'Ada 10 kapal pulang', words('Ada', 'sepuluh', 'kapal', 'pulang'), [0, undefined, 2, 3]],
  ['kata hubung dipecah layanan', 'Ayah-ibu pulang', words('Ayah', 'ibu', 'pulang'), [0, 2]],
  ['angka digabung layanan', '1 000 kapal', words('1000', 'kapal'), [0, undefined, 1]],
  ['kata pendek tidak cocok di tengah kata lain', '10 adik di kota', words('sepuluh', 'di', 'kota'), [undefined, undefined, 1, 2]],
  ['kata berulang', 'di sana di sini', words('di', 'sana', 'di', 'sini'), [0, 1, 2, 3]],
  ['kata asing tidak melompat jauh', `satu ${'panjang '.repeat(12)}tiga dua`, words('satu', 'tiga', 'panjang'), [0, 2, ...Array(13).fill(undefined)]],
  ['tanda baca berdiri sendiri', 'Ya — tentu', words('Ya', 'tentu'), [0, undefined, 1]],
  ['words kosong', 'Halo dunia', [], [undefined, undefined]],
  ['words tidak ada', 'Halo dunia', null, [undefined, undefined]],
  ['naskah kosong', '', words('a'), []],
])('cocokkan: %s', (_, teks, w, mulai) => expect(waktu(teks, w).map((x) => x[1])).toEqual(mulai))

test('token menyimpan teks tanpa tag beserta barisnya', () => {
  expect(cocokkan(teksBaca('[a]  Satu\n\n<soft>dua</soft>  tiga '), null).map((t) => t.teks + t.spasi).join('')).toBe('Satu\n\ndua tiga')
})

test('kata terakhir tetap menyala sampai kata berikutnya mulai', () => {
  const t = cocokkan('satu 2 tiga', [
    { text: 'satu', start: 0.4, end: 0.6 },
    { text: 'tiga', start: 2, end: 2.5 },
  ])
  expect([0, 0.4, 1.9, 2, 99].map((d) => kataAktif(t, d))).toEqual([-1, 0, 0, 2, 2])
})

const b = (id: string, ready: boolean, duration_ms: number, status: Bagian['status'] = ready ? 'selesai' : 'belum'): Bagian => ({ id, text: 'x'.repeat(100), speaker: '', status, error: '', audio: ready ? id : '', ready, versions: 1, duration_ms })
const bagian = [b('a', false, 0), b('b', true, 4000), b('c', false, 0, 'gagal'), b('d', true, 6000)]

test('waktu gabungan digeser per bagian dan melewati yang belum jadi', () => {
  const r = susunan(bagian)
  expect(r.map((x) => [x.id, x.nomor, x.awal])).toEqual([['b', 2, 0], ['d', 4, 4]])
  expect([-1, 0, 3.5, 4, 9, 99].map((t) => titikDi(r, t))).toEqual([
    { id: 'b', detik: 0 },
    { id: 'b', detik: 0 },
    { id: 'b', detik: 3.5 },
    { id: 'd', detik: 0 },
    { id: 'd', detik: 5 },
    { id: 'd', detik: 6 },
  ])
})

test('pita memenuhi lebarnya, dan titik di bagian yang belum jadi pindah ke berikutnya', () => {
  const p = susunPita(bagian, 300, 1)
  const akhir = p.at(-1)!
  expect(akhir.x + akhir.lebar).toBeCloseTo(300)
  expect(p[3].lebar / p[1].lebar).toBeCloseTo(1.5)
  const r = susunan(bagian)
  expect(titikPita(p, r, -5)).toEqual({ id: 'b', detik: 0 })
  expect(titikPita(p, r, p[1].x + p[1].lebar / 2)?.detik).toBeCloseTo(2)
  expect(titikPita(p, r, p[2].x + 1)).toEqual({ id: 'd', detik: 0 })
  expect(titikPita(p, r, 400)).toEqual({ id: 'd', detik: 6 })
  expect(titikPita(susunPita(bagian.slice(0, 3), 300, 1), r, 299)).toEqual({ id: 'b', detik: 0 })
  expect(titikPita(susunPita([bagian[0]], 300, 1), [], 10)).toBeUndefined()
  expect(susunPita(Array(200).fill(bagian[1]), 200, 1).every((x) => x.lebar > 0)).toBe(true)
})

test('batang memakai puncak tertinggi di potongannya', () => {
  expect(batang([10, 80, 30, 40], 2)).toEqual([0.8, 0.4])
  expect(batang([50, 100], 4)).toEqual([0.5, 0.5, 1, 1])
  expect(batang([], 2)).toEqual([0, 0])
})

test('jam', () => expect([0, 7.9, 65, 754].map(jam)).toEqual(['0:00', '0:07', '1:05', '12:34']))

test('alasan unduhan ditahan', () => {
  const n = (...segments: Bagian[]) => alasanUnduh({ segments } as Naskah)
  expect(n()).toBe('Naskah ini belum punya audio.')
  expect(n(b('a', true, 1), b('b', true, 1, 'gagal'))).toBe('') // versi lamanya masih cocok
  expect(n(b('a', true, 1), { ...b('b', false, 1, 'berubah'), audio: 'lama' })).toContain('Teks 1 bagian sudah berubah')
  expect(n(b('a', false, 1), b('b', false, 1, 'berubah'))).toContain('Masih ada 2 bagian yang belum jadi')
})
