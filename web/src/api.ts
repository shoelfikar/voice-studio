export type Akun = {
  id: number
  username: string
  is_admin: boolean
  must_change_password: boolean
  daily_limit: number
  disabled: boolean
  used: number
}

export const sisaJatah = (a: Akun) => Math.max(0, a.daily_limit - a.used)

/** Kuota harian seluruh akun OpenRouter. held adalah alasan penahanan yang hanya bisa diselesaikan admin. */
export type KuotaAkun = { account: { limit: number; used: number } | null; held: '' | 'batas_key' | 'key_ditolak' | 'model_hilang' }

export class Galat extends Error {
  constructor(
    readonly status: number,
    readonly kode: string,
    pesan: string,
  ) {
    super(pesan)
  }
}

/** Memanggil API. Semua kegagalan dilempar sebagai Galat dengan pesan yang siap ditampilkan. */
export async function api<T = void>(metode: string, jalur: string, isi?: object | FormData): Promise<T> {
  const r = await minta(metode, jalur, isi)
  return r.status === 204 ? (undefined as T) : r.json()
}

/** Mengunduh berkas. Jawabannya diperiksa dulu, supaya pesan error tidak ikut tersimpan sebagai berkas. */
export async function unduh(jalur: string) {
  const r = await minta('GET', jalur)
  await r.body?.cancel()
  const a = document.createElement('a')
  a.href = '/api' + jalur
  a.download = ''
  a.click()
}

async function minta(metode: string, jalur: string, isi?: object | FormData): Promise<Response> {
  let r: Response
  try {
    r = await fetch('/api' + jalur, { method: metode, body: isi instanceof FormData ? isi : isi && JSON.stringify(isi) })
  } catch {
    throw new Galat(0, 'jaringan', 'Tidak bisa terhubung ke server. Coba lagi.')
  }
  if (r.ok) return r
  const e = await r.json().catch(() => null)
  const g = new Galat(r.status, e?.error?.code ?? 'server', e?.error?.message ?? 'Server gagal memproses permintaan ini. Coba lagi.')
  if (jalur !== '/me' && (g.kode === 'belum_masuk' || g.kode === 'wajib_ganti_password')) dispatchEvent(new Event('sesi-berubah'))
  throw g
}

export const pesan = (e: unknown) => (e instanceof Error ? e.message : String(e))
