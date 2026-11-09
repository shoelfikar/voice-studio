import { useEffect } from 'react'

// Tanpa isian teks, supaya keyboard ponsel tidak muncul tiba-tiba.
const kontrol = 'a[href], button:not(:disabled), select:not(:disabled)'
const tampak = (e: Element) => e.checkVisibility({ visibilityProperty: true })

/**
 * Mengingat letak elemen. Fungsi yang dikembalikan memfokuskannya lagi, atau bila sudah terhapus,
 * kontrol yang menggantikan tempatnya: baris berikutnya di daftar, atau tombol berikutnya di panel.
 */
export function ingatFokus(asal: Element | null) {
  const jejak: [Element, number][] = []
  for (let e = asal; e?.parentElement && !e.matches('main, body'); e = e.parentElement) jejak.push([e.parentElement, [...e.parentElement.children].indexOf(e)])
  return () => {
    if (asal?.isConnected) return (asal as HTMLElement).focus()
    for (const [induk, i] of jejak) {
      if (!induk.isConnected) continue
      const pengganti = induk.children[i] ?? induk.lastElementChild
      const tujuan = [...(pengganti?.matches(kontrol) ? [pengganti] : []), ...(pengganti?.querySelectorAll(kontrol) ?? []), ...induk.querySelectorAll(kontrol)].find(tampak) ?? (induk.matches('[tabindex]') ? induk : undefined)
      if (tujuan) return (tujuan as HTMLElement).focus()
    }
  }
}

/** Fokus tidak boleh jatuh ke awal halaman hanya karena kontrolnya terhapus, misalnya setelah Coba lagi atau Hapus. */
export function useJagaFokus() {
  useEffect(() => {
    let terakhir: Element | null = null
    let kembali = () => {}
    const catat = (e: FocusEvent) => {
      terakhir = e.target as Element
      kembali = ingatFokus(terakhir)
    }
    const pengamat = new MutationObserver(() => {
      if (terakhir && !terakhir.isConnected && document.activeElement === document.body) kembali()
    })
    document.addEventListener('focusin', catat)
    pengamat.observe(document.body, { childList: true, subtree: true })
    return () => {
      document.removeEventListener('focusin', catat)
      pengamat.disconnect()
    }
  }, [])
}
