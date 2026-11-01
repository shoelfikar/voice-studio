import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const css = readFileSync(new URL('./tema.css', import.meta.url), 'utf8')
const [awal, sisa] = css.split('@media (prefers-color-scheme: dark)')
const token = (s: string) => Object.fromEntries([...s.matchAll(/--color-([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]))
const terang = token(awal)
const gelap = token(sisa)

const terangRelatif = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const kontras = (a: string, b: string) => {
  const [x, y] = [terangRelatif(a), terangRelatif(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

const permukaan = ['latar', 'panel', 'angkat']
const pasangan: [string, string, number][] = [
  ...['teks', 'teks-2', 'aksen', 'selesai', 'gagal', 'tahan'].flatMap((d) => permukaan.map((l): [string, string, number] => [d, l, 4.5])),
  ...permukaan.map((l): [string, string, number] => ['batas', l, 3]),
  ['aksen', 'aksen-lembut', 4.5],
  ['teks', 'aksen-lembut', 4.5],
  ['teks-2', 'aksen-lembut', 4.5],
  ['selesai', 'aksen-lembut', 4.5],
  ['tahan', 'aksen-lembut', 4.5],
  ['batas', 'aksen-lembut', 3],
  ['teks-2', 'gagal-latar', 4.5],
  ['di-aksen', 'aksen', 4.5],
  ['teks', 'cue-latar', 4.5],
  ['cue', 'cue-latar', 4.5],
  ['cue', 'panel', 4.5],
  ...[1, 2, 3, 4].flatMap((i): [string, string, number][] => [[`suara-${i}`, 'panel', 4.5], [`suara-${i}`, 'latar', 4.5], ['di-suara', `suara-${i}`, 4.5]]),
  ['gagal', 'gagal-latar', 4.5],
  ['teks', 'gagal-latar', 4.5],
  ['di-gagal', 'gagal', 4.5],
  ['tahan', 'tahan-latar', 4.5],
  ['teks', 'tahan-latar', 4.5],
]

test('kedua tema mendefinisikan token warna yang sama', () => {
  expect(Object.keys(gelap).sort()).toEqual(Object.keys(terang).sort())
})

for (const [nama, tema] of Object.entries({ terang, gelap }))
  test.each(pasangan)(`tema ${nama}: %s di %s minimal %d:1`, (depan, latar, minimal) => {
    expect(kontras(tema[depan], tema[latar])).toBeGreaterThanOrEqual(minimal)
  })

test('warna dasar dan aksen adalah abu netral', () => {
  for (const tema of [terang, gelap])
    for (const n of ['latar', 'panel', 'angkat', 'garis', 'batas', 'teks', 'teks-2', 'aksen', 'aksen-lembut', 'di-aksen']) expect(tema[n], n).toMatch(/^#(..)\1\1$/i)
})
