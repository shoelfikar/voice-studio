import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'

/** Suara pustaka Fish yang dipilih admin. */
export type Suara = { id: string; name: string; gender: 'female' | 'male' | '' }
export const namaGender = { female: 'Wanita', male: 'Pria', '': '' }

/** Daftar suara tim; null bila tidak bisa dimuat. */
export function useDaftarSuara() {
  const [daftar, setDaftar] = useState<Suara[] | null>()
  useEffect(() => {
    api<Suara[]>('GET', '/voices').then(setDaftar, () => setDaftar(null))
  }, [])
  return daftar
}

/** Memutar contoh suara, satu per satu. Alamatnya dipasang langsung di dalam klik supaya Safari mengizinkannya. */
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
    a.src = '/api' + jalur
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
