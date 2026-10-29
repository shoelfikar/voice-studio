import type { Page, Route } from '@playwright/test'
import type { Akun } from '../src/api'
import { teksBaca, type Bagian, type Dialog, type Naskah } from '../src/naskah'
import type { Rincian } from '../src/pemutar'
import type { Suara } from '../src/suara'

export const akun = (id: number, username: string, isi: Partial<Akun> = {}): Akun => ({ id, username, is_admin: false, must_change_password: false, daily_limit: 20, disabled: false, used: 0, ...isi })
export const saya = akun(1, 'raka', { is_admin: true, used: 11 })

export type Jawab = { status?: number; isi?: unknown }
export const galat = (status: number, code: string, message: string): Jawab => ({ status, isi: { error: { code, message } } })

/** WAV hening. */
function wav(detik: number) {
  const n = Math.round(detik * 44100) * 2
  const b = Buffer.alloc(44 + n)
  b.write('RIFF')
  b.writeUInt32LE(36 + n, 4)
  b.write('WAVEfmt ', 8)
  ;[16, 1 | (1 << 16), 44100, 88200, 2 | (16 << 16)].forEach((v, i) => b.writeUInt32LE(v, 16 + i * 4))
  b.write('data', 36)
  b.writeUInt32LE(n, 40)
  return b
}

/** Mengirim audio dengan dukungan Range seperti server asli; tanpa itu Chromium tidak bisa melompat. */
export function kirimAudio(route: Route, detik: number) {
  const b = wav(detik)
  const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers()['range'] ?? '')
  if (!m) return route.fulfill({ contentType: 'audio/wav', headers: { 'Accept-Ranges': 'bytes' }, body: b })
  const [dari, sampai] = [Number(m[1]), m[2] ? Number(m[2]) : b.length - 1]
  return route.fulfill({ status: 206, contentType: 'audio/wav', headers: { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${dari}-${sampai}/${b.length}` }, body: b.subarray(dari, sampai + 1) })
}

/** Menjawab "METODE /jalur" dengan data tiruan. Request lain gagal supaya tidak ada yang terlewat. */
export async function tiru(page: Page, jawaban: Record<string, Jawab | 'gantung'>) {
  await page.route('**/api/**', (route) => {
    const r = route.request()
    const jalur = new URL(r.url()).pathname.replace('/api', '')
    const j = jawaban[`${r.method()} ${jalur}`]
    if (/^\/(admin\/library|voices)\/\w+\/sample$/.test(jalur) && !j) return kirimAudio(route, 3)
    if (!j && /^\/takes\/\w+\/audio$/.test(jalur)) return kirimAudio(route, 7.4)
    if (j === 'gantung') return
    if (!j) return route.abort()
    return route.fulfill({ status: j.status ?? 200, json: j.isi })
  })
}

export const suaraTim: Suara[] = [
  { id: 'w1', name: 'Wanita Indonesia', gender: 'female' },
  { id: 'p1', name: 'Pria dengan nama suara yang panjang sekali', gender: 'male' },
]
export const masuk = { 'GET /me': { isi: saya }, 'GET /voices': { isi: suaraTim } }

let nomor = 0
const alasan: Partial<Record<Bagian['status'], string>> = { gagal: 'layanan', tertahan: 'jatah_pribadi' }
export const bagian = (status: Bagian['status'], text = '<slow>Lampu mercusuar berputar pelan,</slow> seolah menghitung siapa yang masih menunggu.'): Bagian => {
  const id = `b${++nomor}`
  const ada = status === 'selesai' || status === 'berubah'
  return { id, text, speaker: '', status, error: alasan[status] ?? '', audio: ada ? `t${id}` : '', ready: status === 'selesai', versions: ada ? 1 : 0, duration_ms: 7400 }
}
export const naskah = (segments: Bagian[], isi: Partial<Naskah> = {}): Naskah => ({ id: 'n', title: 'Mercusuar', updated_at: '2026-12-24T03:00:00Z', mode: 'narasi', body: segments.map((b) => b.text).join('\n\n'), speed: 1, segments, problems: [], ...isi })
export const studio = (n: Naskah): Record<string, Jawab> => ({ ...masuk, 'GET /scripts': { isi: [{ id: n.id, title: n.title }] }, [`GET /scripts/${n.id}`]: { isi: n }, ...Object.fromEntries(n.segments.filter((b) => b.ready).map((b) => [`GET /takes/${b.audio}`, { isi: rincian(b.text) }])) })
/** Satu kata tiap setengah detik. */
export const rincian = (teks: string): Rincian => ({
  words: teksBaca(teks)
    .split(/\s+/)
    .map((k, i) => ({ text: k.replace(/[^\p{L}\p{N}]/gu, ''), start: i / 2, end: i / 2 + 0.4 })),
  peaks: Array.from({ length: 200 }, (_, i) => Math.round(30 + 25 * Math.sin(i / 3) * Math.cos(i / 17))),
})

export const isiDialog: Dialog = {
  speakers: [{ name: 'Raka' }, { name: 'Sinta' }],
  turns: [
    { speaker: 0, text: '[cemas] Kamu yakin ayahmu lewat timur?' },
    { speaker: 1, text: 'Yakin. Dia selalu lewat sana, bahkan saat ombaknya setinggi rumah dan semua orang memilih pulang.' },
    { speaker: 0, text: 'Kalau begitu kita <slow>tunggu</slow> sampai pagi.' },
  ],
}
export const dialog = (status: Bagian['status'][] = [], isi: Partial<Naskah> = {}) =>
  naskah(
    isiDialog.turns.map((g, i) => ({ ...bagian(status[i] ?? 'belum', g.text), speaker: isiDialog.speakers[g.speaker].name })),
    { mode: 'dialog', body: '', dialog: isiDialog, ...isi },
  )
