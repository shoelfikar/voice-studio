import { useId, type ComponentProps } from 'react'

type Props = ComponentProps<'input'> & { label: string; galat?: string; bantuan?: string }

export function Isian({ label, galat, bantuan, className = '', ...lain }: Props) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block font-medium">
        {label}
      </label>
      <input
        {...lain}
        id={id}
        aria-invalid={galat ? true : undefined}
        aria-describedby={galat || bantuan ? id + '-ket' : undefined}
        className={`min-h-11 w-full rounded-kontrol border bg-panel px-3 text-naskah lebar:min-h-9 lebar:text-dasar ${galat ? 'border-gagal' : 'border-batas hover:border-teks-2'}`}
      />
      {(galat || bantuan) && (
        <p id={id + '-ket'} role={galat ? 'alert' : undefined} className={`mt-1 text-kecil ${galat ? 'text-gagal' : 'text-teks-2'}`}>
          {galat || bantuan}
        </p>
      )}
    </div>
  )
}
