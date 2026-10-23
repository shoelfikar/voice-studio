import type { Page } from '@playwright/test'
import type { Akun } from '../src/api'
import type { Bagian, Naskah } from '../src/naskah'

export const akun = (id: number, username: string, isi: Partial<Akun> = {}): Akun => ({ id, username, is_admin: false, must_change_password: false, daily_limit: 20, disabled: false, used: 0, ...isi })
export const saya = akun(1, 'raka', { is_admin: true, used: 11 })

export type Jawab = { status?: number; isi?: unknown }
export const galat = (status: number, code: string, message: string): Jawab => ({ status, isi: { error: { code, message } } })

/** Menjawab "METODE /jalur" dengan data tiruan. Request lain gagal supaya tidak ada yang terlewat. */
export async function tiru(page: Page, jawaban: Record<string, Jawab | 'gantung'>) {
  await page.route('**/api/**', (route) => {
    const r = route.request()
    const j = jawaban[`${r.method()} ${new URL(r.url()).pathname.replace('/api', '')}`]
    if (j === 'gantung') return
    if (!j) return route.abort()
    return route.fulfill({ status: j.status ?? 200, json: j.isi })
  })
}

export const masuk = { 'GET /me': { isi: saya } }

let nomor = 0
const alasan: Partial<Record<Bagian['status'], string>> = { gagal: 'layanan', tertahan: 'jatah_pribadi' }
export const bagian = (status: Bagian['status'], text = '<slow>Lampu mercusuar berputar pelan,</slow> seolah menghitung siapa yang masih menunggu.'): Bagian => {
  const id = `b${++nomor}`
  return { id, text, status, error: alasan[status] ?? '', audio: status === 'selesai' || status === 'berubah' ? `t${id}` : '', duration_ms: 7400 }
}
export const naskah = (segments: Bagian[], isi: Partial<Naskah> = {}): Naskah => ({ id: 'n', title: 'Mercusuar', body: segments.map((b) => b.text).join('\n\n'), speed: 1, segments, problems: [], ...isi })
export const studio = (n: Naskah): Record<string, Jawab> => ({ ...masuk, 'GET /scripts': { isi: [{ id: n.id, title: n.title }] }, [`GET /scripts/${n.id}`]: { isi: n } })
