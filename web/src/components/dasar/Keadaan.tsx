import { CircleAlert, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Tombol } from './Tombol'

/** Pengganti daftar yang gagal dimuat. */
export const GagalMuat = ({ pesan, ulang }: { pesan: string; ulang: () => void }) => (
  <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-panel bg-gagal-latar p-4 text-gagal">
    <CircleAlert className="size-5 shrink-0" aria-hidden />
    <p className="min-w-0 flex-1">{pesan}</p>
    <Tombol garis onClick={ulang} className="text-teks max-lebar:basis-full">
      Coba lagi
    </Tombol>
  </div>
)

/** Tiga baris bayangan selama daftar dimuat. */
export const Memuat = ({ label }: { label: string }) => (
  <div role="status" aria-label={label}>
    {[0, 1, 2].map((i) => (
      <div key={i} className="flex min-h-14 items-center gap-3">
        <span className="size-9 shrink-0 rounded-kontrol bg-angkat" />
        <span className="h-3.5 w-40 rounded-tag bg-angkat" />
      </div>
    ))}
  </div>
)

export const Kosong = ({ Gambar, aksi, children }: { Gambar: LucideIcon; aksi?: ReactNode; children: ReactNode }) => (
  <div className="flex flex-col items-center gap-4 rounded-panel bg-latar px-6 py-10 text-center">
    <Gambar className="size-6 text-teks-2" aria-hidden />
    <p className="max-w-form text-teks-2">{children}</p>
    {aksi}
  </div>
)
