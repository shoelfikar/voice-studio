import { useState } from 'react'
import { pesan } from '../../api'
import { Dialog } from './Dialog'
import { Tombol } from './Tombol'

type Props = { judul: string; teks: string; aksi: string; sibuk: string; bahaya?: boolean; jalankan: () => Promise<void>; tutup: () => void }

export function Konfirmasi({ judul, teks, aksi, sibuk, bahaya, jalankan, tutup }: Props) {
  const [kerja, setKerja] = useState(false)
  const [galat, setGalat] = useState('')
  const lanjut = async () => {
    setKerja(true)
    setGalat('')
    try {
      await jalankan()
    } catch (e) {
      setGalat(pesan(e))
      setKerja(false)
    }
  }
  return (
    <Dialog judul={judul} tutup={tutup}>
      <p>{teks}</p>
      {galat && (
        <p role="alert" className="mt-3 text-gagal">
          {galat}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Tombol onClick={tutup}>Batal</Tombol>
        <Tombol utama={!bahaya} bahaya={bahaya} sibuk={kerja && sibuk} onClick={lanjut}>
          {aksi}
        </Tombol>
      </div>
    </Dialog>
  )
}
