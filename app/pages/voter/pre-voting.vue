<script setup lang="ts">
import { ref } from 'vue'
import { useVoterSession } from '~/composables/useVoterSession'

definePageMeta({
  layout: 'voter',
  middleware: 'voter-auth'
})

const { voter } = useVoterSession()

// --- State Liveness & Persetujuan ---
const isAgreed = ref(false)
const isFaceVerified = useState<boolean>('liveness_verified', () => false)
const showLivenessScanner = ref(false)

// 1. Handler saat Checkbox dicentang / diubah
const handleCheckboxChange = () => {
  if (isAgreed.value) {
    // Jika dicentang, segera buka modal kamera liveness
    showLivenessScanner.value = true
  } else {
    // Jika user membatalkan centang, reset status verifikasi wajah
    isFaceVerified.value = false
  }
}

// 2. Handler saat Liveness Berhasil
const onLivenessSuccess = () => {
  showLivenessScanner.value = false
  isFaceVerified.value = true
  // isAgreed tetap bernilai true
}

// 3. Handler saat Liveness Gagal atau Dibatalkan
const onLivenessFailed = (reason?: string) => {
  if (reason) {
    console.warn('[Liveness] Verifikasi dibatalkan atau gagal:', reason)
  }
  showLivenessScanner.value = false
  isAgreed.value = false
  isFaceVerified.value = false
}

// 4. Handler navigasi saat tombol ungu diklik
const handleProceed = () => {
  if (!isFaceVerified.value) return
  navigateTo('/voter/voting')
}
</script>

