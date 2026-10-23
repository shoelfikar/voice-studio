import { expect, test, type Page } from '@playwright/test'
import type { Naskah } from '../src/naskah'
import { akun, bagian, galat, masuk, naskah, studio, tiru } from './tiru'

/** Server tiruan yang menyimpan naskah: satu paragraf menjadi satu bagian. */
async function server(page: Page, awal: string) {
  const s = { n: naskah([]), kirim: [] as string[][], putus: false, terpakai: 0 }
  const simpan = (body: string) => {
    const lama = s.n.segments
    s.n = { ...s.n, body, segments: body.split(/\n+/).filter(Boolean).map((t) => lama.find((b) => b.text === t) ?? bagian('belum', t)) }
  }
  simpan(awal)
  await tiru(page, masuk)
  await page.route('**/api/{me,scripts,scripts/**}', async (route) => {
    if (s.putus) return route.abort()
    const r = route.request()
    const jalur = new URL(r.url()).pathname.replace('/api', '')
    if (jalur === '/me') return route.fulfill({ json: akun(1, 'raka', { used: s.terpakai }) })
    if (jalur === '/scripts' && r.method() === 'GET') return route.fulfill({ json: [{ id: 'n', title: 'Uji' }] })
    if (r.method() === 'PUT') simpan(r.postDataJSON().body)
    if (jalur.endsWith('/generate')) {
      const ids: string[] = r.postDataJSON().segment_ids
      s.kirim.push(ids)
      s.terpakai += ids.length
      s.n.segments = s.n.segments.map((b) => (ids.includes(b.id) ? { ...b, status: 'antre' } : b))
    }
    return route.fulfill({ json: s.n })
  })
  await page.goto('/')
  await expect(page.getByLabel('Isi naskah')).toHaveValue(awal)
  return s
}

const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const pilih = (page: Page, teks: string) =>
  page.getByLabel('Isi naskah').evaluate((e: HTMLTextAreaElement, t) => {
    e.focus()
    e.setSelectionRange(e.value.indexOf(t), e.value.indexOf(t) + t.length)
  }, teks)

test('undo mengembalikan naskah persis setelah tag, emosi, dan pengosongan', async ({ page }) => {
  const awal = 'Selamat pagi 😀, semuanya.\n\nIni rahasia.'
  await server(page, awal)
  const isi = page.getByLabel('Isi naskah')
  await pilih(page, 'rahasia')
  await page.getByRole('button', { name: 'whisper' }).click()
  await expect(isi).toHaveValue(awal.replace('rahasia', '<whisper>rahasia</whisper>'))
  await expect(isi).toBeFocused()
  expect(await isi.evaluate((e: HTMLTextAreaElement) => e.value.slice(e.selectionStart, e.selectionEnd))).toBe('rahasia')

  await page.getByRole('button', { name: 'Emosi' }).click()
  await page.getByRole('button', { name: 'sedih' }).click()
  await expect(isi).toHaveValue(awal.replace('rahasia', '<whisper> [sedih] rahasia</whisper>'))
  await page.getByRole('button', { name: 'Emosi' }).click()
  await page.getByLabel('Arahan sendiri').fill('sangat [gembira]')
  await page.keyboard.press('Enter')
  await expect(isi).toHaveValue(/\[sangat gembira\]/)
  await expect(isi).toBeFocused()

  await page.waitForTimeout(700) // tersimpan otomatis di tengah tidak boleh memutus riwayat undo
  for (let i = 0; i < 10 && (await isi.inputValue()) !== awal; i++) await page.keyboard.press(`${mod}+z`)
  await expect(isi).toHaveValue(awal)
})

test('lapisan sorotan sejajar pada 5.000 karakter', async ({ page }) => {
  const kalimat = '[ceria] Selamat pagi, semuanya. <slow>Lampu mercusuar berputar pelan,</slow>  seolah menghitung 😀 siapa_yang-masih/menunggu.\n\n'
  await server(page, kalimat.repeat(50).slice(0, 5000) + '\n')
  const ukur = () =>
    page.getByLabel('Isi naskah').evaluate((e: HTMLTextAreaElement) => {
      const l = e.previousElementSibling!
      return [e, l].map((x) => [x.scrollHeight, x.scrollTop, x.clientWidth, getComputedStyle(x).font, getComputedStyle(x).letterSpacing])
    })
  let [a, b] = await ukur()
  expect(a[0]).toBeGreaterThan(1500)
  expect(b).toEqual(a)
  await page.getByLabel('Isi naskah').evaluate((e) => e.scrollTo(0, e.scrollHeight))
  await expect.poll(async () => (([a, b] = await ukur()), a[1] === b[1] && Number(a[1]) > 500)).toBe(true)
})

