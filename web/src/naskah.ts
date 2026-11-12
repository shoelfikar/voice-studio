export type StatusBagian = 'belum' | 'berubah' | 'antre' | 'dibuat' | 'selesai' | 'gagal' | 'tertahan'
/** ready berarti audio terpilih cocok dengan teks dan suaranya, juga saat versi barunya sedang dibuat. */
export type Bagian = { id: string; text: string; speaker: string; voice?: string; status: StatusBagian; error: string; audio: string; ready: boolean; versions: number; duration_ms: number }
/** start dan end adalah posisi di naskah atau gilirannya; part dan turn dihitung mulai 0. */
export type Masalah = { code: 'belum_ditutup' | 'tanpa_pembuka' | 'token_terlarang' | 'tanpa_kata'; tag: string; part: number; turn: number; start: number; end: number }
export type Giliran = { speaker: number; text: string }
export type Dialog = { speakers: { name: string; voice?: string }[]; turns: Giliran[] }
/** Isi yang disunting: teks dan suara narasi, atau dialog yang suaranya ada di tiap pembicara. */
export type Isi = { body: string; voice?: string; dialog?: Dialog; speed: number }
export type Versi = { id: string; text: string; voice?: string; voice_name: string; speed: number; duration_ms: number }
export type Naskah = { id: string; title: string; updated_at: string; mode: 'narasi' | 'dialog'; body: string; voice?: string; dialog?: Dialog; speed: number; segments: Bagian[]; problems: Masalah[] }

export const daftarTag = ['whisper', 'emphasis', 'soft', 'slow', 'fast', 'stress', 'forceful'] as const
export const daftarEmosi = ['ceria', 'sedih', 'marah', 'berbisik', 'tenang', 'cemas', 'terkejut', 'tertawa']

export const contohDialog: Dialog = {
  speakers: [{ name: 'Raka', voice: '' }, { name: 'Sinta', voice: '' }], // voice diisi supaya sama persis dengan jawaban server
  turns: [
    { speaker: 0, text: '[cemas] Kamu yakin ayahmu lewat jalur timur?' },
    { speaker: 1, text: 'Yakin. Dia <emphasis>selalu</emphasis> lewat sana.' },
  ],
}
export const contoh =
  '[ceria] Selamat pagi, semuanya. Hari ini kita membuka sebuah cerita lama dari pesisir utara. <slow>Lampu mercusuar berputar pelan,</slow> seolah menghitung siapa yang masih menunggu.'

// Harus sama dengan tagRE dan cueRE di internal/script/split.go.
const penanda = new RegExp(`</?(?:${daftarTag.join('|')})>|\\[[^\\[\\]\\n]{1,200}\\]`, 'gu')

export const tanpaTag = (teks: string) => teks.replace(penanda, '').replace(/\s+/g, ' ').trim()
/** Seperti tanpaTag, tetapi pergantian barisnya dipertahankan. */
export const teksBaca = (teks: string) => teks.replace(penanda, '').replace(/[^\S\n]+/g, ' ').trim()

export const jumlahKarakter = (i: Isi) => [...(i.dialog ? i.dialog.turns.map((g) => g.text).join('') : i.body)].length

export type Potongan = { teks: string; tag: boolean; salah: boolean }

/** Memecah naskah untuk lapisan sorotan. Gabungan semua potongan selalu sama dengan naskahnya. */
export function sorotan(teks: string, masalah: Pick<Masalah, 'start' | 'end'>[]): Potongan[] {
  const tag = [...teks.matchAll(penanda)].map((m) => ({ start: m.index, end: m.index + m[0].length }))
  const batas = [...new Set([0, teks.length, ...[...tag, ...masalah].flatMap((r) => [r.start, r.end])])].filter((b) => b <= teks.length).sort((a, b) => a - b)
  let t = 0
  return batas.slice(1).map((sampai, i) => {
    const dari = batas[i]
    while (tag[t] && tag[t].end <= dari) t++
    return { teks: teks.slice(dari, sampai), tag: !!tag[t] && tag[t].start <= dari, salah: masalah.some((m) => m.start <= dari && m.end >= sampai) }
  })
}

/** Mengganti teks dari..sampai, lalu memilih pilih[0]..pilih[1]. */
export type Suntingan = { dari: number; sampai: number; ganti: string; pilih: [number, number] }

/** Tanpa teks terpilih, tag dibuka-tutup dan kursor ditaruh di tengahnya. Spasi di tepi pilihan tidak ikut dibungkus. */
export function bungkus(teks: string, awal: number, akhir: number, tag: string): Suntingan {
  while (awal < akhir && /\s/.test(teks[awal])) awal++
  while (akhir > awal && /\s/.test(teks[akhir - 1])) akhir--
  const buka = `<${tag}>`
  return { dari: awal, sampai: akhir, ganti: `${buka}${teks.slice(awal, akhir)}</${tag}>`, pilih: [awal + buka.length, akhir + buka.length] }
}

