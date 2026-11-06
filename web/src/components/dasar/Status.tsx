import { Check, Circle, CircleAlert, LoaderCircle, Minus, Pause, Pencil, type LucideIcon } from 'lucide-react'

const rupa: Record<string, { warna: string; teks: string; Gambar?: LucideIcon; gerak?: string }> = {
  aktif: { warna: 'text-selesai', teks: 'Aktif', Gambar: Check },
  habis: { warna: 'text-tahan', teks: 'Jatah habis', Gambar: Pause },
  nonaktif: { warna: 'text-teks-2', teks: 'Nonaktif', Gambar: Minus },
  // Status bagian naskah
  belum: { warna: 'text-teks-2', teks: 'Belum dibuat' },
  berubah: { warna: 'text-tahan', teks: 'Berubah', Gambar: Pencil },
  antre: { warna: 'text-teks-2', teks: 'Antre', Gambar: Circle },
  dibuat: { warna: 'text-teks', teks: 'Dibuat', Gambar: LoaderCircle, gerak: 'animate-spin' },
  ditranskripsi: { warna: 'text-teks', teks: 'Ditranskripsi', Gambar: LoaderCircle, gerak: 'animate-spin' },
  selesai: { warna: 'text-selesai', teks: 'Selesai', Gambar: Check },
  gagal: { warna: 'text-gagal', teks: 'Gagal', Gambar: CircleAlert },
  tertahan: { warna: 'text-tahan', teks: 'Tertahan', Gambar: Pause },
}

/** Ikon, kata, dan warna selalu tampil bersama, supaya status terbaca tanpa warna. */
export function Status({ nilai }: { nilai: string }) {
  const { warna, teks, Gambar, gerak = '' } = rupa[nilai]
  return (
    <span className={`inline-flex items-center gap-1 text-kecil ${warna}`}>
      {Gambar && <Gambar className={`size-3.5 ${gerak}`} strokeWidth={2.25} aria-hidden />}
      {teks}
    </span>
  )
}
