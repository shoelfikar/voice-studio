const gambar = {
  putar: 'M4 2.5v11l9-5.5z',
  jeda: 'M4 3h3v10H4zM9 3h3v10H9z',
  menu: 'M8 2a1.3 1.3 0 1 1 0 2.6A1.3 1.3 0 0 1 8 2zM8 6.7a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6zM8 11.4A1.3 1.3 0 1 1 8 14a1.3 1.3 0 0 1 0-2.6z',
  tutup: 'M4.4 3.3 8 6.9l3.6-3.6 1.1 1.1L9.1 8l3.6 3.6-1.1 1.1L8 9.1l-3.6 3.6-1.1-1.1L6.9 8 3.3 4.4z',
}

export const Ikon = ({ nama }: { nama: keyof typeof gambar }) => (
  <svg viewBox="0 0 16 16" className="size-5" fill="currentColor" aria-hidden>
    <path d={gambar[nama]} />
  </svg>
)