test('membuat audio dari teks di layar, lalu menampilkan hasilnya tanpa menimpa ketikan', async ({ page }) => {
  const s = await server(page, 'Satu.\n\nDua.')
  const isi = page.getByLabel('Isi naskah')
  await expect(page.getByRole('button', { name: 'Buat audio (2 request)' })).toBeEnabled()
  await isi.fill('Satu.\n\nDua.\n\nTiga.')
  await isi.blur()
  await page.getByRole('button', { name: 'Buat audio (2 request)' }).click() // sebelum tersimpan otomatis
  await expect(page.getByText('Naskahnya berubah, jadi sekarang butuh 3 request. Buat audio?')).toBeVisible()
  expect(s.kirim).toEqual([])
  await page.getByRole('button', { name: 'Buat audio (3 request)' }).last().click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(s.kirim).toEqual([s.n.segments.map((b) => b.id)])
  await expect(page.getByText('Sisa 17 request')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Membuat audio…' })).toBeVisible()

  s.n.segments = s.n.segments.map((b, i) => (i === 1 ? { ...b, status: 'gagal', error: 'tanpa_jawaban' } : { ...b, status: 'selesai', audio: `t${i}` }))
  await isi.pressSequentially(' Empat', { delay: 50 })
  await isi.blur()
  await expect(page.getByRole('button', { name: '1 gagal' })).toBeVisible()
  await expect(isi).toHaveValue('Satu.\n\nDua.\n\nTiga. Empat')
  await expect.poll(() => s.n.body).toBe('Satu.\n\nDua.\n\nTiga. Empat')
})

test('membuat ulang satu bagian mengirim satu request', async ({ page }) => {
  const s = await server(page, 'Satu.\n\nDua.')
  s.n.segments = s.n.segments.map((b, i) => ({ ...b, status: 'selesai', audio: `t${i}` }))
  await page.reload()
  if (page.viewportSize()!.width === 360) await page.getByRole('button', { name: '2 dari 2' }).click()
  await page.getByRole('button', { name: 'Tindakan untuk bagian 2' }).click()
  await page.getByRole('button', { name: 'Buat ulang (1 request)' }).click()
  await expect.poll(() => s.kirim).toEqual([[s.n.segments[1].id]])
})

test('server putus: teks tetap di layar dan tersimpan setelah tersambung lagi', async ({ page }) => {
  test.setTimeout(20_000)
  const s = await server(page, 'Satu.')
  s.putus = true
  await page.getByLabel('Isi naskah').fill('Satu dua.')
  await expect(page.getByRole('alert')).toHaveText('Tidak bisa terhubung ke server. Naskahmu masih ada di layar ini.')
  s.putus = false
  await expect(page.getByRole('alert')).toHaveCount(0, { timeout: 8000 })
  expect(s.n.body).toBe('Satu dua.')
})

test('sesi berakhir saat menulis: teksnya kembali setelah masuk lagi', async ({ page }) => {
  const s = await server(page, 'Satu.')
  let keluar = true
  await page.route('**/api/**', (route) => (keluar ? route.fulfill(((g) => ({ status: g.status, json: g.isi }))(galat(401, 'belum_masuk', ''))) : route.fallback()))
  await page.getByLabel('Isi naskah').fill('Satu dua.')
  await expect(page.getByRole('heading', { name: 'Masuk' })).toBeVisible()
  keluar = false
  await page.route('**/api/login', (route) => route.fulfill({ json: {} }))
  await page.getByLabel('Username').fill('raka')
  await page.getByLabel('Password').fill('x')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Isi naskah')).toHaveValue('Satu dua.')
  await expect.poll(() => s.n.body).toBe('Satu dua.')
})

test('memutar bagian, berpindah, lalu menjeda', async ({ page }) => {
  const n: Naskah = naskah([bagian('selesai'), bagian('selesai')])
  await tiru(page, studio(n))
  const wav = Buffer.alloc(44 + 88200)
  wav.write('RIFF')
  wav.writeUInt32LE(36 + 88200, 4)
  wav.write('WAVEfmt ', 8)
  ;[16, 1 | (1 << 16), 44100, 88200, 2 | (16 << 16)].forEach((v, i) => wav.writeUInt32LE(v, 16 + i * 4))
  wav.write('data', 36)
  wav.writeUInt32LE(88200, 40)
  await page.route('**/api/takes/*/audio', (r) => r.fulfill({ contentType: 'audio/wav', body: wav }))
  await page.goto('/')
  if (page.viewportSize()!.width === 360) await page.getByRole('button', { name: '2 dari 2' }).click()
  await page.getByRole('button', { name: 'Putar bagian 1' }).click()
  await expect(page.getByRole('button', { name: 'Jeda bagian 1' })).toBeVisible()
  await page.getByRole('button', { name: 'Putar bagian 2' }).click()
  await expect(page.getByRole('button', { name: 'Jeda bagian 2' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Putar bagian 1' })).toBeVisible()
  await page.getByRole('button', { name: 'Jeda bagian 2' }).click()
  await expect(page.getByRole('button', { name: 'Putar bagian 2' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
