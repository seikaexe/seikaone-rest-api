import { usePageMeta } from '../hooks/usePageMeta';
import { PageHead } from '../components/ui';

const content = {
  privacy: {
    title: 'Privacy Policy',
    body: [
      'Kebijakan Privasi ini menjelaskan bagaimana Seika One mengumpulkan, menggunakan, menyimpan, dan melindungi informasi ketika pengguna mengakses situs, membuat akun, mengelola API key, atau menggunakan endpoint yang tersedia.',
      'Dengan menggunakan layanan, pengguna menyatakan telah membaca kebijakan ini dan memahami pemrosesan data yang dijelaskan di dalamnya.',
      'Data akun yang dapat diproses meliputi alamat email, nama tampilan, hash kata sandi, identitas OAuth apabila digunakan, paket layanan, tanggal pendaftaran, foto profil yang dipilih pengguna, serta data penggunaan yang diperlukan untuk menyediakan akun.',
      'Kata sandi tidak disimpan sebagai teks biasa, sistem menyimpan hasil hash kata sandi menggunakan mekanisme keamanan yang sesuai, API key juga tidak disimpan dalam bentuk utuh melainkan sebagai hash dan informasi identifikasi terbatas seperti prefix serta empat karakter terakhir.',
      'Log request API dapat mencakup metode HTTP, pola route, kode status, durasi pemrosesan, waktu request, identitas internal key, dan prefix API key, aplikasi tidak bermaksud menyimpan isi body, nilai query, header autentikasi, atau alamat IP di dalam log request pengguna.',
      'Data penggunaan dipakai untuk menghitung kuota, statistik, tingkat keberhasilan, leaderboard, pembatasan penyalahgunaan, serta pemecahan masalah teknis, leaderboard hanya menampilkan nama publik, status paket atau role yang relevan, foto profil apabila tersedia, dan jumlah request tanpa menampilkan alamat email.',
      'Informasi feedback yang dikirim melalui formulir dapat disimpan pada sistem dan diteruskan ke alamat email pengelola apabila konfigurasi pengiriman email telah diaktifkan, pengguna sebaiknya tidak menyertakan kata sandi, API key, atau informasi rahasia lain di dalam feedback.',
      'Seika One dapat menggunakan penyedia infrastruktur dan autentikasi pihak ketiga untuk menjalankan layanan, termasuk penyimpanan data, hosting, serta login OAuth, penyedia tersebut memproses data sesuai fungsi dan kebijakan masing-masing.',
      'Data disimpan selama diperlukan untuk menjalankan layanan, menjaga keamanan, memenuhi kewajiban yang berlaku, menyelesaikan sengketa, dan mempertahankan catatan transaksi atau penggunaan yang sah, periode retensi dapat berbeda menurut jenis data dan kebutuhan operasional.',
      'Pengguna bertanggung jawab menjaga kerahasiaan password, sesi login, dan API key, segera mengganti atau mencabut API key apabila diduga diketahui pihak lain, serta memastikan perangkat dan akun email yang digunakan tetap aman.',
      'Pengguna dapat memperbarui nama tampilan, foto profil, kata sandi, dan API key melalui fitur akun yang tersedia, permintaan terkait akses atau penghapusan data dapat disampaikan kepada pengelola melalui kanal kontak resmi yang dicantumkan pada situs.',
      'Seika One menerapkan langkah teknis dan organisasi yang wajar untuk membatasi akses tidak sah, namun tidak ada sistem elektronik yang dapat dijamin aman sepenuhnya dan pengelola tidak dapat menjamin ketersediaan layanan tanpa gangguan.',
      'Situs dapat memperbarui Kebijakan Privasi ini untuk menyesuaikan perubahan fitur, infrastruktur, atau ketentuan hukum, versi terbaru akan dipublikasikan pada halaman ini dan berlaku sejak ditampilkan.',
      'Kebijakan ini merupakan informasi operasional layanan dan bukan nasihat hukum, pengelola perlu meninjau kesesuaiannya dengan proses bisnis serta peraturan perlindungan data yang berlaku sebelum penggunaan produksi.'
    ],
  },
  terms: {
    title: 'Terms of Service',
    body: [
      'Ketentuan Layanan ini mengatur akses dan penggunaan situs Seika One, dashboard akun, API key, dokumentasi, endpoint, serta seluruh fitur yang disediakan melalui layanan.',
      'Dengan mendaftar, masuk, membuat API key, atau mengirim request ke layanan, pengguna menyetujui ketentuan ini, apabila pengguna tidak menyetujui ketentuan, pengguna harus berhenti menggunakan layanan.',
      'Pengguna wajib memberikan informasi akun yang benar, menjaga kerahasiaan kredensial, menggunakan akun secara bertanggung jawab, dan segera mengambil tindakan apabila mengetahui adanya penggunaan akun tanpa izin.',
      'API key bersifat rahasia dan hanya boleh digunakan oleh pemilik akun atau sistem yang secara sah diberi wewenang, pengguna dilarang mempublikasikan key pada repositori publik, kode sisi klien, tangkapan layar, atau media lain yang dapat diakses pihak tidak berwenang.',
      'Pengguna hanya boleh menggunakan endpoint untuk tujuan yang sah dan wajib mematuhi hukum, hak cipta, ketentuan platform sumber, privasi pihak lain, serta batas teknis dari layanan yang diakses.',
      'Pengguna dilarang melakukan spam, mengirim request yang membebani infrastruktur secara tidak wajar, mencoba melewati autentikasi atau pembatasan kuota, mengganggu ketersediaan layanan, mengakses data tanpa izin, atau menggunakan layanan untuk aktivitas yang melanggar hukum.',
      'Setiap paket dapat memiliki batas request harian, batas request per menit, jumlah API key, masa aktif, dan fitur yang berbeda, informasi paket yang ditampilkan pada halaman Buy Plan menjadi acuan untuk paket yang sedang ditawarkan.',
      'Kuota dihitung berdasarkan kebijakan sistem dan dapat diperbarui sesuai zona waktu serta konfigurasi layanan, request yang ditolak sebelum diterima sebagai pemakaian tidak selalu dihitung sebagai request berhasil dan rincian pemakaian dapat dilihat melalui Dashboard atau Request Log.',
      'Pembayaran paket diproses melalui metode pembayaran yang ditampilkan pada situs, aktivasi paket mengikuti konfirmasi pembayaran, pengguna wajib memeriksa paket, periode, nominal, serta informasi transaksi sebelum menyelesaikan pembayaran.',
      'Kecuali dinyatakan secara tegas oleh pengelola atau diwajibkan oleh hukum, pembayaran yang telah berhasil diproses tidak otomatis dapat dikembalikan, kesalahan pembayaran atau kendala transaksi dapat diajukan melalui kanal bantuan resmi.',
      'Pengelola dapat membatasi request, menangguhkan API key, menonaktifkan akun, atau menghentikan akses apabila terdapat indikasi penyalahgunaan, pelanggaran ketentuan, risiko keamanan, kewajiban hukum, atau gangguan terhadap layanan.',
      'Layanan dapat mengalami pemeliharaan, perubahan endpoint, pembaruan dokumentasi, penyesuaian kuota, atau penghentian fitur, pengelola akan berupaya memberikan informasi perubahan melalui situs apabila memungkinkan.',
      'Layanan disediakan sebagaimana tersedia, pengelola tidak menjamin bahwa seluruh endpoint selalu aktif, hasil selalu akurat, kompatibilitas selalu terjaga, atau layanan selalu tersedia tanpa gangguan.',
      'Sejauh diizinkan oleh hukum, pengelola tidak bertanggung jawab atas kerugian tidak langsung, kehilangan data, kehilangan peluang, gangguan usaha, atau dampak yang timbul dari penggunaan maupun ketidakmampuan menggunakan layanan.',
      'Pengguna bertanggung jawab atas aktivitas yang dilakukan menggunakan akun dan API key miliknya, termasuk memastikan bahwa penggunaan hasil endpoint tidak melanggar hak atau ketentuan pihak lain.',
      'Pengelola dapat memperbarui ketentuan ini dari waktu ke waktu, penggunaan layanan setelah perubahan dipublikasikan dianggap sebagai penerimaan terhadap ketentuan terbaru.',
      'Jika satu ketentuan dinyatakan tidak berlaku, ketentuan lainnya tetap berlaku sepanjang dapat diterapkan, ketentuan ini ditafsirkan berdasarkan hukum yang berlaku di wilayah operasional pengelola.'
    ],
  },
} as const;

export default function Legal({ kind }: { kind: keyof typeof content }) {
  const c = content[kind];
  usePageMeta(c.title);
  return (
    <section className="container section narrow">
      <PageHead eyebrow="Legal" title={c.title} />
      <div className="card block prose">{c.body.map((p) => <p key={p}>{p}</p>)}</div>
    </section>
  );
}