<template>
  <div>


    <!-- =================================================
               SESSION IDENTITY
          ================================================== -->
    <section
      class="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-8 p-4 rounded-xl bg-white shadow-sm border border-purple-100/50">

      <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">

        <div
          class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-purple-50 text-[#582be8] font-mono font-semibold">
          <span class="w-1.5 h-1.5 rounded-full bg-[#582be8] animate-ping"></span>

          Identitas Terverifikasi
        </div>

        <span class="text-slate-300">•</span>

        <div class="flex items-center gap-2 text-slate-800">
          <i class="fa-solid fa-id-card text-[#582be8] text-sm" aria-hidden="true"></i>

          <span class="font-semibold">
            {{ voter?.name || 'Mahasiswa Pemilih' }}
          </span>

          <span class="font-mono text-slate-400">
            ({{ voter?.nim || 'NIM' }})
          </span>
        </div>

        <span class="text-slate-300">•</span>

        <span>
          {{ voter?.faculty || 'Fakultas' }}
        </span>

      </div>


      <div
        class="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-purple-100 text-[#582be8] font-mono text-[10px] font-medium self-start lg:self-center">
        <i class="fa-solid fa-scale-balanced text-xs" aria-hidden="true"></i>

        PRA-BILIK SUARA:
        WAJIB DISETUJUI
      </div>

    </section>


    <!-- =================================================
               PROGRESS STEPPER
          ================================================== -->
    <section class="mb-12">

      <div class="p-6 rounded-xl bg-white shadow-sm border border-purple-100/50">

        <div class="flex items-center justify-between mb-3">
          <span class="text-[10px] font-mono text-[#582be8] font-semibold uppercase tracking-wider">
            Progres Alur Pemilihan
          </span>

          <span class="text-xs font-mono font-semibold text-slate-800">
            Tahap 2 dari 4 (50%)
          </span>
        </div>


        <div class="grid grid-cols-1 md:grid-cols-4 gap-3">

          <!-- Step 1 -->
          <div class="flex items-center gap-3 p-3 rounded-lg bg-slate-50">
            <div class="w-8 h-8 rounded-full bg-[#582be8] text-white flex items-center justify-center shrink-0">
              <i class="fa-solid fa-check text-xs" aria-hidden="true"></i>
            </div>

            <div class="min-w-0">
              <span class="block text-[10px] font-mono text-slate-400">
                Tahap 01
              </span>

              <span class="block text-sm font-semibold truncate">
                Verifikasi Data Pemilih
              </span>
            </div>
          </div>


          <!-- Step 2 -->
          <div class="flex items-center gap-3 p-3 rounded-lg bg-purple-100 text-purple-900">
            <div
              class="w-8 h-8 rounded-full bg-[#582be8] text-white flex items-center justify-center font-mono font-bold shrink-0 shadow-sm">
              2
            </div>

            <div class="min-w-0">
              <span class="block text-[10px] font-mono text-purple-700 font-medium">
                Tahap Saat Ini
              </span>

              <span class="block text-sm font-bold truncate">
                Ketentuan &amp; Regulasi
              </span>
            </div>
          </div>


          <!-- Step 3 -->
          <div class="flex items-center gap-3 p-3 rounded-lg bg-slate-50 opacity-60">
            <div
              class="w-8 h-8 rounded-full bg-slate-200 text-slate-500 flex items-center justify-center font-mono shrink-0">
              3
            </div>

            <div class="min-w-0">
              <span class="block text-[10px] font-mono text-slate-400">
                Tahap 03
              </span>

              <span class="block text-sm font-semibold text-slate-500 truncate">
                Bilik Suara Digital
              </span>
            </div>
          </div>


          <!-- Step 4 -->
          <div class="flex items-center gap-3 p-3 rounded-lg bg-slate-50 opacity-60">
            <div
              class="w-8 h-8 rounded-full bg-slate-200 text-slate-500 flex items-center justify-center font-mono shrink-0">
              4
            </div>

            <div class="min-w-0">
              <span class="block text-[10px] font-mono text-slate-400">
                Tahap 04
              </span>

              <span class="block text-sm font-semibold text-slate-500 truncate">
                Bukti Suara Digital
              </span>
            </div>
          </div>

        </div>

      </div>

    </section>


    <!-- =================================================
               HERO / REGULATION HEADER
          ================================================== -->
    <section class="mb-12">

      <div class="relative overflow-hidden rounded-xl bg-white p-6 lg:p-12 shadow-sm border border-purple-100/50">

        <div class="relative z-10 max-w-4xl">

          <div
            class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-purple-100 text-purple-800 text-[10px] font-mono font-semibold mb-5">
            <i class="fa-solid fa-check text-[10px]" aria-hidden="true"></i>

            Keputusan Panitia PEMIRA
            No. 01/PEMIRA/2026
          </div>

          <h1 class="text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 mb-3">
            Ketentuan Pemilihan &amp;
            Tata Tertib Bilik Suara Digital
          </h1>

          <p class="text-base lg:text-lg text-slate-500 leading-relaxed mb-6">
            Sesuai Keputusan Panitia PEMIRA Universitas Amikom Purwokerto
            Tahun 2026. Mohon baca, cermati, dan setujui
            pedoman integritas pemilihan sebelum membuka surat suara
            elektronik resmi Anda.
          </p>


          <!-- Session Info -->
          <div class="inline-flex flex-wrap items-center gap-4 p-4 rounded-xl bg-purple-50 text-[#582be8]">

            <div class="flex items-center gap-2 text-xs font-mono font-semibold">
              <i class="fa-solid fa-stopwatch text-sm" aria-hidden="true"></i>

              Masa Aktif Sesi Pemilih:
            </div>

            <div
              class="inline-flex items-center px-3 py-1 rounded-md bg-white shadow-sm text-[#582be8] font-mono text-xs font-bold">
              30 Menit
            </div>

            <span class="text-xs text-slate-500">
              Berlaku sejak verifikasi data pemilih hingga suara dikirim.
            </span>

          </div>

        </div>


        <!-- Watermark -->
        <div
          class="absolute -right-8 -bottom-10 opacity-[0.04] pointer-events-none select-none text-[#582be8] text-[200px]">
          <i class="fa-solid fa-scale-balanced" aria-hidden="true"></i>
        </div>

      </div>

    </section>


    <!-- =================================================
               TWO COLUMN CONTENT
          ================================================== -->
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

      <!-- =================================================
                 LEFT COLUMN
            ================================================== -->
      <div class="lg:col-span-7 flex flex-col gap-8">

        <!-- 5 Rules -->
        <section class="p-6 lg:p-8 rounded-xl bg-white shadow-sm border border-purple-100/50">

          <div class="flex items-center justify-between mb-6 pb-3 border-b border-slate-100">

            <div class="flex items-center gap-3">

              <div class="w-10 h-10 rounded-xl bg-purple-100 text-[#582be8] flex items-center justify-center">
                <i class="fa-solid fa-scale-balanced text-lg" aria-hidden="true"></i>
              </div>

              <div>
                <h2 class="text-xl font-semibold text-slate-900">
                  5 Aturan Wajib Pemilih
                </h2>

                <span class="text-[10px] font-mono text-slate-500">
                  Prinsip Konstitusional LUBER JURDIL
                </span>
              </div>

            </div>

            <span
              class="hidden sm:inline-flex px-3 py-1 rounded-full bg-slate-100 text-[10px] font-mono text-[#582be8]">
              Peraturan Panitia PEMIRA
            </span>

          </div>


          <div class="flex flex-col gap-4">

            <!-- Rule 1 -->
            <div class="p-4 rounded-xl bg-slate-50 flex gap-4">
              <div
                class="w-8 h-8 rounded-lg bg-[#582be8] text-white flex items-center justify-center font-mono font-bold shrink-0">
                1
              </div>

              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-base font-bold text-slate-900">
                    Hak Pilih Tunggal (Single-Vote)
                  </span>

                  <span class="px-1.5 py-0.5 rounded bg-white text-[#582be8] text-[10px] font-mono font-semibold">
                    1 NIM = 1 Suara
                  </span>
                </div>

                <p class="text-sm text-slate-500 leading-relaxed mt-1">
                  Setiap mahasiswa aktif yang terdaftar dalam DPT
                  hanya berhak memberikan 1 (satu) suara sah.
                  Setelah suara dikirim, hak pilih Anda langsung
                  berstatus final dan terkunci permanen di sistem.
                </p>
              </div>
            </div>


            <!-- Rule 2 -->
            <div class="p-4 rounded-xl bg-slate-50 flex gap-4">
              <div
                class="w-8 h-8 rounded-lg bg-[#582be8] text-white flex items-center justify-center font-mono font-bold shrink-0">
                2
              </div>

              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-base font-bold text-slate-900">
                    Kerahasiaan Pilihan (Anonim)
                  </span>

                  <span class="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] font-mono font-semibold">
                    Terpisah
                  </span>
                </div>

                <p class="text-sm text-slate-500 leading-relaxed mt-1">
                  Pilihan Anda disimpan secara anonim pada koleksi terpisah dari
                  identitas pemilih dengan pembulatan waktu (fuzzy timestamp).
                  Panitia PEMIRA maupun administrator tidak dapat mengaitkan
                  identitas Anda dengan paslon yang dipilih.
                </p>
              </div>
            </div>


            <!-- Rule 3 -->
            <div class="p-4 rounded-xl bg-slate-50 flex gap-4">
              <div
                class="w-8 h-8 rounded-lg bg-[#582be8] text-white flex items-center justify-center font-mono font-bold shrink-0">
                3
              </div>

              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-base font-bold text-slate-900">
                    Larangan Dokumentasi di Bilik
                  </span>

                  <span class="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-mono font-semibold">
                    Dilarang Screenshot
                  </span>
                </div>

                <p class="text-sm text-slate-500 leading-relaxed mt-1">
                  Dilarang keras mengambil tangkapan layar
                  (screenshot), merekam video, atau memotret
                  tampilan surat suara saat mencoblos untuk
                  keperluan jual-beli suara atau pembuktian
                  paksaan oleh pihak mana pun.
                </p>
              </div>
            </div>


            <!-- Rule 4 -->
            <div class="p-4 rounded-xl bg-slate-50 flex gap-4">
              <div
                class="w-8 h-8 rounded-lg bg-[#582be8] text-white flex items-center justify-center font-mono font-bold shrink-0">
                4
              </div>

              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-base font-bold text-slate-900">
                    Larangan Joki &amp; Pengalihan Hak
                  </span>

                  <span class="px-1.5 py-0.5 rounded bg-white text-[#582be8] text-[10px] font-mono font-semibold">
                    Otentik Mandiri
                  </span>
                </div>

                <p class="text-sm text-slate-500 leading-relaxed mt-1">
                  Akses login menggunakan kredensial verifikasi data pemilih
                  bersifat privat. Menyerahkan akun kepada tim
                  sukses, pasangan calon, atau pihak ketiga
                  merupakan pelanggaran tata tertib pemilihan.
                </p>
              </div>
            </div>


            <!-- Rule 5 -->
            <div class="p-4 rounded-xl bg-slate-50 flex gap-4">
              <div
                class="w-8 h-8 rounded-lg bg-[#582be8] text-white flex items-center justify-center font-mono font-bold shrink-0">
                5
              </div>

              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-base font-bold text-slate-900">
                    Token Sesi Sekali Pakai
                  </span>

                  <span class="px-1.5 py-0.5 rounded bg-white text-[#582be8] text-[10px] font-mono font-semibold">
                    One-Time Token
                  </span>
                </div>

                <p class="text-sm text-slate-500 leading-relaxed mt-1">
                  Begitu Anda menekan tombol
                  <strong class="text-slate-900">
                    "Kirim &amp; Kunci Suara"
                  </strong>,
                  sesi voting Anda langsung ditandai selesai oleh server sistem.
                  Tidak ada pembatalan atau pengubahan suara setelah transaksi dikonfirmasi.
                </p>
              </div>
            </div>

          </div>

        </section>


        <!-- Sanctions -->
        <section class="p-6 lg:p-8 rounded-xl bg-white shadow-sm border border-purple-100/50">

          <div class="flex items-start gap-4">

            <div class="w-10 h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
              <i class="fa-solid fa-triangle-exclamation text-lg" aria-hidden="true"></i>
            </div>

            <div>

              <h2 class="text-xl font-semibold text-slate-900">
                Konsekuensi Hukum &amp; Sanksi Akademik
              </h2>

              <span class="text-[10px] font-mono text-red-600 font-medium">
                Berdasarkan UU Ormawa &amp; Pemira Mahasiswa Pasal 38
              </span>

              <p class="text-sm text-slate-500 leading-relaxed mt-2">
                Segala bentuk kecurangan, pemalsuan identitas,
                intimidasi pemilih, atau manipulasi aliran data
                voting akan ditindak lanjuti oleh Dewan Kehormatan
                Pemilihan dan Panitia Pengawas Pemilu (Panwaslu).
              </p>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">

                <div class="p-3 rounded-lg bg-slate-50 flex items-center gap-2">
                  <i class="fa-solid fa-xmark text-red-500 text-xs shrink-0" aria-hidden="true"></i>

                  <span class="text-xs font-semibold text-slate-800">
                    Pembatalan Hak Pilih Terdaftar
                  </span>
                </div>

                <div class="p-3 rounded-lg bg-slate-50 flex items-center gap-2">
                  <i class="fa-solid fa-scale-balanced text-red-500 text-xs shrink-0" aria-hidden="true"></i>

                  <span class="text-xs font-semibold text-slate-800">
                    Sanksi Skorsing Akademik 1 Semester
                  </span>
                </div>

              </div>

            </div>

          </div>

        </section>

      </div>


      <!-- =================================================
                 RIGHT COLUMN
            ================================================== -->
      <div class="lg:col-span-5 flex flex-col gap-8">

        <!-- Timeline -->
        <section class="p-6 lg:p-8 rounded-xl bg-white shadow-sm border border-purple-100/50">

          <div class="flex items-center justify-between mb-6 pb-3 border-b border-slate-100">

            <div class="flex items-center gap-3">

              <div class="w-10 h-10 rounded-xl bg-purple-100 text-[#582be8] flex items-center justify-center">
                <i class="fa-solid fa-list-check text-lg" aria-hidden="true"></i>
              </div>

              <div>
                <h2 class="text-xl font-semibold text-slate-900">
                  Tahapan Setelah Pemungutan Suara
                </h2>

                <span class="text-[10px] text-slate-500">
                  Alur Pemrosesan &amp; Penetapan Hasil
                </span>
              </div>

            </div>

            <span class="text-[10px] font-mono text-[#582be8] font-bold">
              PEMIRA 2026
            </span>

          </div>


          <!-- Timeline -->
          <div class="relative pl-6 space-y-7">

            <div class="absolute left-2.5 top-3 bottom-3 w-0.5 bg-slate-200"></div>


            <!-- Timeline 1 -->
            <div class="relative">

              <div
                class="absolute -left-6 top-1.5 w-5 h-5 rounded-full bg-[#582be8] flex items-center justify-center ring-4 ring-white">
                <span class="w-2 h-2 rounded-full bg-white"></span>
              </div>

              <div class="flex items-center justify-between gap-2">
                <span class="text-[10px] font-mono text-[#582be8] font-bold uppercase">
                  Tahap 01
                </span>

                <span class="px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-mono">
                  Penutupan Akses
                </span>
              </div>

              <span class="block text-base font-bold text-slate-900 mt-1">
                Penutupan Bilik Suara
              </span>

              <p class="text-xs text-slate-500 leading-relaxed mt-1">
                Akses pemungutan suara ditutup otomatis oleh panitia sesuai jadwal agenda pemilihan yang berlaku.
              </p>

            </div>


            <!-- Timeline 2 -->
            <div class="relative">

              <div
                class="absolute -left-6 top-1.5 w-5 h-5 rounded-full bg-purple-600 flex items-center justify-center ring-4 ring-white">
                <span class="w-2 h-2 rounded-full bg-white"></span>
              </div>

              <div class="flex items-center justify-between gap-2">
                <span class="text-[10px] font-mono text-purple-600 font-bold uppercase">
                  Tahap 02
                </span>

                <span
                  class="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-[10px] font-mono font-semibold">
                  Hitung Otomatis
                </span>
              </div>

              <span class="block text-base font-bold text-slate-900 mt-1">
                Rekapitulasi Suara
              </span>

              <p class="text-xs text-slate-500 leading-relaxed mt-1">
                Total perolehan suara dihitung otomatis dari koleksi surat suara anonim oleh sistem untuk panitia PEMIRA.
              </p>

            </div>


            <!-- Timeline 3 -->
            <div class="relative">

              <div
                class="absolute -left-6 top-1.5 w-5 h-5 rounded-full bg-[#582be8] flex items-center justify-center ring-4 ring-white">
                <span class="w-2 h-2 rounded-full bg-white"></span>
              </div>

              <div class="flex items-center justify-between gap-2">
                <span class="text-[10px] font-mono text-[#582be8] font-bold uppercase">
                  Tahap 03
                </span>

                <span
                  class="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-[10px] font-mono font-semibold">
                  Verifikasi Resi
                </span>
              </div>

              <span class="block text-base font-bold text-slate-900 mt-1">
                Verifikasi Resi Bukti Suara
              </span>

              <p class="text-xs text-slate-500 leading-relaxed mt-1">
                Panitia dan pengawas dapat memeriksa keabsahan resi QR Code (<code class="font-mono">HMAC-SHA256</code>) tanpa membuka pilihan kandidat.
              </p>

            </div>


            <!-- Timeline 4 -->
            <div class="relative">

              <div
                class="absolute -left-6 top-1.5 w-5 h-5 rounded-full bg-slate-200 flex items-center justify-center ring-4 ring-white">
                <span class="w-2 h-2 rounded-full bg-slate-500"></span>
              </div>

              <div class="flex items-center justify-between gap-2">
                <span class="text-[10px] font-mono text-slate-500 font-bold uppercase">
                  Tahap 04
                </span>

                <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-mono">
                  Hasil Resmi
                </span>
              </div>

              <span class="block text-base font-bold text-slate-900 mt-1">
                Penetapan Hasil Resmi
              </span>

              <p class="text-xs text-slate-500 leading-relaxed mt-1">
                Hasil akhir diumumkan oleh Panitia PEMIRA sesuai prosedur dan ketentuan resmi Universitas Amikom Purwokerto.
              </p>

            </div>

          </div>

        </section>


        <!-- Ballot Receipt -->
        <section class="p-6 rounded-xl bg-purple-50 border border-purple-100">

          <div class="flex items-center gap-2 text-[#582be8]">
            <i class="fa-solid fa-receipt text-sm" aria-hidden="true"></i>

            <span class="text-[10px] font-mono font-bold uppercase tracking-wider">
              Transparansi Pemilih
            </span>
          </div>

          <h2 class="text-xl font-semibold text-slate-900 mt-2">
            Bukti Suara Digital &amp; QR Code
          </h2>

          <p class="text-xs text-slate-500 leading-relaxed mt-2">
            Setelah selesai mencoblos di bilik suara, sistem akan
            membuat <strong class="text-slate-800">token resi HMAC-SHA256</strong>
            unik dan kode QR. Anda dapat menyalin atau mengunduhnya sebagai
            tanda terima partisipasi yang sah tanpa membuka pilihan kandidat Anda.
          </p>

          <div class="flex items-center gap-2 mt-3 text-[#582be8] text-[10px] font-mono font-semibold">
            <i class="fa-solid fa-check text-[10px]" aria-hidden="true"></i>

            <span>Dapat Diverifikasi Panitia PEMIRA Secara Anonim</span>
          </div>

        </section>


        <!-- Helpdesk -->
        <section class="p-6 rounded-xl bg-white shadow-sm border border-purple-100/50">

          <div class="flex items-center gap-2">
            <i class="fa-solid fa-phone text-[#582be8] text-sm" aria-hidden="true"></i>

            <h2 class="text-base font-bold text-slate-900">
              Pusat Bantuan &amp; Pengaduan Panwaslu
            </h2>
          </div>

          <p class="text-xs text-slate-500 mt-2">
            Mengalami kendala teknis perangkat atau mencurigai
            adanya intervensi pihak luar?
          </p>

          <div class="flex flex-col gap-2 mt-3">

            <a href="tel:+6281299887766"
              class="flex items-center justify-between gap-3 p-2 rounded-lg bg-slate-50 text-[#582be8] hover:bg-purple-50 transition text-[10px] font-mono">
              <span class="inline-flex items-center gap-1.5">
                <i class="fa-solid fa-phone" aria-hidden="true"></i>
                <span>Hotline WhatsApp Panitia PEMIRA:</span>
              </span>

              <span class="font-bold">
                +62 812-9988-7766
              </span>
            </a>

            <a href="mailto:panwaslu.pemira@kampus.ac.id"
              class="flex items-center justify-between gap-3 p-2 rounded-lg bg-slate-50 text-[#582be8] hover:bg-purple-50 transition text-[10px] font-mono">
              <span class="inline-flex items-center gap-1.5">
                <i class="fa-solid fa-envelope" aria-hidden="true"></i>
                <span>Email Panwaslu:</span>
              </span>

              <span class="font-bold">
                panwaslu.pemira@kampus.ac.id
              </span>
            </a>

          </div>

        </section>

      </div>

    </div>


    <!-- =================================================
               CONSENT
          ================================================== -->
    <section class="mt-12">

      <div class="p-6 lg:p-8 rounded-xl bg-white shadow-md border border-purple-100/50 flex flex-col gap-6">

        <!-- Agreement -->
        <label
          class="group flex items-start gap-4 p-4 rounded-xl bg-slate-50 hover:bg-purple-50/50 transition-colors cursor-pointer"
        >
          <input
            v-model="isAgreed"
            type="checkbox"
            @change="handleCheckboxChange"
            class="mt-1 w-5 h-5 rounded border-purple-200 text-[#582be8] focus:ring-purple-200 shrink-0 cursor-pointer"
          />

          <div class="flex flex-col gap-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-base font-bold text-slate-900 group-hover:text-[#582be8] transition-colors">
                Pernyataan Kepatuhan &amp; Integritas Pemilih
              </span>
              <span
                v-if="isFaceVerified"
                class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800"
              >
                <i class="fa-solid fa-check text-[10px]" aria-hidden="true"></i>
                <span>Wajah Terverifikasi</span>
              </span>
            </div>

            <span class="text-sm text-slate-500 leading-relaxed">
              Saya menyatakan dengan sadar bahwa saya telah membaca,
              memahami, dan menyetujui seluruh ketentuan tata tertib
              Pemilihan Raya Mahasiswa 2026. Saya menggunakan hak
              suara ini secara langsung, bebas, rahasia, jujur, adil,
              tanpa paksaan, dan bersedia menerima sanksi apabila
              melanggar peraturan perundang-undangan yang berlaku.
            </span>
          </div>
        </label>

        <!-- Actions -->
        <div class="flex flex-col sm:flex-row items-center justify-between gap-4 pt-1">
          <!-- Back -->
          <NuxtLink
            to="/voter/login"
            class="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-slate-50 text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition font-semibold text-sm"
          >
            <i class="fa-solid fa-arrow-left text-xs" aria-hidden="true"></i>
            <span>Kembali ke Verifikasi Data</span>
          </NuxtLink>

          <!-- Right -->
          <div class="w-full sm:w-auto flex flex-col sm:flex-row items-center gap-4">
            <div class="hidden md:flex items-center gap-2 text-[10px] font-mono text-slate-400">
              <i class="fa-solid fa-lock text-[10px]" aria-hidden="true"></i>
              <span>Transmisi HTTPS &amp; Sesi Terverifikasi</span>
            </div>

            <!-- Proceed Button (Hanya aktif jika wajah sudah terverifikasi) -->
            <button
              type="button"
              :disabled="!isFaceVerified"
              @click="handleProceed"
              :class="[
                'w-full sm:w-auto inline-flex items-center justify-center gap-3 px-8 py-3 rounded-xl font-semibold text-sm transition-all',
                isFaceVerified
                  ? 'bg-[#582be8] text-white shadow-md shadow-purple-600/20 hover:bg-[#471ec7] hover:shadow-lg active:scale-95 cursor-pointer'
                  : 'bg-[#582be8] text-white opacity-50 cursor-not-allowed'
              ]"
            >
              <span>Setujui &amp; Masuk ke Bilik Suara</span>
              <i class="fa-solid fa-arrow-right text-sm" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- Modal Scanner Liveness Detection (Muncul otomatis saat checkbox dicentang) -->
    <Teleport to="body">
      <div
        v-if="showLivenessScanner"
        class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-xs animate-fade-in"
      >
        <div class="relative w-full max-w-md">
          <ClientOnly>
            <LivenessAuth
              @verified="onLivenessSuccess"
              @failed="onLivenessFailed"
            />
            <template #fallback>
              <div class="p-8 bg-white rounded-3xl shadow-xl flex flex-col items-center">
                <div class="w-10 h-10 border-4 border-purple-500 border-t-transparent rounded-full animate-spin mb-3"></div>
                <p class="text-xs text-slate-500 font-medium">Menyiapkan kamera verifikasi kehadiran...</p>
              </div>
            </template>
          </ClientOnly>
        </div>
      </div>
    </Teleport>
  </div>
</template>