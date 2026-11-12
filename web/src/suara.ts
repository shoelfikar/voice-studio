import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'

/** Suara yang bisa dipilih: suara pustaka Fish pilihan admin, atau tiruan `milikku`. */
export type Suara = { id: string; name: string; gender: 'female' | 'male' | ''; milikku?: boolean }
/** Suara tiruan milik akun ini. */
export type Tiruan = { id: string; name: string; transcript: string; duration_ms: number; created_at: string }
export const namaGender = { female: 'Wanita', male: 'Pria', '': '' }

/** Suara tiruan sendiri, lalu suara tim; null bila tidak bisa dimuat. */
export function useDaftarSuara() {
  const [daftar, setDaftar] = useState<Suara[] | null>()
  useEffect(() => {
    Promise.all([api<Tiruan[]>('GET', '/clones'), api<Suara[]>('GET', '/voices')]).then(
      ([tiruan, tim]) => setDaftar([...tiruan.map(({ id, name }): Suara => ({ id, name, gender: '', milikku: true })), ...tim]),
      () => setDaftar(null),
    )
  }, [])
  return daftar
}

/** Memutar contoh suara, satu per satu. `jalur` adalah jalur API atau alamat blob. Alamatnya dipasang langsung di dalam klik supaya Safari mengizinkannya. */
export function useContoh() {
  const audio = useRef<HTMLAudioElement>(null)
  const [diputar, setDiputar] = useState('')
  const [gagal, setGagal] = useState('')
  useEffect(() => () => audio.current?.pause(), [])
  const berhenti = useCallback(() => {
    audio.current?.pause()
    setDiputar('')
  }, [])
  const putar = (id: string, jalur: string) => {
    setGagal('')
    if (diputar === id) return berhenti()
    document.querySelectorAll('audio').forEach((x) => x.pause()) // pemutar naskah
    const a = (audio.current ??= new Audio())
    a.onended = () => setDiputar('')
    a.src = jalur.startsWith('blob:') ? jalur : '/api' + jalur
    setDiputar(id)
    a.play().catch((e) => {
      if (e.name === 'AbortError') return // sudah diganti contoh lain
      setDiputar('')
      setGagal(id)
    })
  }
  return { diputar, gagal, putar, berhenti }
}

// Satu warna untuk tiap pembicara, sama di naskah, daftar bagian, dan pemutar.
const warna = ['[--suara:var(--color-suara-1)]', '[--suara:var(--color-suara-2)]', '[--suara:var(--color-suara-3)]', '[--suara:var(--color-suara-4)]']
export const warnaSuara = (urutan: number) => warna[Math.max(0, urutan) % warna.length]
