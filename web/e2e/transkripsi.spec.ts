import { expect, test, type Page } from '@playwright/test'
import { ringkas, type Transkrip } from '../src/transkrip'
import { galat, layarTranskrip, masuk, saya, tiru, transkrip, wav, type Jawab } from './tiru'

// Mikrofon palsu Chromium berbunyi "bip" tiap detik.
test.use({
  permissions: ['microphone'],
  launchOptions: { executablePath: process.env.E2E_BROWSER, args: ['--use-fake-device-for-media-stream'] },
})
test.skip(({ colorScheme }) => colorScheme === 'dark', 'perilakunya tidak bergantung pada tema')

const rekaman = (detik: number) => ({ name: 'Rapat tim.wav', mimeType: 'audio/wav', buffer: wav(detik, 8000, 0.3) })

/** Mencatat isi multipart POST /transcripts: isian biasa sebagai teks, potongan sebagai jumlah byte. */
async function tangkap(page: Page, t: Transkrip) {
  const isi: [string, string | number][] = []
  await page.route('**/api/transcripts', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    const b = route.request().postDataBuffer()!
    const form = await new Response(new Uint8Array(b), { headers: { 'Content-Type': route.request().headers()['content-type'] } }).formData()
    for (const [k, v] of form) isi.push([k, typeof v === 'string' ? v : v.size])
    await route.fulfill({ status: 201, json: t })
  })
  return isi
}

test('unggah dikirim sebagai potongan 16 kHz tanpa kehilangan sampel', async ({ page }) => {
  const t = transkrip(['antre', 'antre'], { title: 'Rapat tim' })
  await tiru(page, layarTranskrip(t))
  const isi = await tangkap(page, t)
  await page.goto('/transkripsi')
  await page.getByLabel('Bahasa').selectOption('Deteksi otomatis')
  await page.getByLabel('Berkas rekaman').setInputFiles(rekaman(320))
  await page.getByRole('button', { name: 'Transkripsikan (2 request)' }).click()
  await expect(page).toHaveURL('/transkripsi/r')
  await expect(page.getByRole('heading', { name: 'Rapat tim' })).toBeVisible()
  expect(isi.slice(0, 3)).toEqual([['title', 'Rapat tim'], ['language', ''], ['requests', '2']])
  const besar = isi.slice(3).map(([k, v]) => (expect(k).toBe('part'), Number(v) - 44))
  expect(besar).toHaveLength(2)
  expect(besar[0] + besar[1]).toBe(320 * 16000 * 2)
  expect(Math.abs(besar[0] / 32000 - 300)).toBeLessThanOrEqual(5)
})

test('rekaman terlalu panjang atau tanpa suara ditolak tanpa request', async ({ page }) => {
  await tiru(page, { ...masuk, 'GET /scripts': { isi: [] } })
  await page.goto('/transkripsi')
  await page.getByLabel('Berkas rekaman').setInputFiles({ ...rekaman(1), buffer: wav(31 * 60, 8000) })
  await expect(page.getByRole('alert')).toHaveText('Rekamannya 31 menit. Batasnya 30 menit, jadi potong dulu.')
  await page.getByLabel('Berkas rekaman').setInputFiles({ ...rekaman(1), buffer: wav(3, 8000) })
  await expect(page.getByRole('alert')).toContainText('Tidak ada suara di rekaman ini.')
})

