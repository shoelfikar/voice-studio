// Satu warna untuk tiap pembicara, sama di naskah, daftar bagian, dan pemutar.
const warna = ['[--suara:var(--color-suara-1)]', '[--suara:var(--color-suara-2)]', '[--suara:var(--color-suara-3)]', '[--suara:var(--color-suara-4)]']
export const warnaSuara = (urutan: number) => warna[Math.max(0, urutan) % warna.length]
