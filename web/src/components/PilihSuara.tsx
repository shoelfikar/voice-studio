import { Check, ChevronDown, MicVocal, Plus } from 'lucide-react'
import { namaGender, useContoh, type Suara } from '../suara'
import { pergi } from '../useAlamat'
import { kelasIsiMenu, Menu } from './dasar/Menu'
import { TombolPutar } from './Pemutar'

/** `kelola` menampilkan jalan ke halaman Suara; jangan dipakai di form yang isinya bisa hilang saat berpindah halaman. */
type Props = { label: string; nilai: string; ubah: (id: string) => void; daftar: Suara[] | null | undefined; kelola?: boolean; admin?: boolean; className?: string; kelasNama?: string }

/** Pilihan suara bawaan, suara tiruan sendiri, dan suara yang ditambahkan admin, masing-masing dengan contohnya. */
export function PilihSuara({ label, nilai, ubah, daftar, kelola, admin, className = '', kelasNama = '' }: Props) {
  const contoh = useContoh()
  const kini = daftar?.find((s) => s.id === nilai)
  const nama = !nilai ? 'Suara bawaan' : (kini?.name ?? (daftar ? 'Suara dicabut' : 'Suara pilihan'))
  const baris = (id: string, nama: string, ket = '', contohnya = '') => (
    <li key={id} className="flex items-center gap-1">
      <button type="button" aria-pressed={id === nilai} onClick={() => ubah(id)} className={`${kelasIsiMenu} min-w-0`}>
        <Check className={`size-4 shrink-0 ${id === nilai ? '' : 'invisible'}`} aria-hidden />
        <span className="min-w-0 truncate">{nama}</span>
        {ket && <span className="ml-auto text-kecil text-teks-2">{ket}</span>}
      </button>
      {id && (
        <span onClick={(e) => e.stopPropagation()}>
          <TombolPutar main={contoh.diputar === id} label={`${contoh.diputar === id ? 'Hentikan' : 'Putar'} contoh ${nama}`} onClick={() => contoh.putar(id, contohnya)} className="lebar:min-h-9 lebar:min-w-9" />
        </span>
      )}
    </li>
  )
  return (
    <Menu
      label={`${label}: ${nama}`}
      saatTutup={contoh.berhenti}
      className={`min-w-0 gap-2 px-2.5! ${daftar && nilai && !kini ? 'text-tahan' : ''} ${className}`}
      tombol={
        <>
          <MicVocal className="size-4 shrink-0 text-teks-2" aria-hidden />
          <span className={`min-w-0 truncate ${kelasNama}`}>{nama}</span>
          <ChevronDown className={`ml-auto size-4 shrink-0 text-teks-2 ${kelasNama}`} aria-hidden />
        </>
      }
    >
      <div className="w-72 max-w-full">
        <ul aria-label="Pilihan suara">
          {baris('', 'Suara bawaan')}
          {daftar?.map((s) => (s.milikku ? baris(s.id, s.name, 'Suaramu', `/clones/${s.id}/audio`) : baris(s.id, s.name, namaGender[s.gender], `/voices/${s.id}/sample`)))}
        </ul>
        {contoh.gagal && (
          <p role="alert" className="px-3 py-2 text-kecil text-gagal">
            Contoh suara ini tidak bisa diputar.
          </p>
        )}
        {daftar === null && <p className="px-3 py-2 text-kecil text-teks-2">Daftar suara tidak bisa dimuat. Muat ulang halaman untuk mencoba lagi.</p>}
        {daftar?.length === 0 && !admin && <p className="px-3 py-2 text-kecil text-teks-2">Belum ada suara lain. Admin bisa menambahkannya di halaman Admin.</p>}
        {kelola && (
          <button type="button" onClick={() => pergi('/suara')} className={`${kelasIsiMenu} text-teks-2`}>
            <Plus className="size-4 shrink-0" aria-hidden />
            Buat suara dari rekaman
          </button>
        )}
        {admin && (
          <button type="button" onClick={() => pergi('/admin')} className={`${kelasIsiMenu} text-teks-2`}>
            <span className="size-4 shrink-0" />
            Atur daftar suara di Admin
          </button>
        )}
      </div>
    </Menu>
  )
}
