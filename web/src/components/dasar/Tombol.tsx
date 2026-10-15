import type { ComponentProps } from 'react'

type Props = ComponentProps<'button'> & { utama?: boolean; bahaya?: boolean; sibuk?: string | false }

/** `sibuk` berisi teks kerja, misalnya "Menyimpan…"; selama terisi, tekan ulang diabaikan. */
export function Tombol({ utama, bahaya, sibuk, className = '', children, onClick, type = 'button', ...lain }: Props) {
  const rupa = lain.disabled
    ? 'bg-angkat text-teks-2 cursor-not-allowed'
    : utama
      ? 'bg-aksen text-di-aksen font-semibold hover:bg-aksen-hover active:bg-aksen-tekan'
      : bahaya
        ? 'bg-gagal text-di-gagal font-semibold'
        : 'hover:bg-angkat active:bg-aksen-lembut'
  return (
    <button
      {...lain}
      type={type}
      aria-disabled={sibuk ? true : undefined}
      onClick={sibuk ? (e) => e.preventDefault() : onClick}
      className={`inline-flex min-h-11 items-center justify-center rounded-kontrol px-4 lebar:min-h-9 ${rupa} ${className}`}
    >
      {sibuk || children}
    </button>
  )
}
