import { expect, test, type Locator, type Page } from '@playwright/test'
import { pernyataanIzin } from '../src/audio/contoh'
import { akun, bagian, dialog, galat, layarSuara, layarTranskrip, masuk, naskah, rincian, saya, studio, suaraTim, tiru, tiruan, transkrip, wav } from './tiru'

// Semua alur tanpa mouse (R-31). Penanda fokus di kedua tema diperiksa tampilan.spec.ts.
test.skip(({ colorScheme }) => colorScheme === 'dark', 'perilakunya tidak bergantung pada tema')
test.use({ hasTouch: false })

/** Menekan Tab (atau Shift+Tab) sampai kontrolnya terfokus. */
async function ke(tujuan: Locator, tombol: 'Tab' | 'Shift+Tab' = 'Tab') {
  const page = tujuan.page()
  await expect(tujuan).toBeVisible()
  for (let n = 0; n < 60; n++) {
    if ((await tujuan.count()) && (await tujuan.evaluate((e) => e === document.activeElement))) return // di ponsel sebagian kontrol sembunyi selama mengetik
    await page.keyboard.press(tombol)
  }
  await expect(tujuan).toBeFocused()
}
const tekan = async (tujuan: Locator, tombol?: 'Tab' | 'Shift+Tab') => {
  await ke(tujuan, tombol)
  await tujuan.page().keyboard.press('Enter')
}
const tombol = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const sempit = (page: Page) => page.viewportSize()!.width === 360
/** Fokus yang jatuh ke <body> memaksa pengguna keyboard mulai lagi dari atas halaman. */
const fokusTetapAda = (page: Page) => expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY')
const minta = (page: Page, method: string, jalur: string) => page.waitForRequest((r) => r.method() === method && new URL(r.url()).pathname === `/api${jalur}`)

test('masuk, mengganti password awal, lalu keluar', async ({ page }) => {
  await tiru(page, { ...studio(naskah([bagian('selesai')])), 'GET /me': galat(401, 'belum_masuk', ''), 'POST /login': { status: 204 }, 'POST /me/password': { status: 204 }, 'POST /logout': { status: 204 } })
  await page.goto('/')
  const jadi = (jawaban: object, status = 200) => page.route('**/api/me', (r) => r.fulfill({ status, json: jawaban }))
  await ke(page.getByLabel('Username'))
  await page.keyboard.type('raka')
  await page.keyboard.press('Tab')
  await page.keyboard.type('awal')
  await jadi({ error: { code: 'wajib_ganti_password', message: '' } }, 403)
  await page.keyboard.press('Enter')
  await ke(page.getByLabel('Password baru', { exact: true }))
  await page.keyboard.type('rahasia-baru-1')
  await ke(page.getByLabel('Ulangi password baru'))
  await page.keyboard.type('rahasia-baru-1')
  await jadi(saya)
  await page.keyboard.press('Enter')
  if (sempit(page)) await tekan(tombol(page, 'Menu'))
  await tekan(tombol(page, 'Akun raka'))
  const keluar = minta(page, 'POST', '/logout')
  await tekan(tombol(page, 'Keluar'))
  await keluar
  await expect(page.getByRole('heading', { name: 'Masuk' })).toBeVisible()
})

