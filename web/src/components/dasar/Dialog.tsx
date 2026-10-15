import { useEffect, useId, useRef, type ReactNode } from 'react'

/** Dialog bawaan browser: fokus terkurung dan Esc menutup. Di ponsel menempel di bawah. */
export function Dialog({ judul, tutup, children }: { judul: string; tutup: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    const asal = document.activeElement
    d.showModal()
    return () => {
      d.close()
      if (asal instanceof HTMLElement) asal.focus()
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
      className="panel-dialog"
    >
      <h2 id={id} className="mb-3 text-naskah font-semibold">
        {judul}
      </h2>
      {children}
    </dialog>
  )
}
