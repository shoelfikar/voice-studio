import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'

const langganan = (f: () => void) => {
  addEventListener('popstate', f)
  return () => removeEventListener('popstate', f)
}

export function pergi(ke: string) {
  history.pushState(null, '', ke)
  dispatchEvent(new PopStateEvent('popstate'))
}

/** Mengganti alamat sekarang tanpa menambah riwayat browser. `sambil` mengubah state di render yang sama, supaya keduanya tidak pernah berbeda. */
export function gantiAlamat(ke: string, sambil?: () => void) {
  if (ke !== location.pathname) history.replaceState(null, '', ke)
  if (sambil) flushSync(sambil)
  dispatchEvent(new PopStateEvent('popstate'))
}

/** Alamat halaman sekarang dan fungsi untuk berpindah tanpa memuat ulang. */
export const useAlamat = () => [useSyncExternalStore(langganan, () => location.pathname), pergi] as const
