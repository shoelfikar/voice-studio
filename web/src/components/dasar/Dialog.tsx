import { useEffect, useId, useRef, type ReactNode } from 'react'
import { ingatFokus } from '../../fokus'

/** Dialog bawaan browser: fokus terkurung dan Esc menutup. Di ponsel menempel di bawah. */
export function Dialog({ judul, tutup, className = '', children }: { judul: string; tutup: () => void; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    const kembali = ingatFokus(document.activeElement)
    d.showModal()
    return () => {
      d.close()
      kembali()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        tutup()
      }}
      className={`panel-dialog ${className}`}
    >
      <h2 id={id} className="mb-3 text-naskah font-semibold">
        {judul}
      </h2>
      {children}
    </dialog>
  )
}
