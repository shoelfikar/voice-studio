import { expect, test, type Locator, type Page } from '@playwright/test'
import { teksBaca, type Dialog } from '../src/naskah'
import { akun, bagian, dialog, galat, isiDialog, kirimAudio, masuk, naskah, rincian, studio, tiru } from './tiru'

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
  await expect(page.getByText('Sisa 17 request').filter({ visible: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Membuat audio…' })).toBeVisible()

  s.n.segments = s.n.segments.map((b, i) => (i === 1 ? { ...b, status: 'gagal', error: 'tanpa_jawaban' } : { ...b, status: 'selesai', ready: true, audio: `t${i}` }))
  await isi.pressSequentially(' Empat', { delay: 50 })
  await isi.blur()
  await expect(page.getByRole('button', { name: '1 gagal' })).toBeVisible()
  await expect(isi).toHaveValue('Satu.\n\nDua.\n\nTiga. Empat')
  await expect.poll(() => s.n.body).toBe('Satu.\n\nDua.\n\nTiga. Empat')
})

test('membuat ulang satu bagian mengirim satu request', async ({ page }) => {
  const s = await server(page, 'Satu.\n\nDua.')
  s.n.segments = s.n.segments.map((b, i) => ({ ...b, status: 'selesai', ready: true, audio: `t${i}` }))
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

const bukaLaci = async (page: Page) => {
  if (page.viewportSize()!.width === 360) await page.getByRole('button', { name: 'Menu', exact: true }).click()
}
const bukaDaftar = async (page: Page) => {
  if (page.viewportSize()!.width === 360) await page.getByRole('button', { name: /^\d+ dari \d+$/ }).click()
}
const pita = (page: Page) => page.getByRole('slider', { name: 'Posisi putar' })

test('memutar bagian, berpindah, lalu menjeda', async ({ page }) => {
  await tiru(page, studio(naskah([bagian('selesai'), bagian('selesai')])))
  await page.goto('/')
  await bukaDaftar(page)
  await page.getByRole('button', { name: 'Putar bagian 1' }).click()
  await expect(page.getByRole('button', { name: 'Jeda bagian 1' })).toBeVisible()
  await page.getByRole('button', { name: 'Putar bagian 2' }).click()
  await expect(page.getByRole('button', { name: 'Jeda bagian 2' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Putar bagian 1' })).toBeVisible()
  await page.getByRole('button', { name: 'Jeda bagian 2' }).click()
  await expect(page.getByRole('button', { name: 'Putar bagian 2' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

type Bingkai = { jam: number; audio: string; detik: number; kata: string; pita: string }
/** Mencatat posisi audio dan kata yang menyala di tiap bingkai layar, supaya hasilnya tidak bergantung pada kecepatan komputer. */
async function catat(page: Page) {
  await page.locator('audio').evaluate((a: HTMLAudioElement) => {
    const isi: Bingkai[] = []
    Object.assign(window, { bingkai: isi })
    const ikuti = () => {
      const pita = document.querySelector('[role=slider][aria-valuetext]')?.getAttribute('aria-valuetext') ?? ''
      isi.push({ jam: performance.now() / 1000, audio: a.src.split('/').at(-2) ?? '', detik: a.currentTime, kata: document.querySelector('[data-aktif]')?.textContent ?? '', pita })
      requestAnimationFrame(ikuti)
    }
    ikuti()
  })
  return () => page.evaluate(() => (window as unknown as { bingkai: Bingkai[] }).bingkai)
}

test('sorotan mengikuti audio, klik kata melompat, dan bagian yang belum jadi dilewati', async ({ page }) => {
  test.setTimeout(60_000)
  const n = naskah([bagian('selesai'), bagian('gagal'), bagian('selesai', 'Satu dua tiga empat lima enam tujuh delapan sembilan sepuluh sebelas duabelas tigabelas empatbelas.')])
  await tiru(page, studio(n))
  await page.goto('/')
  const bingkai = await catat(page)
  const [satu, , tiga] = n.segments
  await page.getByRole('button', { name: 'Putar', exact: true }).click()
  const aktif = page.locator('[data-aktif]')
  await expect(page.getByLabel('Isi naskah')).toBeHidden()
  await page.getByText('siapa', { exact: true }).first().click()
  let dari = 0
  /** Menunggu bingkai yang cocok, sesudah bingkai yang ditemukan sebelumnya. */
  const pernah = async (cocok: (b: Bingkai) => boolean) => {
    const cari = async () => (await bingkai()).findIndex((b, i) => i >= dari && cocok(b))
    await expect.poll(cari, { timeout: 20_000 }).toBeGreaterThanOrEqual(0)
    dari = await cari()
  }
  await pernah((b) => b.kata === 'yang')

  // Dua detik sebelum akhir bagian 1, lalu dibiarkan berpindah sendiri ke bagian 3.
  await pita(page).focus()
  await page.keyboard.press('Home')
  await pernah((b) => b.pita === '0:00, bagian 1')
  await page.keyboard.press('ArrowRight')
  await pernah((b) => /^0:0[56], bagian 1$/.test(b.pita))
  await pernah((b) => /bagian 3$/.test(b.pita) && b.kata === 'dua')
  await page.getByRole('button', { name: 'Jeda', exact: true }).click()

  const semua = await bingkai()
  const lompat = semua.findIndex((b) => b.kata === 'siapa')
  // Audio tidak bisa maju lebih cepat daripada jam, kecuali karena melompat.
  expect(semua.slice(1, lompat + 1).some((b, i) => b.detik - semua[i].detik > b.jam - semua[i].jam + 0.3)).toBe(true)
  expect(semua.filter((b) => /bagian 2/.test(b.pita))).toEqual([])
  // Kata yang menyala harus kata di posisi audio itu; tampilannya boleh tertinggal paling banyak dua bingkai.
  const kata = Object.fromEntries([satu, tiga].map((b) => [b.audio, { teks: teksBaca(b.text).split(/\s+/), words: rincian(b.text).words! }]))
  const pada = ({ audio, detik }: Bingkai) => kata[audio]?.teks[kata[audio].words.findLastIndex((w) => w.start <= detik)]
  const meleset = semua.slice(2).filter((b, i) => b.kata && ![semua[i], semua[i + 1], b].some((x) => pada(x) === b.kata))
  expect(meleset).toEqual([])
  expect(semua.filter((b) => b.kata).length).toBeGreaterThan(30)

  await page.keyboard.press('Tab')
  await page.keyboard.press('End')
  await expect(pita(page)).toHaveAttribute('aria-valuetext', '0:14, bagian 3')
  await expect(aktif).toHaveText('empatbelas.')

  await page.getByRole('button', { name: 'Sunting' }).click()
  await expect(page.getByLabel('Isi naskah')).toBeFocused()
})

test('menggeser pita berpindah bagian, dan bagian yang belum jadi dilewati', async ({ page }) => {
  await tiru(page, studio(naskah([bagian('selesai'), bagian('belum'), bagian('selesai')])))
  await page.goto('/')
  const k = (await pita(page).boundingBox())!
  const titik = (f: number) => [k.x + k.width * f, k.y + k.height / 2] as const
  await page.mouse.click(...titik(0.5))
  await expect(pita(page)).toHaveAttribute('aria-valuetext', '0:07, bagian 3')
  await page.mouse.move(...titik(0.9))
  await page.mouse.down()
  await page.mouse.move(...titik(0.17), { steps: 4 })
  await page.mouse.up()
  await expect(pita(page)).toHaveAttribute('aria-valuetext', /^0:0[34], bagian 1$/)
  await expect(page.getByRole('button', { name: 'Putar', exact: true })).toBeVisible() // masih dijeda
})

test('undo tetap utuh setelah audio diputar', async ({ page }) => {
  await tiru(page, { ...studio(naskah([bagian('selesai', 'Satu dua.')])), 'PUT /scripts/n': { isi: naskah([bagian('selesai', 'Satu dua.')]) } })
  await page.goto('/')
  await pilih(page, 'dua')
  await page.keyboard.type('tiga')
  await page.getByLabel('Isi naskah').blur()
  await page.getByRole('button', { name: 'Putar', exact: true }).click()
  await page.getByRole('button', { name: 'Sunting' }).click()
  await expect(page.getByLabel('Isi naskah')).toBeFocused()
  for (let i = 0; i < 6; i++) await page.keyboard.press(`${mod}+z`)
  await expect(page.getByLabel('Isi naskah')).toHaveValue('Satu dua.')
})

test('mengunduh hasil gabungan, dan error server tidak tersimpan sebagai berkas', async ({ page }) => {
  await tiru(page, studio(naskah([bagian('selesai')])))
  let ok = false
  await page.route('**/api/scripts/n/audio', (r) =>
    ok
      ? kirimAudio(r, 1)
      : r.fulfill({ status: 409, json: galat(409, 'sample_rate_beda', 'Kualitas audio berbeda.').isi }),
  )
  await page.goto('/')
  await bukaDaftar(page)
  await page.getByRole('button', { name: 'Unduh' }).click()
  await expect(page.getByRole('alert')).toHaveText('Kualitas audio berbeda.')
  ok = true
  const berkas = page.waitForEvent('download') // request unduhan tidak lewat page.route, jadi namanya diuji di Go
  await page.getByRole('button', { name: 'Unduh' }).click()
  expect(new URL((await berkas).url()).pathname).toBe('/api/scripts/n/audio')
})

test('membandingkan versi di tempat yang sama, lalu memakainya', async ({ page }) => {
  const b = { ...bagian('selesai', 'Satu dua tiga.'), versions: 2 }
  const v = (id: string, duration_ms: number) => ({ id, text: b.text, voice_name: 'Suara bawaan', speed: 1, duration_ms })
  let kirim: unknown
  await tiru(page, { ...studio(naskah([b])), [`GET /segments/${b.id}/takes`]: { isi: [v('lama', 3700), v(b.audio, 7400)] }, 'GET /takes/lama': { isi: rincian(b.text) } })
  await page.route('**/api/takes/lama/audio', (r) => kirimAudio(r, 3.7))
  await page.route('**/selected-take', (r) => {
    kirim = r.request().postDataJSON()
    return r.fulfill({ json: naskah([{ ...b, audio: 'lama', duration_ms: 3700 }]) })
  })
  await page.goto('/')
  await bukaDaftar(page)
  await page.getByRole('button', { name: 'Tindakan untuk bagian 1' }).click()
  await page.getByRole('button', { name: 'Bandingkan versi' }).click()
  const posisi = page.getByRole('slider', { name: 'Posisi putar versi' })
  await posisi.focus()
  await page.keyboard.press('ArrowRight')
  await expect(posisi).toHaveAttribute('aria-valuetext', '0:05')
  await page.getByRole('radio', { name: /^Versi 1/ }).check()
  await expect(posisi).toHaveAttribute('aria-valuetext', '0:02') // 5 dari 7,4 detik setara 2,5 dari 3,7 detik
  await page.getByRole('button', { name: 'Putar versi lain dari sini' }).click()
  await expect(page.getByRole('radio', { name: /^Versi 2, dipakai/ })).toBeChecked()
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Jeda' })).toBeVisible()
  await expect(posisi).toHaveAttribute('aria-valuetext', /0:0[56]/)
  await page.getByRole('button', { name: 'Putar versi lain dari sini' }).click()
  await page.getByRole('button', { name: 'Pakai versi ini' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(kirim).toEqual({ take_id: 'lama' })
  await expect(pita(page)).toHaveAttribute('aria-valuemax', '4')
})

test('menyunting dialog: giliran, pembicara, dan tag', async ({ page }) => {
  const kirim: { dialog: Dialog }[] = []
  await tiru(page, studio(dialog()))
  await page.route('**/api/scripts/n', (r) => {
    if (r.request().method() !== 'PUT') return r.fallback()
    kirim.push(r.request().postDataJSON())
    return r.fulfill({ json: dialog([], { dialog: kirim.at(-1)!.dialog }) })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Tambah giliran' }).click()
  const empat = page.getByLabel('Teks giliran 4')
  await expect(empat).toBeFocused()
  await expect(page.getByLabel('Pembicara giliran 4')).toHaveValue('1') // bergantian: Raka, Sinta, Raka, Sinta
  await page.keyboard.type('Baik')
  await page.keyboard.press('Shift+Home')
  await page.getByRole('button', { name: 'soft' }).click()
  await expect(empat).toHaveValue('<soft>Baik</soft>')

  // Menghapus giliran di atasnya tidak memindahkan isi yang lain.
  await page.getByRole('button', { name: 'Hapus giliran 1' }).click()
  await page.getByRole('button', { name: 'Hapus', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByLabel('Teks giliran 3')).toHaveValue('<soft>Baik</soft>')

  await page.getByRole('button', { name: 'Pembicara: 2' }).click()
  await page.getByLabel('Pembicara 1', { exact: true }).fill('Bima')
  await page.getByRole('button', { name: 'Tambah pembicara' }).click()
  await page.getByRole('button', { name: 'Simpan' }).click()
  await page.getByLabel('Pembicara giliran 1').selectOption('Pembicara 3')
  await expect
    .poll(() => kirim.at(-1)?.dialog)
    .toEqual({
      speakers: [{ name: 'Bima' }, { name: 'Sinta' }, { name: 'Pembicara 3' }],
      turns: [{ ...isiDialog.turns[1], speaker: 2 }, isiDialog.turns[2], { speaker: 1, text: '<soft>Baik</soft>' }],
    })

  // Pembicara yang tidak dipakai bisa dihapus, dan nomor giliran lain menyesuaikan.
  await page.getByRole('button', { name: 'Pembicara: 3' }).click()
  await expect(page.getByRole('button', { name: /^Hapus pembicara/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByLabel('Pembicara giliran 2').selectOption('Sinta')
  await page.getByRole('button', { name: 'Pembicara: 3' }).click()
  await page.getByRole('button', { name: 'Hapus pembicara 1' }).click()
  await page.getByRole('button', { name: 'Simpan' }).click()
  await expect.poll(() => kirim.at(-1)?.dialog.turns.map((g) => g.speaker)).toEqual([1, 0, 0])
  await expect(page.getByLabel('Pembicara giliran 1').locator('option:checked')).toHaveText('Pembicara 3')
})

test('membuka naskah dari riwayat, dan memuat ulang tetap di naskah itu', async ({ page }) => {
  const m = naskah([bagian('selesai', 'Naskah kedua.')], { id: 'm', title: 'Kedua' })
  await tiru(page, { ...studio(naskah([bagian('belum', 'Naskah pertama.')])), 'GET /scripts': { isi: ['n', 'm'].map((id) => ({ id, title: id, mode: 'narasi', updated_at: '2026-12-24T03:00:00Z' })) }, 'GET /scripts/m': { isi: m } })
  await page.goto('/riwayat')
  await page.getByRole('link', { name: /^m.*Narasi/ }).click()
  const isi = page.getByLabel('Isi naskah')
  await expect(isi).toHaveValue('Naskah kedua.')
  await page.reload()
  await expect(isi).toHaveValue('Naskah kedua.')
  await bukaLaci(page)
  await page.getByRole('link', { name: 'n', exact: true }).click()
  await expect(isi).toHaveValue('Naskah pertama.')
  expect(new URL(page.url()).pathname).toBe('/naskah/n')
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Riwayat' })).toBeVisible()
})

test('membuka naskah lain dari sidebar menyimpan suntingan dulu, dan permintaan terakhir yang dipakai', async ({ page }) => {
  const isi = page.getByLabel('Isi naskah')
  const kirim: string[] = []
  const lain = (id: string) => naskah([bagian('belum', `Naskah ${id}.`)], { id, title: id })
  await tiru(page, { ...studio(lain('a')), 'GET /scripts': { isi: ['a', 'b', 'c'].map(lain) }, 'GET /scripts/c': { isi: lain('c') } })
  await page.route('**/api/scripts/a', (route) => {
    if (route.request().method() !== 'PUT') return route.fallback()
    kirim.push(route.request().postDataJSON().body)
    return route.fulfill({ json: naskah([bagian('belum', kirim.at(-1))], { id: 'a', title: 'a' }) })
  })
  let lepasB = () => {}
  await page.route('**/api/scripts/b', async (route) => {
    await new Promise<void>((r) => (lepasB = r))
    await route.fulfill({ json: lain('b') })
  })
  await page.goto('/')
  await isi.fill('Naskah a, disunting.')
  const buka = async (nama: string) => {
    await bukaLaci(page)
    await page.getByRole('link', { name: nama, exact: true }).click()
  }
  const mintaB = page.waitForRequest('**/api/scripts/b')
  await buka('b')
  await mintaB
  expect(kirim).toEqual(['Naskah a, disunting.'])
  await buka('c')
  await expect(isi).toHaveValue('Naskah c.')
  const jawabB = page.waitForResponse('**/api/scripts/b')
  lepasB()
  await jawabB
  await page.waitForTimeout(100)
  await expect(isi).toHaveValue('Naskah c.')
  expect(new URL(page.url()).pathname).toBe('/naskah/c')
})

test('naskah baru dari halaman lain, tanpa membuka naskah lama', async ({ page }) => {
  const kirim: string[] = []
  await tiru(page, studio(naskah([bagian('belum', 'Lama.')])))
  await page.route('**/api/scripts', (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    kirim.push(route.request().postDataJSON().body)
    return route.fulfill({ json: naskah([bagian('belum', kirim.at(-1))], { id: 'baru', title: kirim.at(-1) }) })
  })
  await page.goto('/riwayat')
  await expect(page.getByRole('heading', { name: 'Riwayat' })).toBeVisible()
  await bukaLaci(page)
  await page.getByRole('button', { name: 'Naskah baru' }).click()
  await page.getByRole('link', { name: /^Narasi/ }).last().click()
  await expect(page.getByLabel('Isi naskah')).toHaveValue('')
  await page.getByLabel('Isi naskah').fill('Pertama kali.')
  await expect.poll(() => new URL(page.url()).pathname).toBe('/naskah/baru')
  await expect(page.getByRole('heading', { name: 'Pertama kali.' })).toBeVisible()
  await expect(page.getByLabel('Isi naskah')).toBeFocused()
  expect(kirim).toEqual(['Pertama kali.'])
})

test('sidebar dan daftar bagian yang ditutup tetap tertutup setelah dimuat ulang', async ({ page }) => {
  test.skip(page.viewportSize()!.width === 360, 'hanya ada di laptop')
  await tiru(page, studio(naskah([bagian('gagal')])))
  await page.goto('/')
  await page.getByRole('button', { name: 'Ciutkan sidebar' }).click()
  await page.getByRole('button', { name: '0 dari 1 bagian selesai' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Lebarkan sidebar' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Riwayat' })).toBeVisible()
  await expect(page.getByLabel('Daftar bagian')).toBeHidden()
  await page.getByRole('button', { name: '1 gagal' }).click()
  await expect(page.getByLabel('Daftar bagian')).toBeVisible()
})

test('suntingan yang belum tersimpan ikut tersimpan saat pindah ke Riwayat', async ({ page }) => {
  const s = await server(page, 'Satu.')
  await page.getByLabel('Isi naskah').fill('Satu dua.')
  await page.evaluate(() => (history.pushState(null, '', '/riwayat'), dispatchEvent(new PopStateEvent('popstate'))))
  await expect(page.getByRole('heading', { name: 'Riwayat' })).toBeVisible()
  await expect.poll(() => s.n.body).toBe('Satu dua.')
  await page.goBack()
  await expect(page.getByLabel('Isi naskah')).toHaveValue('Satu dua.')
})

test('memilih suara: narasi untuk seluruh naskah, dialog untuk tiap pembicara', async ({ page }) => {
  const kirim: { voice?: string; dialog?: Dialog }[] = []
  const buka = async (n: ReturnType<typeof naskah>) => {
    await tiru(page, studio(n))
    await page.route('**/api/scripts/n', (route) => {
      if (route.request().method() !== 'PUT') return route.fallback()
      kirim.push(route.request().postDataJSON())
      return route.fulfill({ json: { ...n, ...route.request().postDataJSON() } })
    })
    await page.goto('/')
  }
  await buka(naskah([bagian('selesai')]))
  const contoh = page.waitForRequest('**/api/voices/w1/sample')
  await page.getByRole('button', { name: 'Suara: Suara bawaan' }).click()
  await page.getByRole('button', { name: 'Putar contoh Wanita Indonesia' }).click()
  await contoh
  await expect(page.getByRole('button', { name: 'Hentikan contoh Wanita Indonesia' })).toBeVisible() // mendengar contoh tidak menutup menu
  await page.getByRole('button', { name: /^Wanita Indonesia/ }).click()
  await expect(page.getByRole('button', { name: 'Suara: Wanita Indonesia' })).toBeVisible()
  await expect.poll(() => kirim.at(-1)?.voice).toBe('w1')

  await buka(dialog())
  await page.getByRole('button', { name: 'Pembicara: 2' }).click()
  await page.getByRole('button', { name: 'Suara Sinta: Suara bawaan' }).click()
  await page.getByRole('button', { name: /^Wanita Indonesia/ }).click()
  await page.getByRole('button', { name: 'Simpan' }).click()
  await expect.poll(() => kirim.at(-1)?.dialog?.speakers.map((s) => s.voice ?? '')).toEqual(['', 'w1'])
})

test('admin mencari dan menambah suara', async ({ page }) => {
  const suara = { id: 'x', name: 'Narator Berita', gender: 'male', description: '' }
  await tiru(page, { ...masuk, 'GET /voices': { isi: [] }, 'GET /admin/users': { isi: [] }, 'GET /admin/quota': { isi: { account: null, held: '' } }, 'GET /admin/library': { isi: { items: [suara], more: false } }, 'POST /admin/voices': { isi: [suara] } })
  await page.goto('/admin')
  await page.getByRole('button', { name: 'Tambah suara' }).click()
  await page.getByLabel('Cari nama suara').fill('narator')
  const cari = page.waitForRequest((r) => r.url().includes('/admin/library?q=narator&'))
  await page.keyboard.press('Enter')
  await cari
  const tambah = page.waitForRequest((r) => r.method() === 'POST')
  await page.getByRole('button', { name: 'Tambah: Narator Berita' }).click()
  expect((await tambah).postDataJSON()).toEqual({ id: 'x' })
  await expect(page.getByRole('button', { name: 'Ditambahkan: Narator Berita' })).toBeDisabled()
  await page.getByRole('button', { name: 'Selesai' }).click()
  await expect(page.getByLabel('Suara tim').getByText('Narator Berita')).toBeVisible()
})

test('ponsel: judul memakai ruang kosong, dan pemutar menyatu dengan tombol di bawahnya', async ({ page }) => {
  test.skip(page.viewportSize()!.width !== 360, 'susunan ini hanya ada di ponsel')
  await tiru(page, studio(naskah([bagian('selesai'), bagian('belum')], { title: 'Mercusuar di ujung teluk' })))
  await page.goto('/')
  const judul = page.getByRole('heading', { name: 'Mercusuar di ujung teluk' })
  const utuh = () => judul.evaluate((e) => e.scrollWidth <= e.clientWidth)
  const kotak = async (l: Locator) => (await l.boundingBox())!
  const naskahnya = await kotak(page.getByLabel('Isi naskah'))
  expect(await utuh()).toBe(true)

  await page.getByRole('button', { name: 'Putar', exact: true }).click()
  const baca = await kotak(page.getByLabel('Naskah yang diputar'))
  expect([baca.y, baca.height]).toEqual([naskahnya.y, naskahnya.height]) // memutar tidak menggeser naskah atau tombol putar
  expect(await utuh()).toBe(true)
  const pemutar = await kotak(page.getByLabel('Pemutar', { exact: true }))
  expect((await kotak(page.getByRole('button', { name: /^Buat audio/ }))).y - pemutar.y - pemutar.height).toBeLessThanOrEqual(8)

  await expect(page.locator('[class*="grid-area:setelan"] svg:visible')).toHaveCount(1) // hanya pensil Sunting; panah pilihan ikut tersembunyi
  await expect(page.getByLabel('Kecepatan')).toBeHidden()
  await page.getByRole('button', { name: 'Sunting' }).click()
  await expect(page.getByLabel('Kecepatan')).toBeVisible()
})

test('tombol Buat audio tetap dekat naskah, dan naskah panjang bergulir di atasnya', async ({ page }) => {
  test.skip(page.viewportSize()!.width === 360, 'di ponsel tombolnya selalu di bawah, dekat ibu jari')
  await server(page, 'Halo.')
  const isi = page.getByLabel('Isi naskah')
  const tombol = page.getByRole('button', { name: /^Buat audio/ })
  const atas = async () => (await tombol.boundingBox())!.y
  const pendek = await atas()
  expect(pendek).toBeLessThan(300)
  await isi.fill(Array.from({ length: 6 }, () => 'Satu baris.').join('\n\n'))
  expect(await atas()).toBeGreaterThan(pendek) // turun mengikuti teks
  await isi.fill(Array.from({ length: 80 }, () => 'Satu baris.').join('\n\n'))
  await expect(tombol).toBeInViewport({ ratio: 1 })
  const kotak = (await isi.boundingBox())!
  expect((await atas()) - (kotak.y + kotak.height)).toBeLessThan(10)
  await isi.press('ControlOrMeta+End')
  expect(await isi.evaluate((e: HTMLTextAreaElement) => [e.scrollTop > 0, e.previousElementSibling!.scrollTop === e.scrollTop])).toEqual([true, true])
})