test('menulis narasi, memberi tag, memilih suara, lalu membuat audio', async ({ page }) => {
  await tiru(page, studio(naskah([bagian('belum', 'Halo dunia')])))
  const simpan: { body: string; voice?: string; speed: number }[] = []
  await page.route('**/api/scripts/n', (r) => {
    if (r.request().method() !== 'PUT') return r.fallback()
    const isi = r.request().postDataJSON()
    simpan.push(isi)
    return r.fulfill({ json: naskah([bagian('belum', isi.body)], { voice: isi.voice, speed: isi.speed }) })
  })
  await page.goto('/')
  const isi = page.getByLabel('Isi naskah')
  await ke(isi)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
  await tekan(tombol(page, 'whisper'), 'Shift+Tab')
  await expect(isi).toHaveValue('Halo <whisper>dunia</whisper>')
  await expect(isi).toBeFocused()
  await tekan(tombol(page, 'Emosi'), 'Shift+Tab')
  await ke(page.getByLabel('Arahan sendiri'))
  await page.keyboard.type('riang')
  await page.keyboard.press('Enter')
  await expect(isi).toHaveValue(/\[riang\]/)
  await expect(isi).toBeFocused()

  await tekan(tombol(page, 'Suara: Suara bawaan'))
  await tekan(tombol(page, /^Wanita Indonesia/))
  await expect(tombol(page, 'Suara: Wanita Indonesia')).toBeFocused()
  await ke(page.getByLabel('Kecepatan'))
  await page.getByLabel('Kecepatan').press('1')
  const kirim = minta(page, 'POST', '/scripts/n/generate')
  await tekan(tombol(page, /^Buat audio/))
  await kirim
  expect(simpan.at(-1)).toMatchObject({ voice: 'w1' })
})

test('memutar, melompat, lalu memilih versi lain', async ({ page }) => {
  const b = { ...bagian('selesai'), versions: 2 }
  const v = (id: string) => ({ id, text: b.text, voice_name: 'Suara bawaan', speed: 1, duration_ms: 7400 })
  await tiru(page, { ...studio(naskah([b, bagian('selesai')])), [`GET /segments/${b.id}/takes`]: { isi: [v('v1'), v(b.audio)] }, 'GET /takes/v1': { isi: rincian(b.text) } })
  await page.goto('/')
  await tekan(tombol(page, 'Putar'))
  await expect(tombol(page, 'Jeda')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(tombol(page, 'Putar')).toBeFocused()
  const posisi = page.getByRole('slider')
  await ke(posisi)
  await page.keyboard.press('End')
  await expect(posisi).toHaveAttribute('aria-valuetext', /bagian 2$/)
  await tekan(tombol(page, 'Sunting'), 'Shift+Tab')
  await expect(page.getByLabel('Isi naskah')).toBeFocused()

  if (sempit(page)) {
    await page.keyboard.press('Tab')
    await tekan(tombol(page, '2 dari 2'))
  }
  const tindakan = tombol(page, 'Tindakan untuk bagian 1')
  await tekan(tindakan, sempit(page) ? 'Shift+Tab' : 'Tab')
  await tekan(tombol(page, 'Bandingkan versi'))
  await ke(page.getByRole('radio', { name: /^Versi 2, dipakai/ }))
  await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('radio', { name: /^Versi 1/ })).toBeChecked()
  const pakai = minta(page, 'PUT', `/segments/${b.id}/selected-take`)
  await tekan(tombol(page, /^Pakai/))
  expect((await pakai).postDataJSON()).toEqual({ take_id: 'v1' })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await fokusTetapAda(page)
})

test('dialog: menambah giliran, mengatur pembicara, dan menghapus giliran', async ({ page }) => {
  await tiru(page, studio(dialog()))
  await page.goto('/')
  await tekan(tombol(page, /^Tambah giliran/))
  await expect(page.getByLabel('Teks giliran 4')).toBeFocused()
  await page.keyboard.type('Baik.')
  await tekan(tombol(page, 'Hapus giliran 4'))
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Hapus' })).toBeVisible()
  await tekan(page.getByRole('dialog').getByRole('button', { name: 'Hapus' }))
  await expect(page.getByLabel('Teks giliran 4')).toHaveCount(0)
  await fokusTetapAda(page)
  await tekan(tombol(page, 'Pembicara: 2'))
  await tekan(tombol(page, 'Tambah pembicara'))
  await ke(page.getByLabel('Pembicara 3', { exact: true }))
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Dewi')
  await tekan(tombol(page, 'Hapus pembicara 3'))
  await expect(page.getByLabel('Pembicara 3', { exact: true })).toHaveCount(0)
  await fokusTetapAda(page)
  await tekan(tombol(page, 'Simpan'))
  await expect(tombol(page, 'Pembicara: 2')).toBeFocused()
})

