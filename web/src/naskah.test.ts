import { expect, test } from 'vitest'
import { bungkus, jamReset, perluDibuat, sisip, sorotan, tanpaTag, teksTahan, type Bagian, type Naskah, type Suntingan } from './naskah'

const pakai = (teks: string, s: Suntingan) => {
  const hasil = teks.slice(0, s.dari) + s.ganti + teks.slice(s.sampai)
  return hasil.slice(0, s.pilih[0]) + '⟦' + hasil.slice(...s.pilih) + '⟧' + hasil.slice(s.pilih[1])
}

test.each([
  ['Halo dunia', 5, 10, 'Halo <slow>⟦dunia⟧</slow>'],
  ['Halo dunia lagi', 4, 11, 'Halo <slow>⟦dunia⟧</slow> lagi'],
  ['Halo ', 5, 5, 'Halo <slow>⟦⟧</slow>'],
  ['😀 dunia', 3, 8, '😀 <slow>⟦dunia⟧</slow>'],
  ['a   b', 1, 4, 'a   <slow>⟦⟧</slow>b'],
])('bungkus %j dari %d sampai %d', (teks, awal, akhir, hasil) => expect(pakai(teks, bungkus(teks, awal, akhir, 'slow'))).toBe(hasil))

test.each([
  ['', 0, '[sedih] ⟦⟧'],
  ['Halo dunia', 5, 'Halo [sedih] ⟦⟧dunia'],
  ['Halo dunia', 4, 'Halo [sedih]⟦⟧ dunia'],
  ['Halo', 4, 'Halo [sedih] ⟦⟧'],
])('sisip di %j posisi %d', (teks, awal, hasil) => expect(pakai(teks, sisip(teks, awal, 'sedih'))).toBe(hasil))

test('sorotan menandai tag dan kesalahan tanpa mengubah naskah', () => {
  const teks = '[ceria] Halo <slow>du😀nia</slow> <b> <slow>lagi'
  const p = sorotan(teks, [{ start: 38, end: 44 }])
  expect(p.map((x) => x.teks).join('')).toBe(teks)
  expect(p.filter((x) => x.tag).map((x) => x.teks)).toEqual(['[ceria]', '<slow>', '</slow>', '<slow>'])
  expect(p.filter((x) => x.salah).map((x) => x.teks)).toEqual(['<slow>'])
  expect(sorotan('', [])).toEqual([])
  // Penanda lama yang melewati ujung naskah setelah teksnya dihapus.
  expect(sorotan('ab', [{ start: 1, end: 9 }]).map((x) => x.teks).join('')).toBe('ab')
})

test('tanpaTag', () => expect(tanpaTag('[ceria]  <slow>Halo</slow>\n\ndunia <b>')).toBe('Halo dunia <b>'))

test('tombol utama menghitung semua bagian yang belum jadi', () => {
  const b = (status: Bagian['status']) => ({ id: status, status }) as Bagian
  const n = { segments: ['selesai', 'belum', 'berubah', 'antre', 'dibuat', 'gagal', 'tertahan'].map((s) => b(s as Bagian['status'])) } as Naskah
  expect(perluDibuat(n).map((x) => x.status)).toEqual(['belum', 'berubah', 'gagal', 'tertahan'])
})

test('jam reset memakai zona waktu browser', () => {
  const kini = new Date('2026-12-24T23:59:00Z')
  expect(jamReset(kini)).toBe(new Date('2026-12-25T00:00:00Z').toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }))
  if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Jakarta') expect(jamReset(kini)).toBe('07.00')
})

test('jatah pribadi habis menang atas alasan lain', () => {
  expect(teksTahan('kuota_akun', 0)).toContain('Jatahmu')
  expect(teksTahan('kuota_akun', 3)).toContain('Kuota tim')
  expect(teksTahan('jatah_pribadi', 3)).toContain('Tekan Lanjutkan')
})