/** Menyisipkan [arahan] sebelum pilihan, terpisah satu spasi dari kata di kanan dan kirinya. */
export function sisip(teks: string, awal: number, arahan: string): Suntingan {
  const depan = awal > 0 && !/\s/.test(teks[awal - 1]) ? ' ' : ''
  const belakang = /\s/.test(teks[awal] ?? '') ? '' : ' '
  const ganti = `${depan}[${arahan}]${belakang}`
  return { dari: awal, sampai: awal, ganti, pilih: [awal + ganti.length, awal + ganti.length] }
}

/** Menerapkan suntingan lewat execCommand, satu-satunya cara yang menjaga riwayat undo bawaan browser. */
export function terapkan(area: HTMLTextAreaElement, s: Suntingan) {
  area.focus()
  area.setSelectionRange(s.dari, s.sampai)
  if (!document.execCommand(s.ganti ? 'insertText' : 'delete', false, s.ganti)) {
    area.setRangeText(s.ganti)
    area.dispatchEvent(new Event('input', { bubbles: true }))
  }
  area.setSelectionRange(...s.pilih)
}

export const aktif = (b: Bagian) => b.status === 'antre' || b.status === 'dibuat'
/** Bagian yang dikerjakan tombol utama; satu bagian memakai satu request. */
export const perluDibuat = (n: Naskah) => n.segments.filter((b) => b.status !== 'selesai' && !aktif(b))

/** Alasan hasil gabungan belum bisa diunduh, atau kosong. */
export function alasanUnduh(n: Naskah) {
  const belum = n.segments.filter((b) => !b.ready)
  if (n.segments.length === 0) return 'Naskah ini belum punya audio.'
  if (belum.length === 0) return ''
  if (belum.every((b) => b.status === 'berubah')) return `${belum.length} bagian sudah berubah, jadi audionya tidak cocok lagi. Buat ulang dulu untuk mengunduh (${belum.length} request).`
  return `Masih ada ${belum.length} bagian yang belum jadi. Selesaikan dulu untuk mengunduh.`
}

/** Jam reset kuota berikutnya (00.00 UTC) di zona waktu browser. */
export function jamReset(kini = new Date()) {
  const besok = new Date(Date.UTC(kini.getUTCFullYear(), kini.getUTCMonth(), kini.getUTCDate() + 1))
  return besok.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
}

export function teksMasalah({ code, tag, part }: Masalah) {
  const n = part + 1
  switch (code) {
    case 'belum_ditutup':
      return `Tag <${tag}> di bagian ${n} belum ditutup. Tambahkan </${tag}>.`
    case 'tanpa_pembuka':
      return `Tag </${tag}> di bagian ${n} tidak punya pembuka. Hapus, atau tambahkan <${tag}>.`
    case 'token_terlarang':
      return `<|…|> tidak bisa dipakai. Hapus dari bagian ${n}.`
    case 'tanpa_kata':
      return `Bagian ${n} tidak punya kata untuk dibacakan.`
  }
}

export const teksGagal: Record<string, string> = {
  suara_hilang: 'Suaranya sudah dihapus. Pilih suara lain.',
  layanan: 'Fish Audio gagal membuat bagian ini.',
  tanpa_jawaban: 'Tidak ada jawaban setelah 2 menit.',
  tak_terhubung: 'Server tidak bisa menghubungi OpenRouter.',
  aplikasi_berhenti: 'Aplikasi berhenti saat bagian ini dibuat.',
}

export function teksTahan(kode: string, sisa: number, benda = 'Bagian', model = 'suara') {
  const tersimpan = `${benda} yang sudah jadi tetap tersimpan.`
  if (sisa === 0) return `Jatahmu hari ini habis. Kamu bisa lanjut pukul ${jamReset()}. ${tersimpan}`
  switch (kode) {
    case 'kuota_akun':
      return `Kuota tim hari ini habis. Bisa lanjut pukul ${jamReset()}. ${tersimpan}`
    case 'batas_key':
      return `Batas belanja API key di OpenRouter terlalu rendah. Hubungi admin. ${tersimpan}`
    case 'key_ditolak':
      return 'OpenRouter menolak API key. Hubungi admin.'
    case 'model_hilang':
      return `Model ${model} sedang tidak tersedia di OpenRouter. Hubungi admin.`
    default:
      return 'Jatah sudah tersedia lagi. Tekan Lanjutkan untuk menyelesaikan sisanya.'
  }
}

/** "24 Des", dengan tahun bila bukan tahun ini. */
export const tanggal = (iso: string) => {
  const t = new Date(iso)
  return t.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: t.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}
