import { useEffect, useMemo, useState } from 'react'
import { api, pesan } from '../api'
import type { Bagian, Naskah, Versi } from '../naskah'
import { jam } from '../pemutar'
import { warnaSuara } from '../suara'
import { useRincian, useSuara } from '../usePemutar'
import { Dialog } from './dasar/Dialog'
import { Tombol } from './dasar/Tombol'
import { Pita, TombolPutar } from './Pemutar'

type Props = { bagian: Bagian; urutan: (b: Bagian) => number; nomor: number; dipakai: (n: Naskah) => void; tutup: () => void }

/** Semua versi satu bagian dengan satu pemutar. Berpindah versi mempertahankan posisi putar. */
export function BandingVersi({ bagian, urutan, nomor, dipakai, tutup }: Props) {
  const [versi, setVersi] = useState<Versi[]>()
  const [dipilih, setDipilih] = useState('')
  const [sebelum, setSebelum] = useState('') // versi yang terakhir didengar selain yang dipilih
  const [galat, setGalat] = useState('')
  const [menyimpan, setMenyimpan] = useState(false)
  const suara = useSuara(
    () => {},
    () => setGalat('Audio versi ini tidak bisa diputar. Coba lagi.'),
  )
  const rincian = useRincian(versi?.map((v) => v.id) ?? [])

  useEffect(() => {
    api<Versi[]>('GET', `/segments/${bagian.id}/takes`).then(
      (v) => {
        const urut = v.toReversed()
        setVersi(urut)
        setDipilih((d) => d || bagian.audio)
        setSebelum((s) => s || (urut.find((x) => x.id !== bagian.audio)?.id ?? ''))
      },
      (e) => setGalat(pesan(e)),
    )
  }, [bagian.id, bagian.audio])

  const kini = versi?.find((v) => v.id === dipilih)
  const pita = useMemo(() => (kini ? [{ ...bagian, id: kini.id, audio: kini.id, ready: true, duration_ms: kini.duration_ms }] : []), [bagian, kini])
  const pilih = (v: Versi, putar = suara.main) => {
    if (!kini || v.id === kini.id) return
    setSebelum(kini.id)
    setDipilih(v.id)
    setGalat('')
    // Kecepatan versi bisa berbeda, jadi yang disamakan adalah tempatnya di teks, bukan detiknya.
    suara.buka(v.id, (suara.detik() / kini.duration_ms) * v.duration_ms, putar)
  }
  const putar = () => {
    if (!kini) return
    setGalat('')
    if (suara.main) suara.jeda()
    else suara.buka(kini.id, suara.detik() < kini.duration_ms / 1000 - 0.05 ? suara.detik() : 0, true)
  }
  const pakai = async () => {
    setMenyimpan(true)
    setGalat('')
    try {
      dipakai(await api<Naskah>('PUT', `/segments/${bagian.id}/selected-take`, { take_id: dipilih }))
    } catch (e) {
      setGalat(pesan(e))
      setMenyimpan(false)
    }
  }

  return (
    <Dialog judul={`Versi bagian ${nomor}`} tutup={tutup} className="lebar:max-w-3xl!">
      <audio {...suara.sifat} />
      {!versi && !galat && <p role="status">Memuat versi…</p>}
      {versi && (
        <fieldset className="grid gap-2 pb-4 lebar:grid-cols-2">
          <legend className="sr-only">Versi yang didengarkan</legend>
          {versi.map((v, i) => (
            <label key={v.id} className={`flex cursor-pointer gap-3 rounded-kontrol border p-3 ${v.id === dipilih ? 'border-aksen bg-latar' : 'border-garis hover:bg-angkat'}`}>
              <input type="radio" name="versi" checked={v.id === dipilih} onChange={() => pilih(v)} className="mt-1 size-4 shrink-0 accent-aksen" />
              <span className="min-w-0">
                <span className="block font-medium">
                  Versi {versi.length - i}
                  {v.id === bagian.audio && ', dipakai'}
                </span>
                <span className="block text-kecil text-teks-2 tabular-nums">
                  {v.voice_name}, {v.speed.toLocaleString('id-ID', { minimumFractionDigits: 1 })}×, {jam(v.duration_ms / 1000)}
                </span>
                {v.text !== bagian.text && <span className="block text-kecil text-tahan">Teksnya berbeda dari naskah sekarang</span>}
                {(v.voice ?? '') !== (bagian.voice ?? '') && <span className="block text-kecil text-tahan">Suaranya berbeda dari naskah sekarang</span>}
                <span className="mt-1 block wrap-anywhere whitespace-pre-wrap">{v.text}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="sticky -bottom-6 -mx-4 -mb-6 border-t border-garis bg-panel px-4 pt-2 pb-6 lebar:-mx-6 lebar:px-6">
        {galat && (
          <p role="alert" className="py-2 text-gagal">
            {galat}
          </p>
        )}
        {kini && (
          <div className="flex items-center gap-2">
            <TombolPutar main={suara.main} label={suara.main ? 'Jeda' : 'Putar'} onClick={putar} utama className={warnaSuara(urutan(bagian))} />
            <Pita
              bagian={pita}
              urutan={urutan}
              suara={suara}
              kini={kini.id}
              speed={1}
              rincian={rincian}
              ke={(t) => suara.buka(t.id, t.detik, suara.main)}
              label="Posisi putar versi"
            />
          </div>
        )}
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          {sebelum && <Tombol onClick={() => pilih(versi!.find((v) => v.id === sebelum)!, true)} className="max-lebar:basis-full">Putar versi lain dari sini</Tombol>}
          <span className="flex-1 max-lebar:hidden" />
          <Tombol onClick={tutup}>Tutup</Tombol>
          {kini && (
            <Tombol utama disabled={dipilih === bagian.audio} sibuk={menyimpan && 'Menyimpan…'} onClick={pakai}>
              {dipilih === bagian.audio ? 'Sedang dipakai' : 'Pakai versi ini'}
            </Tombol>
          )}
        </div>
      </div>
    </Dialog>
  )
}
