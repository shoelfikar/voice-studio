import { warnaSuara } from '../../suara'

/** Lingkaran berisi huruf depan nama. Pembicara memakai warna suaranya; akun tetap netral. */
export const Inisial = ({ nama, urutan, className = 'size-7' }: { nama: string; urutan?: number; className?: string }) => (
  <span aria-hidden data-huruf={[...nama][0]} className={`inline-grid shrink-0 place-items-center rounded-bulat text-kecil font-semibold uppercase ${urutan === undefined ? 'bg-aksen-lembut text-teks' : `${warnaSuara(urutan)} bg-(--suara) text-di-suara`} ${className} before:content-[attr(data-huruf)]`} />
)
