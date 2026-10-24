import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import type { KuotaAkun } from '../src/api'
import { contoh } from '../src/naskah'
import { akun, bagian, galat, masuk, naskah, saya, studio, tiru, type Jawab } from './tiru'

// Setiap fase menambahkan layar dan state-nya ke daftar ini.

const tim = [saya, akun(2, 'sinta', { daily_limit: 10, used: 10 }), akun(3, 'bima', { disabled: true }), akun(4, 'nama.yang-sangat_panjang.sekali0')]

async function periksa(page: Page) {
  // Warna yang sedang bertransisi bukan warna akhir.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)))
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target + ' ' + n.failureSummary).join('; ')}`)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  if (page.viewportSize()!.width === 360) {
    const kecil = await page.locator('button:visible, a:visible, input:visible, select:visible').evaluateAll((es) =>
      es
        .map((e) => ({ nama: e.getAttribute('aria-label') ?? e.textContent, r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.width < 44 || r.height < 44)
        .map(({ nama, r }) => `${nama} ${r.width}x${r.height}`),
    )
    expect(kecil).toEqual([])
  }
}

const kuota = (isi: Partial<KuotaAkun> = {}): Jawab => ({ isi: { account: { limit: 1000, used: 31 }, held: '', ...isi } })
const admin = { ...masuk, 'GET /admin/users': { isi: tim }, 'GET /admin/quota': kuota() }

const sebagian = naskah([bagian('selesai'), bagian('gagal'), bagian('dibuat'), bagian('antre'), bagian('belum'), bagian('belum'), bagian('berubah')])
const semua = naskah([...sebagian.segments, ...Array.from({ length: 20 }, () => bagian('selesai'))])
const tertahan = naskah([bagian('selesai'), bagian('gagal'), bagian('tertahan'), bagian('tertahan')])

const layar: Record<string, { alamat?: string; api: Record<string, Jawab | 'gantung'>; lalu: (p: Page) => Promise<void> }> = {
  masuk: { api: { 'GET /me': galat(401, 'belum_masuk', '') }, lalu: (p) => expect(p.getByRole('heading', { name: 'Masuk' })).toBeVisible() },
  'masuk, gagal': {
    api: { 'GET /me': galat(401, 'belum_masuk', ''), 'POST /login': galat(401, 'salah', 'Username atau password salah.') },
    lalu: async (p) => {
      await p.getByLabel('Username').fill('raka')
      await p.getByLabel('Password').fill('salah')
      await p.keyboard.press('Enter')
      await expect(p.getByRole('alert')).toHaveText('Username atau password salah.')
    },
  },
  'masuk, memeriksa': {
    api: { 'GET /me': galat(401, 'belum_masuk', ''), 'POST /login': 'gantung' },
    lalu: async (p) => {
      await p.getByLabel('Username').fill('raka')
      await p.getByLabel('Password').fill('x')
      await p.keyboard.press('Enter')
      await expect(p.getByRole('button', { name: 'Memeriksa…' })).toBeVisible()
    },
  },
  'server tidak terjangkau': { api: {}, lalu: (p) => expect(p.getByText('Tidak bisa terhubung ke server')).toBeVisible() },
  'password awal': {
    api: { 'GET /me': galat(403, 'wajib_ganti_password', '') },
    lalu: async (p) => {
      await p.getByLabel('Password baru', { exact: true }).fill('rahasia-baru-1')
      await p.getByLabel('Ulangi password baru').fill('rahasia-baru-2')
      await p.keyboard.press('Enter')
      await expect(p.getByRole('alert')).toHaveText('Kedua password baru belum sama.')
      await expect(p.getByRole('navigation')).toHaveCount(0)
    },
  },
  'ganti password': { alamat: '/password', api: masuk, lalu: (p) => expect(p.getByLabel('Password sekarang')).toBeVisible() },
  studio: { api: studio(sebagian), lalu: (p) => expect(p.getByRole('button', { name: 'Buat audio (4 request)' })).toBeEnabled() },
  'studio, naskah contoh': {
    api: { ...masuk, 'GET /scripts': { isi: [] }, 'POST /scripts': { isi: naskah([bagian('belum', contoh)], { body: contoh }) } },
    lalu: async (p) => {
      await expect(p.getByRole('button', { name: 'Mulai dari kosong' })).toBeVisible()
      await expect(p.getByRole('button', { name: 'Buat audio (1 request)' })).toBeEnabled()
    },
  },
  'studio, memuat': { api: { ...masuk, 'GET /scripts': 'gantung' }, lalu: (p) => expect(p.getByText('Memuat naskah…')).toBeVisible() },
  'studio, tidak bisa dimuat': { api: { ...masuk, 'GET /scripts': galat(500, 'server', 'Server gagal memproses permintaan ini. Coba lagi.') }, lalu: (p) => expect(p.getByRole('button', { name: 'Coba lagi' })).toBeVisible() },
  'studio, mengetik': {
    api: studio(sebagian),
    lalu: async (p) => {
      await p.getByLabel('Isi naskah').focus()
      await expect(p.getByRole('button', { name: 'whisper' })).toBeVisible()
    },
  },
  'studio, emosi': {
    api: studio(sebagian),
    lalu: async (p) => {
      await p.getByLabel('Isi naskah').focus()
      await p.getByRole('button', { name: 'Emosi' }).click()
      await expect(p.getByLabel('Arahan sendiri')).toBeInViewport({ ratio: 1 })
    },
  },
  'studio, daftar bagian': {
    api: studio(semua),
    lalu: async (p) => {
      await p.getByRole('button', { name: '1 gagal' }).click()
      await expect(p.getByText('Fish Audio gagal membuat bagian ini.')).toBeInViewport({ ratio: 1 })
      await expect(p.getByText('Teks berubah')).toBeVisible()
    },
  },
  'studio, kuota habis di tengah': {
    api: { ...studio(tertahan), 'GET /me': { isi: { ...saya, used: 20 } } },
    lalu: async (p) => {
      await expect(p.getByText(/^Jatahmu hari ini habis\. Kamu bisa lanjut pukul \d\d\.00\./)).toBeVisible()
      await expect(p.getByRole('button', { name: 'Lanjutkan (3 request)' })).toBeDisabled()
    },
  },
  'studio, tag salah': {
    api: studio(naskah([bagian('belum', 'Halo <slow>dunia')], { problems: [{ code: 'belum_ditutup', tag: 'slow', part: 0, turn: 0, start: 5, end: 11 }] })),
    lalu: async (p) => {
      await expect(p.getByText('Tag <slow> di bagian 1 belum ditutup. Tambahkan </slow>.')).toBeVisible()
      await expect(p.getByRole('button', { name: /^Buat audio/ })).toBeDisabled()
    },
  },
  'studio, jatah kurang': {
    api: { ...studio(sebagian), 'GET /me': { isi: { ...saya, used: 17 } } },
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Buat audio (4 request)' }).click()
      await expect(p.getByText('Butuh 4 request, sisa jatahmu 3. Buat 3 bagian pertama dulu?')).toBeVisible()
    },
  },
  'studio, pilih naskah': {
    api: { ...studio(sebagian), 'GET /scripts': { isi: [{ id: 'n', title: 'Mercusuar' }, { id: 'm', title: 'Judul naskah yang sangat panjang sampai tidak muat di menu ponsel' }] } },
    lalu: async (p) => {
      await p.getByRole('button', { name: /^Naskah:/ }).click()
      await expect(p.getByRole('button', { name: /^Judul naskah/ })).toBeInViewport({ ratio: 1 })
    },
  },
  'menu akun': {
    api: studio(sebagian),
    lalu: async (p) => {
      await p.getByRole('button', { name: /^(Menu|Akun raka)$/ }).click()
      await expect(p.getByRole('button', { name: 'Keluar' })).toBeInViewport({ ratio: 1 })
    },
  },
  admin: { alamat: '/admin', api: admin, lalu: async (p) => {
      await expect(p.getByText('Jatah habis')).toBeVisible()
      await expect(p.getByText('Akun OpenRouter: 31 dari 1000 terpakai hari ini')).toBeVisible()
      await expect(p.getByText('melebihi kuota')).toHaveCount(0)
    },
  },
  'admin, kuota tidak diketahui': {
    alamat: '/admin',
    api: { ...admin, 'GET /admin/quota': kuota({ account: null }) },
    lalu: async (p) => {
      await expect(p.getByText('Kuota akun tidak diketahui.')).toBeVisible()
      await expect(p.getByText('sinta')).toBeVisible()
    },
  },
  'admin, batas melebihi kuota dan pekerjaan tertahan': {
    alamat: '/admin',
    api: { ...admin, 'GET /admin/quota': kuota({ account: { limit: 49, used: 31 }, held: 'batas_key' }) },
    lalu: async (p) => {
      await expect(p.getByText('Total batas akun aktif (50) melebihi kuota (49).')).toBeVisible() // bima nonaktif, tidak dihitung
      await expect(p.getByText('Batas belanja API key')).toBeVisible()
    },
  },
  'admin, kosong': { alamat: '/admin', api: { ...admin, 'GET /admin/users': { isi: [saya] } }, lalu: (p) => expect(p.getByText('Buat akun untuk timmu')).toBeVisible() },
  'admin, memuat': { alamat: '/admin', api: { ...masuk, 'GET /admin/users': 'gantung', 'GET /admin/quota': 'gantung' }, lalu: (p) => expect(p.getByLabel('Memuat daftar akun')).toBeVisible() },
  'admin, gagal': { alamat: '/admin', api: { ...admin, 'GET /admin/users': galat(500, 'server', 'Server gagal memproses permintaan ini. Coba lagi.') }, lalu: (p) => expect(p.getByRole('button', { name: 'Coba lagi' })).toBeVisible() },
  'admin, menu baris terakhir': {
    alamat: '/admin',
    api: admin,
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Tindakan untuk nama.yang' }).click()
      await expect(p.getByRole('button', { name: 'Hapus' })).toBeInViewport({ ratio: 1 })
    },
  },
  'admin, hapus akun': {
    alamat: '/admin',
    api: { ...admin, 'DELETE /admin/users/2': galat(500, 'server', 'Server gagal memproses permintaan ini. Coba lagi.') },
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Tindakan untuk sinta' }).click()
      await p.getByRole('button', { name: 'Hapus' }).click()
      await p.getByRole('button', { name: 'Hapus akun' }).click()
      await expect(p.getByRole('alert')).toContainText('Server gagal')
    },
  },
  'admin, password awal': {
    alamat: '/admin',
    api: { ...admin, 'POST /admin/users': { status: 201, isi: { user: akun(9, 'dewi'), password: 'ABCDEFGHIJKLMNOP' } } },
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Buat akun' }).click()
      await p.getByLabel('Username').fill('dewi')
      await p.keyboard.press('Enter')
      await expect(p.getByText('ABCDEFGHIJKLMNOP')).toBeVisible()
    },
  },
}

for (const [nama, { alamat = '/', api, lalu }] of Object.entries(layar))
  test(nama, async ({ page }) => {
    await tiru(page, api)
    await page.goto(alamat)
    await lalu(page)
    await periksa(page)
  })

test('batas harian tersimpan dengan keyboard, dan nilai yang ditolak dikembalikan', async ({ page }) => {
  await tiru(page, { ...admin, 'PATCH /admin/users/3': { isi: { user: akun(3, 'bima', { daily_limit: 5 }) } }, 'PATCH /admin/users/2': galat(400, 'batas', 'Batas harian harus antara 0 dan 1000.') })
  await page.goto('/admin')
  const bima = page.getByLabel('Batas harian bima')
  const kirim = page.waitForRequest((r) => r.method() === 'PATCH')
  await bima.fill('5')
  await bima.press('Tab')
  expect((await kirim).postDataJSON()).toEqual({ daily_limit: 5 })
  await expect(page.getByText('Tersimpan')).toBeVisible()

  const sinta = page.getByLabel('Batas harian sinta')
  await sinta.fill('2000')
  await sinta.press('Tab')
  await expect(page.getByRole('alert')).toHaveText('Batas harian harus antara 0 dan 1000.')
  await expect(sinta).toHaveValue('10')
})

test('Esc menutup dialog dan fokus kembali ke pemicunya', async ({ page }) => {
  await tiru(page, admin)
  await page.goto('/admin')
  const pemicu = page.getByRole('button', { name: 'Tindakan untuk sinta' })
  await pemicu.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Reset password' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(pemicu).toBeFocused()
})