test('transkripsi: mengunggah, menyunting, lalu menghapus', async ({ page }) => {
  const t = transkrip(['selesai'])
  await tiru(page, { ...layarTranskrip(t), 'POST /transcripts': { status: 201, isi: t }, 'PATCH /transcripts/r': { isi: t }, 'DELETE /transcripts/r': { status: 204 } })
  await page.goto('/transkripsi')
  await ke(page.getByLabel('Bahasa'))
  const pilih = page.waitForEvent('filechooser')
  await tekan(tombol(page, 'Unggah'), 'Shift+Tab')
  await (await pilih).setFiles({ name: 'Rapat.wav', mimeType: 'audio/wav', buffer: wav(3, 8000, 0.3) })
  await tekan(tombol(page, 'Transkripsikan (1 request)'))
  await expect(page).toHaveURL('/transkripsi/r')
  const ubah = minta(page, 'PATCH', '/transcripts/r')
  await ke(page.getByLabel('Teks transkrip'))
  await page.keyboard.type('Catatan. ')
  await page.keyboard.press('Tab')
  await ubah
  await tekan(tombol(page, 'Hapus transkrip ini'))
  const hapus = minta(page, 'DELETE', '/transcripts/r')
  await tekan(page.getByRole('dialog').getByRole('button', { name: /^Hapus/ }))
  await hapus
  await expect(page).toHaveURL('/transkripsi')
})

test('suara: membuat, mengganti nama, lalu menghapus', async ({ page }) => {
  const [raka, sinta] = tiruan
  await tiru(page, { ...layarSuara([raka]), 'POST /clones': { status: 201, isi: sinta }, 'PATCH /clones/RAKA': { isi: { ...raka, name: 'Raka asli' } }, 'DELETE /clones/SINTA': { status: 204 } })
  await page.goto('/suara')
  await tekan(tombol(page, 'Buat suara'))
  await fokusTetapAda(page)
  await ke(page.getByLabel('Nama suara', { exact: true }))
  await page.keyboard.type('Sinta')
  const pilih = page.waitForEvent('filechooser')
  await tekan(tombol(page, 'Unggah'))
  await (await pilih).setFiles({ name: 'sinta.wav', mimeType: 'audio/wav', buffer: wav(12, 8000, 0.3) })
  await expect(tombol(page, 'Putar rekaman')).toBeVisible()
  await fokusTetapAda(page)
  await ke(page.getByLabel(pernyataanIzin))
  await page.keyboard.press('Space')
  const kirim = minta(page, 'POST', '/clones')
  await tekan(tombol(page, 'Simpan suara'))
  await kirim
  await expect(tombol(page, 'Hapus ' + sinta.name)).toBeVisible()
  await fokusTetapAda(page)

  await tekan(tombol(page, 'Ubah nama Raka'))
  await ke(page.getByLabel('Nama suara', { exact: true }))
  await page.keyboard.press('End')
  await page.keyboard.type(' asli')
  const ubah = minta(page, 'PATCH', '/clones/RAKA')
  await page.keyboard.press('Enter')
  expect((await ubah).postDataJSON()).toEqual({ name: 'Raka asli' })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await fokusTetapAda(page)

  await tekan(tombol(page, 'Hapus ' + sinta.name))
  await tekan(tombol(page, 'Hapus suara'))
  await expect(tombol(page, 'Hapus ' + sinta.name)).toHaveCount(0)
  await fokusTetapAda(page)
})

test('riwayat: membuka dan menghapus naskah', async ({ page }) => {
  const isi = [{ id: 'n', title: 'Mercusuar', mode: 'narasi', updated_at: '2026-12-24T03:00:00Z' }, { id: 'm', title: 'Pasar', mode: 'narasi', updated_at: '2026-12-23T03:00:00Z' }]
  await tiru(page, { ...studio(naskah([bagian('belum')])), 'GET /scripts': { isi }, 'DELETE /scripts/m': { status: 204 } })
  await page.goto('/riwayat')
  await tekan(tombol(page, 'Hapus Pasar'))
  await tekan(page.getByRole('dialog').getByRole('button', { name: /^Hapus/ }))
  await expect(tombol(page, 'Hapus Pasar')).toHaveCount(0)
  await fokusTetapAda(page)
  await tekan(page.getByRole('list', { name: 'Riwayat' }).getByRole('link', { name: /^Mercusuar/ }), 'Shift+Tab')
  await expect(page.getByLabel('Isi naskah')).toBeVisible()
})

