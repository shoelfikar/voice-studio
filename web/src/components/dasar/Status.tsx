const rupa = {
  aktif: { warna: 'text-selesai', teks: 'Aktif', gambar: 'M3 8.5l3.5 3.5L13 4.5' },
  habis: { warna: 'text-tahan', teks: 'Jatah habis', gambar: 'M5.5 3.5v9M10.5 3.5v9' },
  nonaktif: { warna: 'text-teks-2', teks: 'Nonaktif', gambar: 'M3.5 8h9' },
  // Status bagian naskah
  belum: { warna: 'text-teks-2', teks: 'Belum dibuat', gambar: '' },
  berubah: { warna: 'text-tahan', teks: 'Teks berubah', gambar: 'M3 13l.8-3.2 7-7 2.4 2.4-7 7z' },
  antre: { warna: 'text-teks-2', teks: 'Antre', gambar: 'M13 8A5 5 0 1 1 3 8a5 5 0 0 1 10 0z' },
  dibuat: { warna: 'text-aksen', teks: 'Dibuat', gambar: 'M13 8A5 5 0 1 1 3 8a5 5 0 0 1 10 0zM8 3v10M10 4v8M12 6v4' },
  selesai: { warna: 'text-selesai', teks: 'Selesai', gambar: 'M3 8.5l3.5 3.5L13 4.5' },
  gagal: { warna: 'text-gagal', teks: 'Gagal', gambar: 'M8 3v6M8 12.5v.01' },
  tertahan: { warna: 'text-tahan', teks: 'Tertahan', gambar: 'M5.5 3.5v9M10.5 3.5v9' },
}

/** Ikon, kata, dan warna selalu tampil bersama, supaya status terbaca tanpa warna. */
export function Status({ nilai }: { nilai: keyof typeof rupa }) {
  const { warna, teks, gambar } = rupa[nilai]
  return (
    <span className={`inline-flex items-center gap-1 text-kecil ${warna}`}>
      {gambar && (
        <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d={gambar} />
        </svg>
      )}
      {teks}
    </span>
  )
}
