import { useSyncExternalStore } from 'react'
import { api } from './api'
import type { Naskah } from './naskah'

export type Info = Pick<Naskah, 'id' | 'title' | 'mode' | 'updated_at'>

/** Daftar milik akun ini yang dipakai bersama oleh beberapa komponen. */
export function buatDaftar<T extends { id: string }>(jalur: string) {
  let daftar: T[] | undefined
  const pendengar = new Set<() => void>()
  const pasang = (d: T[] | undefined) => {
    daftar = d
    pendengar.forEach((f) => f())
  }
  return {
    isi: () => daftar,
    muat: async () => {
      const d = await api<T[]>('GET', jalur)
      pasang(d)
      return d
    },
    /** Menaruh di urutan pertama. */
    taruh: (x: T) => pasang([x, ...(daftar ?? []).filter((y) => y.id !== x.id)]),
    /** Memperbarui tanpa mengubah urutannya. */
    ganti: (x: T) => pasang(daftar?.map((y) => (y.id === x.id ? x : y))),
    buang: (id: string) => pasang(daftar?.filter((y) => y.id !== id)),
    kosongkan: () => pasang(undefined),
    dengar: (f: () => void) => {
      pendengar.add(f)
      return () => pendengar.delete(f)
    },
  }
}

export const useDaftar = <T extends { id: string }>(d: ReturnType<typeof buatDaftar<T>>) => useSyncExternalStore(d.dengar, d.isi)

/** Naskah dari yang terbaru. Dipakai bersama oleh sidebar, Studio, dan Riwayat. */
export const pustaka = buatDaftar<Info>('/scripts')