test('admin: membuat akun, menghapusnya, dan mengatur suara tim', async ({ page }) => {
  const dewi = akun(9, 'dewi')
  await tiru(page, {
    ...masuk, 'GET /scripts': { isi: [] }, 'GET /admin/users': { isi: [saya, akun(2, 'sinta')] }, 'GET /admin/quota': { isi: { account: { limit: 1000, used: 3 }, held: '' } },
    'POST /admin/users': { status: 201, isi: { user: dewi, password: 'ABCDEFGHIJKLMNOP' } }, 'DELETE /admin/users/2': { status: 204 },
    'GET /admin/library': { isi: { items: [{ id: 'x', name: 'Narator Berita', gender: '', description: '' }], more: false } }, 'POST /admin/voices': { isi: suaraTim }, 'DELETE /admin/voices/w1': { isi: [] },
  })
  await page.goto('/admin')
  await tekan(tombol(page, 'Buat akun'))
  await ke(page.getByLabel('Username'))
  await page.keyboard.type('dewi')
  await page.keyboard.press('Enter')
  await expect(page.getByText('ABCDEFGHIJKLMNOP')).toBeVisible()
  await tekan(page.getByRole('dialog').getByRole('button', { name: 'Tutup' }))
  await expect(tombol(page, 'Buat akun')).toBeFocused()

  await tekan(tombol(page, 'Tindakan untuk sinta'))
  await tekan(tombol(page, 'Hapus'))
  await tekan(tombol(page, 'Hapus akun'))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await fokusTetapAda(page)

  await tekan(tombol(page, 'Tambah suara'))
  const tambah = minta(page, 'POST', '/admin/voices')
  await tekan(tombol(page, 'Tambah: Narator Berita'))
  await tambah
  await tekan(tombol(page, 'Selesai'))
  await expect(tombol(page, 'Tambah suara')).toBeFocused()
  await tekan(tombol(page, 'Hapus Wanita Indonesia'))
  await tekan(tombol(page, 'Hapus suara'))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await fokusTetapAda(page)
})

test('menu dan laci menutup saat fokusnya pindah', async ({ page }) => {
  await tiru(page, studio(naskah([bagian('selesai')])))
  await page.goto('/')
  await tekan(tombol(page, 'Suara: Suara bawaan'))
  await expect(page.getByRole('list', { name: 'Pilihan suara' })).toBeVisible()
  await ke(page.getByLabel('Kecepatan'))
  await expect(page.getByRole('list', { name: 'Pilihan suara' })).toBeHidden()
  if (!sempit(page)) return
  await tekan(tombol(page, 'Menu'), 'Shift+Tab')
  await ke(tombol(page, 'Akun raka'))
  await ke(page.getByLabel('Isi naskah'))
  await expect(page.getByRole('navigation')).toBeHidden()
})

test('fokus tidak hilang saat tombolnya diganti', async ({ page }) => {
  const n = naskah([bagian('selesai'), bagian('gagal')])
  await tiru(page, studio(n))
  await page.route('**/api/scripts/n/generate', (r) => r.fulfill({ json: { ...n, segments: [n.segments[0], { ...n.segments[1], status: 'antre' }] } }))
  await page.goto('/')
  await tekan(tombol(page, '1 gagal'))
  const ulang = tombol(page, 'Coba lagi bagian 2 (1 request)')
  await tekan(ulang)
  await expect(ulang).toHaveCount(0)
  await expect(page.locator(`#bagian-${n.segments[1].id}`)).toBeFocused()
})
