import { afterEach, expect, test, vi } from 'vitest'
import { letak, namaBerkas, suntingan, teksUtuh, type Potongan, type Transkrip } from './transkrip'

const potongan = (status: Potongan['status'], text: string, mulai: number, lama: number): Potongan => ({ id: String(mulai), status, error: '', text, start_ms: mulai * 1000, duration_ms: lama * 1000 })
const transkrip = (...parts: Potongan[]): Transkrip => ({ id: 't', title: 'Rapat', language: 'id', created_at: '', text: 'Disunting.', parts })

test('letak potongan dalam menit', () => {
  const t = transkrip(potongan('selesai', '', 0, 297), potongan('gagal', '', 297, 306), potongan('gagal', '', 603, 20))
  expect(t.parts.map((p) => letak(t, p))).toEqual(['Menit 0–5', 'Menit 5–10', 'Menit 10–11'])
  const satu = transkrip(potongan('gagal', '', 0, 20))
  expect(letak(satu, satu.parts[0])).toBe('Rekaman ini')
})

test('teks yang belum lengkap menandai bagian yang kurang', () => {
  expect(teksUtuh(transkrip(potongan('selesai', 'Satu.', 0, 300), potongan('gagal', '', 300, 300), potongan('selesai', 'Tiga.', 600, 60)))).toBe('Satu.\n\n[Menit 5–10 belum ditranskripsi]\n\nTiga.')
  expect(teksUtuh(transkrip(potongan('selesai', 'Satu.', 0, 300)))).toBe('Disunting.')
})

test('nama berkas aman untuk sistem berkas', () => {
  expect(namaBerkas('Rapat 25/12: "akhir" tahun?')).toBe('Rapat 2512 akhir tahun.txt')
  expect(namaBerkas('...')).toBe('transkrip.txt')
})

afterEach(() => {
  vi.unstubAllGlobals()
  suntingan.kosongkan()
})

test('suntingan dikirim berurutan, dan yang gagal tetap tersimpan sebagai draf', async () => {
  const terkirim: string[] = []
  let gagal = true
  vi.stubGlobal('fetch', async (_: string, r: { body: string }) => {
    if (gagal) throw new Error('putus')
    terkirim.push(JSON.parse(r.body).text)
    await new Promise((f) => setTimeout(f, terkirim.length === 1 ? 20 : 0))
    return new Response('{}')
  })
  suntingan.taruh('t', 'a')
  await expect(suntingan.simpan('t')).rejects.toThrow('Tidak bisa terhubung ke server')
  expect(suntingan.ambil('t')).toBe('a')

  gagal = false
  const pertama = suntingan.simpan('t')
  await new Promise((f) => setTimeout(f, 5))
  suntingan.taruh('t', 'ab')
  await Promise.all([pertama, suntingan.simpan('t')])
  expect(terkirim).toEqual(['a', 'ab'])
  expect(suntingan.ambil('t')).toBeUndefined()
})
