import { useEffect, useRef } from 'react'

const hariIni = () => new Date().toISOString().slice(0, 10)

/** Memanggil f saat kuota direset pukul 00.00 UTC, juga bila halamannya dibiarkan terbuka. */
export function useGantiHari(f: () => void) {
  const kini = useRef(f)
  kini.current = f
  useEffect(() => {
    let hari = hariIni()
    const t = setInterval(() => {
      if (hari === hariIni()) return
      hari = hariIni()
      kini.current()
    }, 30_000)
    return () => clearInterval(t)
  }, [])
}
