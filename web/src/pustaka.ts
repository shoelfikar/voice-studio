import { useSyncExternalStore } from 'react'
import { api } from './api'
import type { Naskah } from './naskah'

export type Info = Pick<Naskah, 'id' | 'title' | 'mode' | 'updated_at'>

let daftar: Info[] | undefined
const pendengar = new Set<() => void>()
const pasang = (d: Info[] | undefined) => {
  daftar = d
  pendengar.forEach((f) => f())
}

/** Daftar naskah milik akun ini, dari yang terbaru. Dipakai bersama oleh sidebar, Studio, dan Riwayat. */
export const pustaka = {
  isi: () => daftar,
  muat: async () => {
    const d = await api<Info[]>('GET', '/scripts')
    pasang(d)
    return d
  },
  taruh: ({ id, title, mode, updated_at }: Info) => pasang([{ id, title, mode, updated_at }, ...(daftar ?? []).filter((x) => x.id !== id)]),
  buang: (id: string) => pasang(daftar?.filter((x) => x.id !== id)),
  kosongkan: () => pasang(undefined),
}

export const usePustaka = () =>
  useSyncExternalStore((f) => {
    pendengar.add(f)
    return () => pendengar.delete(f)
  }, pustaka.isi)