test('rekaman mikrofon tetap berjalan saat berpindah halaman, dan tetap ada bila gagal dikirim', async ({ page }) => {
  await tiru(page, { ...masuk, 'GET /scripts': { isi: [] }, 'POST /transcripts': galat(500, 'server', 'Server gagal memproses permintaan ini. Coba lagi.') })
  await page.goto('/transkripsi')
  await page.getByRole('button', { name: 'Rekam', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Selesai' })).toBeFocused()
  await expect(page.getByRole('timer')).toHaveText('0:01')
  const buka = async (nama: string) => {
    if (page.viewportSize()!.width === 360) await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await page.getByRole('link', { name: nama }).click()
  }
  await buka('Riwayat')
  await expect(page.getByRole('heading', { name: 'Riwayat' })).toBeVisible()
  await buka('Transkripsi Merekam')
  await expect(page.getByRole('timer')).toHaveText(/0:0[2-9]/)
  await page.getByRole('button', { name: 'Selesai' }).click()
  await page.getByRole('button', { name: 'Transkripsikan (1 request)' }).click()
  await expect(page.getByRole('alert')).toContainText('Server gagal')
  await expect(page.getByText(/^Rekaman \d+ \w+/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Transkripsikan (1 request)' })).toBeEnabled()
  await page.getByRole('button', { name: 'Batal' }).click()
  await expect(page.getByRole('button', { name: 'Rekam', exact: true })).toBeVisible()
})

test('tanpa jatah, rekaman tetap bisa disimpan untuk dilanjutkan', async ({ page }) => {
  const t = transkrip(['tertahan'])
  await tiru(page, { ...layarTranskrip(t), 'GET /me': { isi: { ...saya, used: 20 } } })
  const isi = await tangkap(page, t)
  await page.goto('/transkripsi')
  await page.getByLabel('Berkas rekaman').setInputFiles(rekaman(5))
  await page.getByRole('button', { name: 'Simpan dulu' }).click()
  await expect(page.getByRole('button', { name: 'Lanjutkan (1 request)' })).toBeDisabled()
  expect(isi[2]).toEqual(['requests', '0'])
})

test('di luar HTTPS, rekam menjelaskan alasannya dan unggah tetap berfungsi', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'mediaDevices', { value: undefined }))
  await tiru(page, { ...masuk, 'GET /scripts': { isi: [] } })
  await page.goto('/transkripsi')
  await expect(page.getByRole('button', { name: 'Rekam', exact: true })).toBeDisabled()
  await expect(page.getByText('Rekam hanya bisa lewat HTTPS. Kamu tetap bisa mengunggah rekaman.')).toBeVisible()
  await page.getByLabel('Berkas rekaman').setInputFiles(rekaman(5))
  await expect(page.getByRole('button', { name: 'Transkripsikan (1 request)' })).toBeEnabled()
})

test('izin mikrofon ditolak', async ({ page, context }) => {
  await context.clearPermissions()
  await page.addInitScript(() => (navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', 'NotAllowedError'))))
  await tiru(page, { ...masuk, 'GET /scripts': { isi: [] } })
  await page.goto('/transkripsi')
  await page.getByRole('button', { name: 'Rekam', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Browser memblokir mikrofon. Izinkan lewat pengaturan situs, atau unggah rekaman.')
})

test('coba lagi hanya mengirim potongan yang gagal, lalu hasilnya bisa disunting dan diunduh', async ({ page }) => {
  const gagal = transkrip(['selesai', 'gagal'])
  const utuh = transkrip(['selesai', 'selesai'])
  const jawaban: Record<string, Jawab> = { ...layarTranskrip(gagal), 'POST /transcripts/r/retry': { isi: transkrip(['selesai', 'antre']) }, 'PATCH /transcripts/r': { isi: utuh } }
  await tiru(page, jawaban)
  await page.goto('/transkripsi/r')
  const ulang = page.waitForRequest('**/retry')
  await page.getByRole('button', { name: 'Coba lagi (1 request)' }).click()
  expect((await ulang).postDataJSON()).toEqual({ part_ids: ['p1'] })
  await expect(page.getByText('Antre')).toBeVisible()

  jawaban['GET /transcripts/r'] = { isi: utuh }
  jawaban['GET /transcripts'] = { isi: [ringkas(utuh)] }
  const area = page.getByLabel('Teks transkrip')
  await expect(area).toHaveValue(utuh.text)

  const simpan = page.waitForRequest((r) => r.method() === 'PATCH')
  await area.fill('Hasil suntingan.')
  expect((await simpan).postDataJSON()).toEqual({ text: 'Hasil suntingan.' })
  await expect(page.getByText('Tersimpan')).toBeVisible()
  const unduhan = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Unduh' }).click()
  const berkas = await unduhan
  expect(berkas.suggestedFilename()).toBe('Rapat Senin.txt')
  const potongan: Buffer[] = []
  for await (const b of await berkas.createReadStream()) potongan.push(b as Buffer)
  expect(Buffer.concat(potongan).toString()).toBe('Hasil suntingan.')
})

test('suntingan yang belum tersimpan tidak hilang saat berpindah halaman', async ({ page }) => {
  const t = transkrip(['selesai'])
  const jawaban: Record<string, Jawab> = { ...layarTranskrip(t), 'PATCH /transcripts/r': galat(500, 'server', 'Server gagal.') }
  await tiru(page, jawaban)
  await page.goto('/transkripsi/r')
  await page.getByLabel('Teks transkrip').fill('Penting.')
  await expect(page.getByRole('alert')).toHaveText('Suntinganmu belum tersimpan. Server gagal.')
  await page.evaluate(() => (history.pushState(null, '', '/riwayat'), dispatchEvent(new PopStateEvent('popstate'))))
  await expect(page.getByRole('heading', { name: 'Riwayat' })).toBeVisible()
  await page.evaluate(() => (history.pushState(null, '', '/transkripsi/r'), dispatchEvent(new PopStateEvent('popstate'))))
  await expect(page.getByLabel('Teks transkrip')).toHaveValue('Penting.')
  jawaban['PATCH /transcripts/r'] = { isi: { ...t, text: 'Penting.' } }
  await expect(page.getByText('Tersimpan', { exact: true })).toBeVisible({ timeout: 8000 })
})
