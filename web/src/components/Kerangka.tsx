import { AudioLines, ChevronsUpDown, History, Menu as IkonMenu, Mic, MicVocal, PanelLeft, Plus, Users, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { api, pesan, sisaJatah, type Akun } from '../api'
import { useRekaman } from '../audio/rekaman'
import { pustaka, useDaftar } from '../pustaka'
import { gantiAlamat, useAlamat } from '../useAlamat'
import { Inisial } from './dasar/Inisial'
import { kelasIsiMenu, Menu, tutupSaatDitinggal } from './dasar/Menu'

export const NamaAplikasi = () => (
  <span className="flex items-center gap-2 text-naskah font-semibold tracking-nama">
    <span className="grid size-7 place-items-center rounded-kontrol bg-suara-1 text-di-suara">
      <AudioLines className="size-4" strokeWidth={2.5} aria-hidden />
    </span>
    Studio Suara
  </span>
)

const kelasBaris = 'flex min-h-11 w-full items-center gap-3 rounded-kontrol px-2.5 text-left lebar:min-h-9 hover:bg-angkat active:bg-aksen-lembut'

/** Sisa jatah sebagai lingkaran, supaya terbaca juga saat sidebar diciutkan. */
const Cincin = ({ bagian }: { bagian: number }) => (
  <svg viewBox="0 0 20 20" className="size-5 shrink-0 -rotate-90" fill="none" strokeWidth="2.5" aria-hidden>
    <circle cx="10" cy="10" r="7.5" className="stroke-aksen-lembut" />
    <circle cx="10" cy="10" r="7.5" pathLength="1" strokeDasharray={`${bagian} 2`} className="stroke-aksen" />
  </svg>
)

/** Tombol pembuka laci navigasi di ponsel. */
export const TombolLaci = () => (
  <button type="button" popoverTarget="laci" aria-label="Menu" className="inline-flex size-11 shrink-0 items-center justify-center rounded-kontrol hover:bg-angkat lebar:hidden">
    <IkonMenu className="size-5" aria-hidden />
  </button>
)

/** Sidebar dan panel isi yang sama di semua halaman setelah masuk. Halaman `penuh` mengatur bilah atas dan gulirnya sendiri. */
export function Kerangka({ akun, penuh, keluar, children }: { akun: Akun; penuh?: boolean; keluar: () => void; children: ReactNode }) {
  const [alamat, pergi] = useAlamat()
  const laci = useRef<HTMLElement>(null)
  const [ciut, setCiut] = useState(() => localStorage.getItem('sidebar') === 'ciut')
  const naskah = useDaftar(pustaka)
  const merekam = useRekaman().jenis === 'merekam'
  const halaman: { ke: string; nama: string; Gambar: LucideIcon }[] = [
    { ke: '/', nama: 'Studio', Gambar: AudioLines },
    { ke: '/transkripsi', nama: 'Transkripsi', Gambar: Mic },
    { ke: '/suara', nama: 'Suara', Gambar: MicVocal },
    { ke: '/riwayat', nama: 'Riwayat', Gambar: History },
    ...(akun.is_admin ? [{ ke: '/admin', nama: 'Admin', Gambar: Users }] : []),
  ]
  // /transkripsi/<id> tetap halaman Transkripsi, dan semua alamat naskah adalah halaman Studio.
  const induk = alamat.replace(/^(\/transkripsi)\/.*/, '$1')
  const kini = induk === '/password' || halaman.some((h) => h.ke === induk) ? induk : '/'
  const sisa = sisaJatah(akun)

  const perluMuat = kini !== '/' && kini !== '/riwayat'
  useEffect(() => {
    if (perluMuat && !pustaka.isi()) pustaka.muat().catch(() => {}) // Studio dan Riwayat memuatnya sendiri
  }, [perluMuat])

  const buka = (ke: string) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return
    e.preventDefault()
    laci.current!.hidePopover()
    if (ke === alamat || (ke === '/' && kini === '/')) return
    // Dari naskah ke naskah tidak menambah riwayat, jadi tombol kembali tetap menuju halaman sebelumnya.
    if (kini === '/' && !halaman.some((h) => h.ke === ke) && ke !== '/password') gantiAlamat(ke)
    else pergi(ke)
  }
  const label = ciut ? 'lebar:sr-only' : 'truncate'
  const petunjuk = (nama: string) => (ciut ? nama : undefined)

  return (
    <div className="fixed inset-x-0 top-(--atas) flex h-(--tinggi)">
      <nav ref={laci} id="laci" popover="auto" onBlur={(e) => tutupSaatDitinggal(laci.current!, e)} aria-label="Halaman" data-ciut={ciut || undefined} className="sidebar">
        <div className={`mb-3 flex min-h-9 items-center pl-1 ${ciut ? 'lebar:pl-0' : ''}`}>
          <span className={ciut ? 'lebar:hidden' : ''}>
            <NamaAplikasi />
          </span>
          <button
            type="button"
            aria-label={ciut ? 'Lebarkan sidebar' : 'Ciutkan sidebar'}
            aria-expanded={!ciut}
            onClick={() => {
              setCiut(!ciut)
              localStorage.setItem('sidebar', ciut ? 'lebar' : 'ciut')
            }}
            className={`hidden size-9 items-center justify-center rounded-kontrol text-teks-2 hover:bg-angkat hover:text-teks lebar:inline-flex ${ciut ? 'mx-auto' : 'ml-auto'}`}
          >
            <PanelLeft className="size-4.5" aria-hidden />
          </button>
        </div>

        <Menu
          label="Naskah baru"
          className="mb-3 w-full shrink-0 gap-2 border border-garis bg-panel font-medium shadow-panel"
          tombol={
            <>
              <Plus className="size-4.5" aria-hidden />
              <span className={ciut ? 'lebar:hidden' : ''}>Naskah baru</span>
            </>
          }
        >
          <a href="/baru" onClick={buka('/baru')} className={kelasIsiMenu}>
            Narasi, satu suara
          </a>
          <a href="/baru-dialog" onClick={buka('/baru-dialog')} className={kelasIsiMenu}>
            Dialog, beberapa pembicara
          </a>
        </Menu>

        <ul className="shrink-0">
          {halaman.map(({ ke, nama, Gambar }) => (
            <li key={ke}>
              <a href={ke} onClick={buka(ke)} title={petunjuk(nama)} aria-current={ke === kini ? 'page' : undefined} className={`${kelasBaris} text-teks-2 aria-[current=page]:bg-angkat aria-[current=page]:font-medium aria-[current=page]:text-teks`}>
                <Gambar className="size-4.5 shrink-0" aria-hidden />
                <span className={label}>{nama}</span>
                {ke === '/transkripsi' && merekam && (
                  <span className={`ml-auto flex items-center gap-1.5 text-kecil text-gagal ${ciut ? 'lebar:sr-only' : ''}`}>
                    <span className="size-2 rounded-bulat bg-gagal" />
                    Merekam
                  </span>
                )}
              </a>
            </li>
          ))}
        </ul>

        <div className={`mt-5 min-h-0 flex-1 overflow-y-auto ${ciut ? 'lebar:invisible' : ''}`}>
          {naskah && naskah.length > 0 && (
            <>
              <h2 className="px-2.5 pb-1 text-kecil text-teks-2">Terbaru</h2>
              <ul>
                {naskah.slice(0, 12).map((n) => {
                  const ke = `/naskah/${n.id}`
                  return (
                    <li key={n.id}>
                      <a href={ke} onClick={buka(ke)} aria-current={ke === alamat ? 'true' : undefined} className={`${kelasBaris} text-teks-2 aria-[current]:text-teks`}>
                        <span className="truncate">{n.title || 'Tanpa judul'}</span>
                      </a>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </div>

        <p title={petunjuk(`Sisa ${sisa} request`)} className="flex min-h-9 shrink-0 items-center gap-3 px-2.5 text-teks-2 tabular-nums">
          <Cincin bagian={akun.daily_limit ? sisa / akun.daily_limit : 0} />
          <span className={label}>Sisa {sisa} request</span>
        </p>
        <Menu
          label={`Akun ${akun.username}`}
          className="mt-1 w-full shrink-0 justify-start! gap-2.5"
          tombol={
            <>
              <Inisial nama={akun.username} className={`size-7 ${ciut ? 'lebar:-ml-0.5' : ''}`} />
              <span className={label}>{akun.username}</span>
              <ChevronsUpDown className={`ml-auto size-4 shrink-0 text-teks-2 ${ciut ? 'lebar:hidden' : ''}`} aria-hidden />
            </>
          }
        >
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
        </Menu>
      </nav>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-panel lebar:my-2 lebar:mr-2 lebar:rounded-panel lebar:border lebar:border-garis">
        {penuh ? (
          children
        ) : (
          <>
            <div className="flex shrink-0 items-center pr-4 pl-1 lebar:hidden">
              <TombolLaci />
              <span className="ml-auto text-kecil text-teks-2 tabular-nums">Sisa {sisa} request</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="mx-auto max-w-halaman p-4 lebar:p-8">{children}</div>
            </div>
          </>
        )}
      </main>
    </div>
  )
}
