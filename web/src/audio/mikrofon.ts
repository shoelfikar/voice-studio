export type Mikrofon = { sejak: number; level: () => number; hentikan: () => void; hasil: Promise<Blob> }

/** Alasan tombol Rekam tidak bisa dipakai, atau kosong. */
export const alasanRekam = () => (navigator.mediaDevices ? '' : 'Rekam hanya bisa lewat HTTPS. Kamu tetap bisa mengunggah rekaman.')

/** Mulai merekam. Berhenti sendiri setelah `batas` detik atau bila mikrofonnya dicabut. */
export async function bukaMikrofon(batas: number): Promise<Mikrofon> {
  let aliran: MediaStream
  try {
    aliran = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch (e) {
    const ditolak = e instanceof DOMException && e.name === 'NotAllowedError'
    throw new Error(ditolak ? 'Browser memblokir mikrofon. Izinkan lewat pengaturan situs, atau unggah rekaman.' : 'Mikrofon tidak ditemukan. Sambungkan mikrofon, atau unggah rekaman.')
  }
  const konteks = new AudioContext()
  const ukur = konteks.createAnalyser()
  ukur.fftSize = 8192 // lebih panjang dari jeda antarbacaan, supaya tidak ada suara yang terlewat
  const data = new Float32Array(ukur.fftSize)
  konteks.createMediaStreamSource(aliran).connect(ukur)

  const isi: Blob[] = []
  const perekam = new MediaRecorder(aliran)
  const hentikan = () => perekam.state !== 'inactive' && perekam.stop()
  const habis = setTimeout(hentikan, batas * 1000)
  perekam.ondataavailable = (e) => isi.push(e.data)
  const hasil = new Promise<Blob>((jadi) => {
    perekam.onstop = () => {
      clearTimeout(habis)
      aliran.getTracks().forEach((t) => t.stop())
      konteks.close()
      jadi(new Blob(isi, { type: perekam.mimeType }))
    }
  })
  perekam.start()
  return {
    sejak: performance.now(),
    hasil,
    hentikan,
    level: () => {
      ukur.getFloatTimeDomainData(data)
      return Math.sqrt(data.reduce((a, x) => Math.max(a, Math.abs(x)), 0))
    },
  }
}
