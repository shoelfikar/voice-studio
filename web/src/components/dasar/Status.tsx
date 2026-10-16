const rupa = {
  aktif: { warna: 'text-selesai', teks: 'Aktif', gambar: 'M3 8.5l3.5 3.5L13 4.5' },
  habis: { warna: 'text-tahan', teks: 'Jatah habis', gambar: 'M5.5 3.5v9M10.5 3.5v9' },
  nonaktif: { warna: 'text-teks-2', teks: 'Nonaktif', gambar: 'M3.5 8h9' },
}

/** Ikon, kata, dan warna selalu tampil bersama, supaya status terbaca tanpa warna. */
export function Status({ nilai }: { nilai: keyof typeof rupa }) {
  const { warna, teks, gambar } = rupa[nilai]
  return (
    <span className={`inline-flex items-center gap-1 text-kecil ${warna}`}>
      <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={gambar} />
      </svg>
      {teks}
    </span>
  )
}
