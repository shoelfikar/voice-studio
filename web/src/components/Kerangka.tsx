import type { MouseEvent, ReactNode } from 'react'
import { api, pesan, sisaJatah, type Akun } from '../api'
import { useAlamat } from '../useAlamat'
import { kelasIsiMenu, Menu } from './dasar/Menu'

export const NamaAplikasi = () => <span className="text-naskah font-bold tracking-nama">Studio Suara</span>

/** Header, navigasi, dan sisa jatah yang sama di semua halaman setelah masuk. `penuh` mengisi layar tanpa gulir halaman. */
export function Kerangka({ akun, penuh, keluar, children }: { akun: Akun; penuh?: boolean; keluar: () => void; children: ReactNode }) {
  const [alamat, pergi] = useAlamat()
  const halaman = [{ ke: '/', nama: 'Studio' }, { ke: '/riwayat', nama: 'Riwayat' }, ...(akun.is_admin ? [{ ke: '/admin', nama: 'Admin' }] : [])]
  const kini = halaman.some((h) => h.ke === alamat) ? alamat : '/'

  const buka = (ke: string) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return
    e.preventDefault()
    pergi(ke)
  }
  const tautan = (kelas: string) =>
    halaman.map((h) => (
      <a key={h.ke} href={h.ke} onClick={buka(h.ke)} aria-current={h.ke === kini ? 'page' : undefined} className={`${kelas} aria-[current=page]:font-semibold aria-[current=page]:text-aksen`}>
        {h.nama}
      </a>
    ))
  const akunku = (
    <>
      <a href="/password" onClick={buka('/password')} className={kelasIsiMenu}>
        Ganti password
      </a>
      <button
        type="button"
        className={kelasIsiMenu}
        onClick={async () => {
          try {
            await api('POST', '/logout')
            keluar()
          } catch (e) {
            alert(`Belum bisa keluar. ${pesan(e)}`)
          }
        }}
      >
        Keluar
      </button>
    </>
  )

  return (
    <div className={penuh ? 'fixed inset-x-0 top-(--atas) flex h-(--tinggi) flex-col' : undefined}>
      <header className="sticky top-0 z-10 flex min-h-12 items-center gap-2 border-b border-garis bg-panel pr-2 pl-4 lebar:pr-4">
        <NamaAplikasi />
        <nav aria-label="Halaman" className="ml-4 hidden gap-1 lebar:flex">
          {tautan('inline-flex min-h-9 items-center rounded-kontrol px-3 hover:bg-angkat')}
        </nav>
        <span className="ml-auto text-kecil text-teks-2 tabular-nums">Sisa {sisaJatah(akun)} request</span>
        <Menu label={`Akun ${akun.username}`} tombol={akun.username} className="max-lebar:hidden">
          {akunku}
        </Menu>
        <Menu
          label="Menu"
          className="lebar:hidden"
          tombol={
            <svg viewBox="0 0 16 16" className="size-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
              <path d="M2 4h12M2 8h12M2 12h12" />
            </svg>
          }
        >
          <nav aria-label="Halaman">{tautan(kelasIsiMenu)}</nav>
          <div className="mt-1 border-t border-garis pt-1">{akunku}</div>
        </Menu>
      </header>
      <main className={penuh ? 'min-h-0 flex-1' : 'mx-auto max-w-halaman p-4'}>{children}</main>
    </div>
  )
}
