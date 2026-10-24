import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type SyntheticEvent } from 'react'
import { api } from './api'
import type { Bagian } from './naskah'
import { susunan, type Rincian, type Titik } from './pemutar'

/** Satu elemen audio yang berpindah-pindah versi. Pasang `sifat` di <audio>. */
export function useSuara(tamat: () => void, gagal: () => void) {
  const elemen = useRef<HTMLAudioElement>(null)
  const tuju = useRef<number | undefined>(undefined) // posisi yang diminta sebelum audionya siap
  const dibuka = useRef('')
  const [versi, setVersi] = useState('')
  const [main, setMain] = useState(false)
  const [lompatan, lompat] = useReducer((n: number) => n + 1, 0)

  const detik = useCallback(() => tuju.current ?? (dibuka.current ? elemen.current!.currentTime : 0), [])
  const buka = useCallback((audio: string, dari: number, putar: boolean) => {
    const a = elemen.current!
    if (audio !== dibuka.current || a.error) {
      a.src = `/api/takes/${audio}/audio`
      dibuka.current = audio
      setVersi(audio)
      tuju.current = dari
    } else if (a.readyState === 0) tuju.current = dari
    else a.currentTime = dari
    setMain(putar)
    lompat()
    if (putar) a.play().catch(() => {}) // kegagalan memuat datang lewat onError
    else a.pause()
  }, [])
  const jeda = useCallback(() => elemen.current?.pause(), [])
  const lepas = useCallback(() => {
    elemen.current?.pause()
    dibuka.current = ''
    tuju.current = undefined
    setVersi('')
  }, [])

  const sifat = {
    ref: elemen,
    onLoadedMetadata: (e: SyntheticEvent<HTMLAudioElement>) => {
      if (tuju.current) e.currentTarget.currentTime = tuju.current
      tuju.current = undefined
      lompat()
    },
    onPlay: () => setMain(true),
    onPause: (e: SyntheticEvent<HTMLAudioElement>) => !e.currentTarget.ended && setMain(false),
    onEnded: () => {
      setMain(false)
      tamat()
    },
    onError: () => {
      setMain(false)
      gagal()
    },
  }
  return { sifat, versi, main, lompatan, detik, buka, jeda, lepas }
}
export type Suara = ReturnType<typeof useSuara>

/** Posisi putar sekarang, diperbarui di setiap bingkai layar selama audio berjalan. */
export function useDetik({ main, lompatan, versi, detik }: Suara) {
  const [kini, setKini] = useState(0)
  useEffect(() => {
    let f = 0
    const ikuti = () => {
      setKini(detik())
      if (main) f = requestAnimationFrame(ikuti)
    }
    ikuti()
    return () => cancelAnimationFrame(f)
  }, [main, lompatan, versi, detik])
  return kini
}

/** Memutar semua bagian yang sudah jadi secara berurutan. */
export function usePemutar(bagian: Bagian[], gagal: () => void) {
  const ruas = useMemo(() => susunan(bagian), [bagian])
  const [dipilih, setDipilih] = useState('')
  const kini = ruas.find((r) => r.id === dipilih) ?? ruas[0]

  const ke = (t: Titik, putar = suara.main) => {
    setDipilih(t.id)
    suara.buka(ruas.find((r) => r.id === t.id)!.audio, t.detik, putar)
  }
  const suara = useSuara(() => {
    const lanjut = ruas[ruas.findIndex((r) => r.id === kini?.id) + 1]
    if (lanjut) ke({ id: lanjut.id, detik: 0 }, true)
  }, gagal)

  // Bagian yang sedang dibuka bisa hilang atau berganti versi, misalnya setelah dibuat ulang.
  const { versi, lepas } = suara
  const usang = versi !== '' && kini?.audio !== versi
  useEffect(() => {
    if (usang) lepas()
  }, [usang, lepas])

  /** Tanpa id: memutar atau menjeda di posisi terakhir. Dengan id: memutar atau menjeda bagian itu. */
  const putar = (id?: string) => {
    const sama = id === undefined || id === kini.id
    if (sama && suara.main) return suara.jeda()
    if (sama && suara.detik() < kini.detik - 0.05) ke({ id: kini.id, detik: suara.detik() }, true)
    else ke({ id: id ?? ruas[0].id, detik: 0 }, true)
  }
  return { suara, ruas, kini, ke, putar }
}
export type Pemutar = ReturnType<typeof usePemutar>

// Versi audio tidak pernah berubah, jadi rinciannya cukup diambil sekali.
const simpanan = new Map<string, Rincian>()

/** Mengambil gelombang dan waktu kata. Yang belum datang bernilai undefined. */
export function useRincian(audio: string[]) {
  const [, segarkan] = useReducer((n: number) => n + 1, 0)
  const kunci = audio.join()
  useEffect(() => {
    let hidup = true
    for (const id of kunci.split(',')) {
      if (!id || simpanan.has(id)) continue
      api<Rincian>('GET', `/takes/${id}`).then(
        (r) => {
          simpanan.set(id, r)
          if (hidup) segarkan()
        },
        () => {}, // tanpa rincian, audionya tetap bisa diputar
      )
    }
    return () => {
      hidup = false
    }
  }, [kunci])
  return (id: string) => simpanan.get(id)
}
