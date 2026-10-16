import { useSyncExternalStore } from 'react'

const langganan = (f: () => void) => {
  addEventListener('popstate', f)
  return () => removeEventListener('popstate', f)
}

export function pergi(ke: string) {
  history.pushState(null, '', ke)
  dispatchEvent(new PopStateEvent('popstate'))
}

/** Alamat halaman sekarang dan fungsi untuk berpindah tanpa memuat ulang. */
export const useAlamat = () => [useSyncExternalStore(langganan, () => location.pathname), pergi] as const
