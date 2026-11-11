import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import type { KuotaAkun } from '../src/api'
import { pernyataanIzin } from '../src/audio/contoh'
import { contoh } from '../src/naskah'
import { akun, bagian, dialog, galat, isiDialog, layarSuara, layarTranskrip, masuk, naskah, rincian, saya, studio, suaraTim, tiru, tiruan, transkrip, wav, type Jawab } from './tiru'

// Setiap fase menambahkan layar dan state-nya ke daftar ini.

const tim = [saya, akun(2, 'sinta', { daily_limit: 10, used: 10 }), akun(3, 'bima', { disabled: true }), akun(4, 'nama.yang-sangat_panjang.sekali0')]

async function periksa(page: Page) {
  // Warna yang sedang bertransisi bukan warna akhir.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect!.getComputedTiming().iterations !== Infinity).map((a) => a.finished)))
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target + ' ' + n.failureSummary).join('; ')}`)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  if (page.viewportSize()!.width === 360) {
    const kecil = await page.locator('button:visible, a:visible, input:visible, select:visible, [role=slider]:visible').evaluateAll((es) =>
      es
        .map((e) => ({ nama: e.getAttribute('aria-label') ?? e.textContent, r: (e.closest('label:has(input[type=radio], input[type=checkbox])') ?? e).getBoundingClientRect() }))
        .filter(({ r }) => r.width < 44 || r.height < 44)
        .map(({ nama, r }) => `${nama} ${r.width}x${r.height}`),
    )
    expect(kecil).toEqual([])
  }
}

/** Menekan Tab sampai kembali ke awal. Setiap kontrol harus tercapai, terlihat, dan punya penanda fokus (di kotak teks: kursornya). */
async function telusuri(page: Page) {
  const nama = await page.evaluate(() => {
    const wadah = document.querySelector('dialog:modal') ?? document
    const semua = [...wadah.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex="0"]')].filter(
      (e) => e.checkVisibility({ visibilityProperty: true }) && e.tabIndex >= 0 && !e.matches(':disabled') && !e.closest('[inert]') && !(e.matches('[type=radio]:not(:checked)') && wadah.querySelector(`[name="${(e as HTMLInputElement).name}"]:checked`)),
    )
    Object.assign(window, { kontrol: semua })
    return semua.map((e) => e.getAttribute('aria-label') ?? (e.textContent || e.id || e.tagName))
  })
  const tercapai = new Set<number>()
  const masalah: string[] = []
  for (let n = 0; n < 2 * nama.length + 10 && tercapai.size < nama.length; n++) {
    await page.keyboard.press('Tab')
    const f = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement
      const kotak = (e.closest('label') ?? e).getBoundingClientRect()
      const titik = [0.1, 0.5, 0.9].flatMap((x) => [0.1, 0.5, 0.9].map((y) => document.elementFromPoint(kotak.x + kotak.width * x, kotak.y + kotak.height * y)))
      const garis = e.matches('textarea') || [e, e.closest('label'), e.parentElement].some((x) => x && getComputedStyle(x).outlineStyle !== 'none' && parseFloat(getComputedStyle(x).outlineWidth) > 0)
      return { i: (window as unknown as { kontrol: Element[] }).kontrol.indexOf(e), garis, terlihat: titik.some((x) => x && (e.contains(x) || e.closest('label')?.contains(x))) }
    })
    if (f.i < 0 || tercapai.has(f.i)) continue
    tercapai.add(f.i)
    if (!f.garis) masalah.push(`${nama[f.i]}: tanpa penanda fokus`)
    if (!f.terlihat) masalah.push(`${nama[f.i]}: tertutup saat difokus`)
  }
  // Menu, laci, dan palet menutup saat ditinggal; isinya diuji di keyboard.spec.ts.
  const masihTampak = await page.evaluate(() => (window as unknown as { kontrol: Element[] }).kontrol.map((e) => e.isConnected && e.checkVisibility({ visibilityProperty: true })))
  expect([...masalah, ...nama.filter((_, i) => !tercapai.has(i) && masihTampak[i]).map((n) => `${n}: tidak tercapai dengan Tab`)]).toEqual([])
}

const kuota = (isi: Partial<KuotaAkun> = {}): Jawab => ({ isi: { account: { limit: 1000, used: 31 }, held: '', ...isi } })
const admin = { ...masuk, 'GET /voices': { isi: [] }, 'GET /admin/users': { isi: tim }, 'GET /admin/quota': kuota() }

const sebagian = naskah([bagian('selesai'), bagian('gagal'), bagian('dibuat'), bagian('antre'), bagian('belum'), bagian('belum'), bagian('berubah')])
const semua = naskah([...sebagian.segments, ...Array.from({ length: 20 }, () => bagian('selesai'))])
const tertahan = naskah([bagian('selesai'), bagian('gagal'), bagian('tertahan'), bagian('tertahan')])

const versi = (() => {
  const b = { ...bagian('selesai'), versions: 3 }
  const v = (id: string, text: string, speed: number, duration_ms: number) => ({ id, text, voice_name: 'Suara bawaan', speed, duration_ms })
  const isi = [v('v1', b.text, 1.2, 6100), v('v2', b.text.replace('menunggu', 'pulang'), 1, 7300), v(b.audio, b.text, 1, 7400)]
  return { ...studio(naskah([b])), [`GET /segments/${b.id}/takes`]: { isi }, 'GET /takes/v1': { isi: rincian(b.text) }, 'GET /takes/v2': { isi: rincian(b.text) } }
})()
const hasilCari = { items: [{ ...suaraTim[0], description: 'Suara perempuan muda yang tenang untuk cerita dan materi belajar' }, { id: 'x', name: 'Narator Berita', gender: '', description: '' }], more: true }
const cariSuara = { ...admin, 'GET /voices': { isi: suaraTim }, 'GET /admin/library': { isi: hasilCari } }
const riwayat = [
  { id: 'n', title: 'Mercusuar', mode: 'dialog', updated_at: '2026-12-24T03:00:00Z' },
  { id: 'm', title: 'Judul naskah yang sangat panjang sampai tidak muat di layar ponsel', mode: 'narasi', updated_at: '2025-11-02T03:00:00Z' },
]
const bukaDaftar = async (p: Page) => {
  if (p.viewportSize()!.width === 360) await p.getByRole('button', { name: /^\d+ dari \d+$/ }).click()
}

const bukaLaci = async (p: Page) => {
  if (p.viewportSize()!.width === 360) await p.getByRole('button', { name: 'Menu', exact: true }).click()
}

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
  'ganti password': {
    alamat: '/password',
    api: { ...masuk, 'GET /scripts': { isi: riwayat } },
    lalu: async (p) => {
      await expect(p.getByLabel('Password sekarang')).toBeVisible()
      await bukaLaci(p)
      await expect(p.getByRole('link', { name: 'Mercusuar' })).toBeVisible() // navigasi tetap ada
      await expect(p.getByRole('link', { name: 'Studio', exact: true })).not.toHaveAttribute('aria-current')
      if (p.viewportSize()!.width === 360) await p.keyboard.press('Escape')
    },
  },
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
      await expect(p.getByText('Berubah', { exact: true })).toBeVisible()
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
      await bukaLaci(p)
      await expect(p.getByRole('link', { name: /^Judul naskah/ })).toBeInViewport({ ratio: 1 })
    },
  },
  'studio, sidebar dan daftar ditutup': {
    api: studio(semua),
    lalu: async (p) => {
      if (p.viewportSize()!.width === 360) return
      await p.getByRole('button', { name: 'Ciutkan sidebar' }).click()
      await p.getByRole('button', { name: /bagian selesai$/ }).click()
      await expect(p.getByLabel('Daftar bagian')).toBeHidden()
    },
  },
  'studio, diputar': {
    api: studio(semua),
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Putar', exact: true }).click()
      await expect(p.locator('[data-aktif]')).toBeVisible()
      await p.getByRole('button', { name: 'Jeda', exact: true }).click()
      await expect(p.getByRole('button', { name: 'Sunting' })).toBeVisible()
    },
  },
  'studio, diputar tanpa sorotan': {
    api: ((n) => ({ ...studio(n), [`GET /takes/${n.segments[0].audio}`]: { isi: { words: null, peaks: [10] } } }))(naskah([bagian('selesai')])),
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Putar', exact: true }).click()
      await expect(p.getByText('Sorot kata tidak tersedia untuk bagian ini.')).toBeVisible()
      await p.getByRole('button', { name: 'Jeda', exact: true }).click()
      await expect(p.locator('[data-aktif]')).toHaveCount(0)
    },
  },
  'studio, unduhan ditahan': {
    api: studio(sebagian),
    lalu: async (p) => {
      await bukaDaftar(p)
      await p.getByRole('button', { name: 'Unduh' }).click()
      await expect(p.getByText('Masih ada 6 bagian yang belum jadi. Selesaikan dulu untuk mengunduh.')).toBeVisible()
    },
  },
  'studio, bandingkan versi': {
    api: versi,
    lalu: async (p) => {
      await bukaDaftar(p)
      await p.getByRole('button', { name: 'Tindakan untuk bagian 1' }).click()
      await p.getByRole('button', { name: 'Bandingkan versi' }).click()
      await expect(p.getByRole('radio', { name: /^Versi 3, dipakai/ })).toBeChecked()
      await expect(p.getByText('Teksnya berbeda dari naskah sekarang')).toHaveCount(1)
      await expect(p.getByRole('button', { name: 'Sedang dipakai' })).toBeInViewport({ ratio: 1 })
    },
  },
  'studio, pilih suara': {
    api: studio({ ...sebagian, voice: 'w1' }),
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Suara: Wanita Indonesia' }).click()
      await p.getByRole('button', { name: 'Putar contoh Wanita Indonesia' }).click()
      await expect(p.getByRole('button', { name: 'Hentikan contoh Wanita Indonesia' })).toBeInViewport({ ratio: 1 })
    },
  },
  'studio, pilih suara tiruan': {
    api: { ...studio({ ...sebagian, voice: 'SINTA' }), 'GET /clones': { isi: tiruan } },
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Suara: Sinta dengan nama suara yang panjang sekali' }).click()
      await expect(p.getByRole('button', { name: 'Buat suara dari rekaman' })).toBeInViewport({ ratio: 1 })
    },
  },
  'studio, suara dicabut dan contoh gagal': {
    api: { ...studio({ ...sebagian, voice: 'hilang' }), 'GET /voices/w1/sample': galat(404, 'tanpa_contoh', 'Suara ini tidak punya contoh audio.') },
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Suara: Suara dicabut' }).click()
      await p.getByRole('button', { name: 'Putar contoh Wanita Indonesia' }).click()
      await expect(p.getByRole('alert')).toHaveText('Contoh suara ini tidak bisa diputar.')
    },
  },
  'studio, versi gagal dimuat': {
    api: Object.fromEntries(Object.entries(versi).filter(([k]) => !k.startsWith('GET /segments'))),
    lalu: async (p) => {
      await bukaDaftar(p)
      await p.getByRole('button', { name: 'Tindakan untuk bagian 1' }).click()
      await p.getByRole('button', { name: 'Bandingkan versi' }).click()
      await expect(p.getByRole('dialog').getByRole('alert')).toBeVisible()
    },
  },
  dialog: {
    api: studio(dialog(['selesai', 'gagal'])),
    lalu: async (p) => {
      await expect(p.getByLabel('Teks giliran 2')).toHaveValue(isiDialog.turns[1].text)
      await expect(p.getByRole('button', { name: 'Buat audio (2 request)' })).toBeEnabled()
    },
  },
  'dialog, contoh': {
    api: { ...studio(naskah([])), 'POST /scripts': { isi: dialog() } },
    lalu: async (p) => {
      await bukaLaci(p)
      await p.getByRole('button', { name: 'Naskah baru' }).click()
      await p.getByRole('link', { name: /^Dialog/ }).click()
      await expect(p.getByRole('button', { name: 'Mulai dari kosong' })).toBeVisible()
      await expect(p.getByLabel('Teks giliran 1')).toHaveValue(/^\[cemas\]/)
    },
  },
  'dialog, mengetik': {
    api: studio(dialog()),
    lalu: async (p) => {
      await p.getByLabel('Teks giliran 2').focus()
      await expect(p.getByRole('button', { name: 'whisper' })).toBeVisible()
    },
  },
  'dialog, tag salah': {
    api: studio(dialog([], { problems: [{ code: 'belum_ditutup', tag: 'slow', part: 2, turn: 2, start: 18, end: 24 }] })),
    lalu: async (p) => {
      await expect(p.getByText('Tag <slow> di bagian 3 belum ditutup.')).toBeVisible()
      await expect(p.locator('.decoration-wavy')).toHaveText('<slow>')
    },
  },
  'dialog, daftar bagian': {
    api: studio(dialog(['selesai', 'berubah', 'antre'])),
    lalu: async (p) => {
      await bukaDaftar(p)
      await expect(p.getByLabel('Daftar bagian').getByText('Sinta')).toBeVisible()
    },
  },
  'dialog, diputar': {
    api: studio(dialog(['selesai', 'selesai', 'selesai'])),
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Putar', exact: true }).click()
      await expect(p.locator('[data-aktif]')).toBeVisible()
      await p.getByRole('button', { name: 'Jeda', exact: true }).click()
    },
  },
  'dialog, pembicara': {
    api: studio(dialog()),
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Pembicara: 2' }).click()
      await p.getByRole('button', { name: 'Tambah pembicara' }).click()
      await p.getByLabel('Pembicara 3', { exact: true }).fill('Raka')
      await p.getByRole('button', { name: 'Simpan' }).click()
      await expect(p.getByRole('alert')).toHaveText('Nama ini sudah dipakai pembicara lain.')
    },
  },
  'dialog, suara pembicara': {
    api: studio(dialog()),
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Pembicara: 2' }).click()
      await p.getByRole('button', { name: 'Suara Sinta: Suara bawaan' }).click()
      await expect(p.getByRole('button', { name: /^Pria dengan/ })).toBeInViewport({ ratio: 1 })
    },
  },
  'dialog, hapus giliran': {
    api: studio(dialog()),
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Hapus giliran 2' }).click()
      await expect(p.getByText('Hapus giliran 2 beserta teksnya?')).toBeVisible()
    },
  },
  transkripsi: {
    alamat: '/transkripsi',
    api: layarTranskrip(transkrip(['selesai', 'dibuat', 'antre'])),
    lalu: async (p) => {
      await expect(p.getByRole('link', { name: 'Rapat Senin 1 dari 3 potongan' })).toBeVisible()
      await expect(p.getByText('Rekaman dikirim ke OpenRouter dan Fish Audio.')).toBeVisible()
    },
  },
  'transkripsi, kosong': {
    alamat: '/transkripsi',
    api: { ...masuk, 'GET /scripts': { isi: [] } },
    lalu: async (p) => {
      await expect(p.getByText('Hingga 30 menit.')).toBeVisible()
      await expect(p.getByRole('button', { name: 'Rekam', exact: true })).toBeEnabled()
    },
  },
  'transkripsi, memuat': { alamat: '/transkripsi', api: { ...masuk, 'GET /scripts': { isi: [] }, 'GET /transcripts': 'gantung' }, lalu: (p) => expect(p.getByLabel('Memuat transkrip')).toBeVisible() },
  'transkripsi, gagal dimuat': {
    alamat: '/transkripsi',
    api: { ...masuk, 'GET /scripts': { isi: [] }, 'GET /transcripts': galat(500, 'server', 'Server gagal memproses permintaan ini. Coba lagi.') },
    lalu: (p) => expect(p.getByRole('alert')).toContainText('Server gagal'),
  },
  'transkripsi, siap dikirim': {
    alamat: '/transkripsi',
    api: layarTranskrip(transkrip(['selesai'])),
    lalu: async (p) => {
      await p.getByLabel('Berkas rekaman').setInputFiles({ name: 'Rapat tim.wav', mimeType: 'audio/wav', buffer: wav(311, 8000, 0.3) })
      await expect(p.getByRole('button', { name: 'Transkripsikan (2 request)' })).toBeEnabled()
    },
  },
  'transkripsi, jatah kurang': {
    alamat: '/transkripsi',
    api: { ...layarTranskrip(transkrip(['selesai'])), 'GET /me': { isi: { ...saya, used: 19 } } },
    lalu: async (p) => {
      await p.getByLabel('Berkas rekaman').setInputFiles({ name: 'Rapat tim.wav', mimeType: 'audio/wav', buffer: wav(311, 8000, 0.3) })
      await expect(p.getByText(/^Butuh 2 request, sisa jatahmu 1\. Sisanya disimpan/)).toBeVisible()
      await expect(p.getByRole('button', { name: 'Transkripsikan (1 request)' })).toBeEnabled()
    },
  },
  'transkripsi, berkas rusak': {
    alamat: '/transkripsi',
    api: layarTranskrip(transkrip(['selesai'])),
    lalu: async (p) => {
      await p.getByLabel('Berkas rekaman').setInputFiles({ name: 'catatan.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('bukan audio') })
      await expect(p.getByRole('alert')).toHaveText('Berkas ini tidak bisa dibaca. Coba MP3, WAV, atau M4A.')
    },
  },
  'transkrip, berjalan': {
    alamat: '/transkripsi/r',
    api: layarTranskrip(transkrip(['selesai', 'dibuat', 'antre'])),
    lalu: async (p) => {
      await expect(p.getByText('Menit 5–10')).toBeVisible()
      await expect(p.getByText('Ditranskripsi')).toBeVisible()
      await expect(p.getByRole('button', { name: 'Salin' })).toHaveCount(0)
    },
  },
  'transkrip, gagal sebagian': {
    alamat: '/transkripsi/r',
    api: layarTranskrip(transkrip(['selesai', 'gagal', 'selesai'])),
    lalu: async (p) => {
      await expect(p.getByText('Menit 5–10 gagal ditranskripsi. Fish Audio tidak bisa memprosesnya.')).toBeVisible()
      await expect(p.getByRole('button', { name: 'Coba lagi (1 request)' })).toBeEnabled()
    },
  },
  'transkrip, tertahan': {
    alamat: '/transkripsi/r',
    api: { ...layarTranskrip(transkrip(['selesai', 'gagal', 'tertahan'])), 'GET /me': { isi: { ...saya, used: 20 } } },
    lalu: async (p) => {
      await expect(p.getByText(/^Jatahmu hari ini habis\. .* Potongan yang sudah jadi tetap tersimpan\.$/)).toBeVisible()
      await expect(p.getByRole('button', { name: 'Lanjutkan (2 request)' })).toBeDisabled()
    },
  },
  'transkrip, selesai': {
    alamat: '/transkripsi/r',
    api: layarTranskrip(transkrip(['selesai', 'selesai', 'selesai'])),
    lalu: async (p) => {
      await expect(p.getByLabel('Teks transkrip')).toHaveValue(/potongan ke-3/)
      await expect(p.getByRole('button', { name: 'Unduh' })).toBeVisible()
    },
  },
  'transkrip, tanpa ucapan': { alamat: '/transkripsi/r', api: layarTranskrip(transkrip(['selesai'], { text: '' })), lalu: async (p) => {
      await expect(p.getByPlaceholder('Tidak ada ucapan yang terdengar di rekaman ini.')).toBeVisible()
      await expect(p.getByRole('button', { name: 'Salin' })).toHaveCount(0)
    },
  },
  'transkrip, tidak ada': { alamat: '/transkripsi/hilang', api: { ...layarTranskrip(transkrip(['selesai'])), 'GET /transcripts/hilang': galat(404, 'tidak_ada', 'Data ini tidak ditemukan. Mungkin sudah dihapus.') }, lalu: (p) => expect(p.getByRole('alert')).toContainText('tidak ditemukan') },
  'transkrip, hapus': {
    alamat: '/transkripsi/r',
    api: layarTranskrip(transkrip(['selesai'])),
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Hapus transkrip ini' }).click()
      await expect(p.getByText('Hapus transkrip "Rapat Senin"?')).toBeVisible()
    },
  },
  suara: {
    alamat: '/suara',
    api: { ...layarSuara(tiruan), 'GET /clones/RAKA/audio': galat(404, 'tidak_ada', '') },
    lalu: async (p) => {
      await expect(p.getByText('0:24, dibuat 24 Des')).toBeVisible()
      await p.getByRole('button', { name: 'Putar contoh Raka' }).click()
      await expect(p.getByRole('alert')).toHaveText('Contoh suara ini tidak bisa diputar.')
    },
  },
  'suara, kosong': {
    alamat: '/suara',
    api: layarSuara([]),
    lalu: async (p) => {
      await expect(p.getByText(/^Pagi ini aku berjalan ke pasar/)).toBeVisible()
      await expect(p.getByRole('button', { name: 'Simpan suara' })).toBeDisabled()
      await expect(p.getByRole('button', { name: 'Batal' })).toHaveCount(0)
    },
  },
  'suara, memuat': { alamat: '/suara', api: { ...layarSuara([]), 'GET /clones': 'gantung' }, lalu: (p) => expect(p.getByLabel('Memuat suara')).toBeVisible() },
  'suara, gagal dimuat': { alamat: '/suara', api: { ...layarSuara([]), 'GET /clones': galat(500, 'server', 'Server gagal memproses permintaan ini. Coba lagi.') }, lalu: (p) => expect(p.getByRole('button', { name: 'Coba lagi' })).toBeVisible() },
  'suara, siap disimpan': {
    alamat: '/suara',
    api: layarSuara(tiruan),
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Buat suara', exact: true }).click()
      await p.getByLabel('Nama suara', { exact: true }).fill('Dewi')
      await p.getByLabel('Berkas contoh suara').setInputFiles({ name: 'dewi.wav', mimeType: 'audio/wav', buffer: wav(12, 8000, 0.3) })
      await p.getByLabel(pernyataanIzin).check()
      await expect(p.getByRole('button', { name: 'Simpan suara' })).toBeEnabled()
    },
  },
  'suara, terlalu pendek': {
    alamat: '/suara',
    api: layarSuara([]),
    lalu: async (p) => {
      await p.getByLabel('Berkas contoh suara').setInputFiles({ name: 'dewi.wav', mimeType: 'audio/wav', buffer: wav(7, 8000, 0.3) })
      await expect(p.getByRole('alert')).toHaveText('Rekamannya 7 detik. Butuh minimal 10 detik.')
    },
  },
  'suara, ubah nama ditolak': {
    alamat: '/suara',
    api: { ...layarSuara(tiruan), 'PATCH /clones/RAKA': galat(400, 'nama', 'Nama suara harus 1 sampai 40 karakter.') },
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Ubah nama Raka' }).click()
      await p.getByRole('button', { name: 'Simpan' }).click()
      await expect(p.getByRole('alert')).toHaveText('Nama suara harus 1 sampai 40 karakter.')
    },
  },
  'suara, hapus': {
    alamat: '/suara',
    api: layarSuara(tiruan),
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Hapus Raka' }).click()
      await expect(p.getByText(/^Rekamannya dihapus dari server ini\. Data yang sudah dikirim/)).toBeVisible()
    },
  },
  riwayat: {
    alamat: '/riwayat',
    api: { ...layarTranskrip(transkrip(['selesai'], { created_at: '2026-12-24T04:00:00Z' })), 'GET /scripts': { isi: riwayat } },
    lalu: async (p) => {
      await expect(p.getByRole('link', { name: /Mercusuar.*Dialog.*24 Des$/ })).toBeVisible()
      await expect(p.getByRole('list', { name: 'Riwayat' }).getByRole('link')).toHaveText([/Rapat Senin.*Transkrip/, /Mercusuar/, /Wawancara/, /Judul naskah/])
    },
  },
  'riwayat, kosong': { alamat: '/riwayat', api: { ...masuk, 'GET /scripts': { isi: [] } }, lalu: (p) => expect(p.getByRole('button', { name: 'Buka Studio' })).toBeVisible() },
  'riwayat, memuat': { alamat: '/riwayat', api: { ...masuk, 'GET /scripts': 'gantung' }, lalu: (p) => expect(p.getByLabel('Memuat riwayat')).toBeVisible() },
  'riwayat, gagal': { alamat: '/riwayat', api: { ...masuk, 'GET /scripts': galat(500, 'server', 'Server gagal memproses permintaan ini. Coba lagi.') }, lalu: (p) => expect(p.getByRole('button', { name: 'Coba lagi' })).toBeVisible() },
  'riwayat, hapus': {
    alamat: '/riwayat',
    api: { ...masuk, 'GET /scripts': { isi: riwayat } },
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Hapus Mercusuar' }).click()
      await expect(p.getByText('Hapus naskah "Mercusuar"? Audionya ikut terhapus dan tidak bisa dikembalikan.')).toBeVisible()
    },
  },
  'menu akun': {
    api: studio(sebagian),
    lalu: async (p) => {
      await bukaLaci(p)
      await p.getByRole('button', { name: 'Akun raka' }).click()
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
  'admin, suara': { alamat: '/admin', api: cariSuara, lalu: (p) => expect(p.getByRole('button', { name: 'Hapus Wanita Indonesia' })).toBeVisible() },
  'admin, suara gagal dimuat': {
    alamat: '/admin',
    api: { ...admin, 'GET /voices': galat(500, 'server', 'Server gagal memproses permintaan ini. Coba lagi.') },
    lalu: (p) => expect(p.getByRole('alert')).toContainText('Server gagal'),
  },
  'admin, hapus suara': {
    alamat: '/admin',
    api: cariSuara,
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Hapus Wanita Indonesia' }).click()
      await expect(p.getByRole('button', { name: 'Hapus suara' })).toBeInViewport({ ratio: 1 })
    },
  },
  'admin, cari suara': {
    alamat: '/admin',
    api: cariSuara,
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Tambah suara' }).click()
      await expect(p.getByRole('button', { name: 'Ditambahkan: Wanita Indonesia' })).toBeDisabled()
      await expect(p.getByRole('button', { name: 'Tambah: Narator Berita' })).toBeEnabled()
    },
  },
  'admin, cari suara tanpa hasil': {
    alamat: '/admin',
    api: { ...cariSuara, 'GET /admin/library': { isi: { items: [], more: false } } },
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Tambah suara' }).click()
      await expect(p.getByText('Tidak ada suara yang cocok.')).toBeVisible()
    },
  },
  'admin, cari suara gagal': {
    alamat: '/admin',
    api: { ...cariSuara, 'GET /admin/library': galat(502, 'pustaka', 'Pustaka Fish Audio tidak bisa dihubungi. Coba lagi sebentar lagi.') },
    lalu: async (p) => {
      await p.getByRole('button', { name: 'Tambah suara' }).click()
      await expect(p.getByRole('dialog').getByRole('alert')).toContainText('Pustaka Fish Audio')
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
    await telusuri(page)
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
