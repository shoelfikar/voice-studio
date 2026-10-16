import { useState, type FormEvent } from 'react'
import { api, pesan } from '../api'
import { Isian } from '../components/dasar/Isian'
import { Tombol } from '../components/dasar/Tombol'
import { NamaAplikasi } from '../components/Kerangka'

export function Masuk({ selesai }: { selesai: () => Promise<void> }) {
  const [galat, setGalat] = useState('')
  const [sibuk, setSibuk] = useState(false)

  const kirim = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (sibuk) return
    const f = new FormData(e.currentTarget)
    setSibuk(true)
    setGalat('')
    try {
      await api('POST', '/login', { username: String(f.get('username')).trim(), password: f.get('password') })
      await selesai()
    } catch (e) {
      setGalat(pesan(e))
      setSibuk(false)
    }
  }

  return (
    <FormPenuh judul="Masuk" kirim={kirim}>
      <Isian label="Username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus />
      <Isian label="Password" name="password" type="password" autoComplete="current-password" required galat={galat} />
      <Tombol utama type="submit" sibuk={sibuk && 'Memeriksa…'}>
        Masuk
      </Tombol>
      <p className="text-teks-2">Belum punya akun? Minta ke admin.</p>
    </FormPenuh>
  )
}

export function FormPenuh({ judul, kirim, children }: { judul: string; kirim: (e: FormEvent<HTMLFormElement>) => void; children: React.ReactNode }) {
  return (
    <>
      <header className="p-4">
        <NamaAplikasi />
      </header>
      <main className="mx-auto max-w-form px-4 pt-8 pb-4 lebar:pt-24">
        <h1 className="mb-6 text-judul font-semibold">{judul}</h1>
        <form onSubmit={kirim} className="flex flex-col gap-4">
          {children}
        </form>
      </main>
    </>
  )
}
