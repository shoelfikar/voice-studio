import { Trash2 } from 'lucide-react'
import type { ComponentProps } from 'react'

type Props = ComponentProps<'button'> & { utama?: boolean; bahaya?: boolean; garis?: boolean; sibuk?: string | false }

/** `sibuk` berisi teks kerja, misalnya "Menyimpan…"; selama terisi, tekan ulang diabaikan. */
export function Tombol({ utama, bahaya, garis, sibuk, className = '', children, onClick, type = 'button', ...lain }: Props) {
  const rupa = lain.disabled
    ? 'bg-angkat text-teks-2 cursor-not-allowed'
    : utama
      ? 'bg-aksen text-di-aksen font-medium hover:bg-aksen-hover active:bg-aksen-tekan'
      : bahaya
        ? 'bg-gagal text-di-gagal font-medium hover:opacity-90'
        : `hover:bg-angkat active:bg-aksen-lembut ${garis ? 'border border-garis bg-panel font-medium' : ''}`
  return (
    <button
      {...lain}
      type={type}
      aria-disabled={sibuk ? true : undefined}
      onClick={sibuk ? (e) => e.preventDefault() : onClick}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-kontrol px-4 whitespace-nowrap lebar:min-h-9 ${rupa} ${className}`}
    >
      {sibuk || children}
    </button>
  )
}

/** Tombol ikon untuk menghapus; `label` menyebut apa yang dihapus. */
export const TombolHapus = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <Tombol onClick={onClick} aria-label={label} title={label} className="shrink-0 px-0! text-teks-2 hover:text-teks max-lebar:w-11 lebar:w-9">
    <Trash2 className="size-4" aria-hidden />
  </Tombol>
)
