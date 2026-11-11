import { expect, test, type Page } from '@playwright/test'
import { pernyataanIzin } from '../src/audio/contoh'
import { bagian, galat, layarSuara, naskah, studio, tiru, tiruan, wav } from './tiru'

// Mikrofon palsu Chromium berbunyi "bip" tiap detik.
test.use({
  permissions: ['microphone'],
  launchOptions: { executablePath: process.env.E2E_BROWSER, args: ['--use-fake-device-for-media-stream'] },
})
test.skip(({ colorScheme }) => colorScheme === 'dark', 'perilakunya tidak bergantung pada tema')

const rekaman = (detik: number, keras = 0.3) => ({ name: 'raka.wav', mimeType: 'audio/wav', buffer: wav(detik, 8000, keras) })
const simpan = (page: Page) => page.getByRole('button', { name: 'Simpan suara' })

/** Mencatat isian POST /clones; berkasnya sebagai jumlah byte. */
async function tangkap(page: Page) {
  const isi: Record<string, string | number> = {}
  await page.route('**/api/clones', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    const form = await new Response(new Uint8Array(route.request().postDataBuffer()!), { headers: { 'Content-Type': route.request().headers()['content-type'] } }).formData()
    for (const [k, v] of form) isi[k] = typeof v === 'string' ? v : v.size
    await route.fulfill({ status: 201, json: { ...tiruan[0], id: 'BARU', name: isi.name } })
  })
  return isi
}

test('suara baru hanya bisa disimpan setelah izinnya dicentang', async ({ page }) => {
  await tiru(page, layarSuara([]))
  const isi = await tangkap(page)
  await page.goto('/suara')
  await expect(page.getByText(/dikirim ke OpenRouter dan Fish Audio setiap kali audio dibuat/)).toBeVisible()
  await page.getByLabel('Nama suara', { exact: true }).fill('Dewi')
  await page.getByLabel('Berkas contoh suara').setInputFiles(rekaman(12))
  await expect(page.getByText('Rekaman 0:12')).toBeVisible()
  await expect(simpan(page)).toBeDisabled()
  await page.getByLabel(pernyataanIzin).check()
  await page.getByLabel('Isi rekaman (opsional)').fill('Halo semua')
  await simpan(page).click()
  await expect(page.getByRole('list', { name: 'Suaramu' }).getByText('Dewi')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Buat suara', exact: true })).toBeVisible()
  expect(isi).toEqual({ name: 'Dewi', transcript: 'Halo semua', consent: pernyataanIzin, sample: 44 + 12 * 44_100 * 2 })
})

test('rekaman yang terlalu pendek, terlalu panjang, atau rusak ditolak tanpa menghapus isian lain', async ({ page }) => {
  await tiru(page, layarSuara([]))
  await page.goto('/suara')
  await page.getByLabel('Nama suara', { exact: true }).fill('Dewi')
  const berkas = page.getByLabel('Berkas contoh suara')
  for (const [r, teks] of [
    [rekaman(7), 'Rekamannya 7 detik. Butuh minimal 10 detik.'],
    [rekaman(74), 'Rekamannya 74 detik. Potong sampai maksimal 60 detik.'],
    [rekaman(12, 0), 'Tidak ada suara di rekaman ini. Periksa mikrofon atau berkasnya, lalu coba lagi.'],
    [{ name: 'x.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('bukan audio') }, 'Berkas ini tidak bisa dibaca. Coba MP3, WAV, atau M4A.'],
  ] as const) {
    await berkas.setInputFiles(r)
    await expect(page.getByRole('alert')).toHaveText(teks)
  }
  await expect(page.getByLabel('Nama suara', { exact: true })).toHaveValue('Dewi')
  await berkas.setInputFiles(rekaman(60))
  await expect(page.getByText('Rekaman 1:00')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('merekam contoh, mendengarnya, dan mencoba lagi saat gagal disimpan', async ({ page }) => {
  await tiru(page, { ...layarSuara(tiruan), 'POST /clones': galat(500, 'server', 'Server gagal memproses permintaan ini. Coba lagi.') })
  await page.goto('/suara')
  await page.getByRole('button', { name: 'Buat suara', exact: true }).click()
  await page.getByRole('button', { name: 'Rekam', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Selesai' })).toBeFocused()
  await expect(page.getByRole('timer')).toHaveText('0:11', { timeout: 15_000 })
  await page.getByRole('button', { name: 'Selesai' }).click()
  await expect(page.getByText(/^Rekaman 0:1[12]$/)).toBeVisible()
  await page.getByRole('button', { name: 'Putar rekaman' }).click()
  await expect(page.getByRole('button', { name: 'Hentikan rekaman' })).toBeVisible()
  await page.getByLabel('Nama suara', { exact: true }).fill('Dewi')
  await page.getByLabel(pernyataanIzin).check()
  await simpan(page).click()
  await expect(page.getByRole('alert')).toContainText('Server gagal')
  await expect(page.getByText(/^Rekaman 0:1[12]$/)).toBeVisible()
  await expect(simpan(page)).toBeEnabled()
})

test('mikrofon dilepas saat formnya ditutup', async ({ page }) => {
  await tiru(page, layarSuara(tiruan))
  await page.addInitScript(() => {
    const asli = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (x) => {
      const s = await asli(x)
      Object.assign(window, { jejak: s.getTracks()[0] })
      return s
    }
  })
  await page.goto('/suara')
  await page.getByRole('button', { name: 'Buat suara', exact: true }).click()
  await page.getByRole('button', { name: 'Rekam', exact: true }).click()
  await expect(page.getByRole('timer')).toBeVisible()
  const jejak = () => page.evaluate(() => (window as unknown as { jejak: MediaStreamTrack }).jejak.readyState)
  expect(await jejak()).toBe('live')
  await page.getByRole('button', { name: 'Batal' }).click()
  await expect.poll(jejak).toBe('ended')
})

test('suara tiruan bisa didengar dan dipilih di Studio', async ({ page }) => {
  const n = naskah([bagian('belum', 'Halo')])
  await tiru(page, { ...studio(n), 'GET /clones': { isi: tiruan } })
  const simpan: string[] = []
  await page.route('**/api/scripts/n', (r) => {
    if (r.request().method() !== 'PUT') return r.fallback()
    simpan.push(r.request().postDataJSON().voice)
    return r.fulfill({ json: { ...n, voice: simpan.at(-1) } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Suara: Suara bawaan' }).click()
  const contoh = page.waitForRequest('**/api/clones/RAKA/audio')
  await page.getByRole('button', { name: 'Putar contoh Raka' }).click()
  await contoh
  await page.getByRole('button', { name: 'Raka Suaramu' }).click()
  await expect(page.getByRole('button', { name: 'Suara: Raka' })).toBeVisible()
  await expect.poll(() => simpan.at(-1)).toBe('RAKA')
})
