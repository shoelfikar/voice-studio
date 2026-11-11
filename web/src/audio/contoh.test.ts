import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { batasContoh, jadikanContoh, pernyataanIzin } from './contoh'

const detik = (n: number) => new Float32Array(Math.round(n * 44_100)).fill(0.5)

test('contoh suara ditulis sebagai WAV 44,1 kHz mono dan dipangkas di 60 detik', async () => {
  const c = jadikanContoh(detik(60.4))
  expect(c.detik).toBe(60)
  const b = new DataView(await c.wav.arrayBuffer())
  expect(b.byteLength).toBe(44 + 60 * 44_100 * 2)
  expect([b.getUint16(22, true), b.getUint32(24, true), b.getUint32(28, true), b.getUint32(40, true)]).toEqual([1, 44_100, 88_200, 60 * 44_100 * 2])
  expect(b.getInt16(44, true)).toBe(Math.round(0.5 * 0x7fff))
})

test('contoh di bawah 10 detik ditolak, dan lamanya tidak dibulatkan ke atas', () => {
  expect(() => jadikanContoh(detik(9.9))).toThrow('Rekamannya 9 detik. Butuh minimal 10 detik.')
  expect(jadikanContoh(detik(10)).detik).toBe(10)
})

test('bunyi izin dan batas durasi sama dengan server', () => {
  const server = readFileSync('../internal/web/clones.go', 'utf8')
  expect(server).toContain(`consent = "${pernyataanIzin}"`)
  expect(server).toMatch(new RegExp(`minSample +=? *= ${batasContoh.min} \\* time.Second`))
  expect(server).toMatch(new RegExp(`maxSample +=? *= ${batasContoh.maks} \\* time.Second`))
})
