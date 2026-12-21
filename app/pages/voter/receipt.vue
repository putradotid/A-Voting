<script setup lang="ts">
import { ref, computed } from 'vue'
import QrcodeVue from 'qrcode.vue'
import { useVoterSession } from '~/composables/useVoterSession'

definePageMeta({
  layout: false,
  middleware: 'voter-auth'
})

const { voter, receipt, logout } = useVoterSession()

const electionTitle = computed(() => receipt.value?.electionName || voter.value?.electionName || 'Pemilihan Raya Mahasiswa')
const voterName = computed(() => voter.value?.name || receipt.value?.voter?.name || 'Mahasiswa Pemilih')
const voterNim = computed(() => voter.value?.nim || receipt.value?.voter?.nim || '-')
const voterFaculty = computed(() => {
  const f = voter.value?.faculty || receipt.value?.voter?.faculty || 'Fakultas'
  const m = voter.value?.major || receipt.value?.voter?.major || ''
  return m ? `${f} • ${m}` : f
})
const formattedVotedAt = computed(() => {
  const ts = receipt.value?.votedAt
  if (!ts) return 'Terverifikasi Resmi Panitia PEMIRA'
  try {
    const d = new Date(ts)
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) + ' • ' +
           d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB'
  } catch {
    return ts
  }
})
const receiptToken = computed(() => receipt.value?.receiptToken || 'TOKEN-SEDANG-DIVERIFIKASI')

const isCopied = ref(false)
function copyToken() {
  if (navigator?.clipboard && receiptToken.value) {
    navigator.clipboard.writeText(receiptToken.value)
    isCopied.value = true
    setTimeout(() => { isCopied.value = false }, 2000)
  }
}
</script>

<template>
  <div class="min-h-screen bg-[#f8f9ff] text-[#0b1c30]">

    <!-- HEADER -->
    <header
      class="fixed left-0 right-0 top-0 z-50 bg-white/90 shadow-[0_1px_8px_rgba(88,43,232,0.06)] backdrop-blur-xl print:hidden">
      <div class="mx-auto flex h-20 max-w-[1360px] items-center justify-between gap-4 px-4 lg:px-8">

        <!-- LOGO -->
        <div class="flex items-center gap-6">

          <a href="/voter/booth" class="group flex items-center gap-2">
            <img
              src="/A-voting%20logo.png"
              alt="A-Vote Logo"
              class="h-10 w-10 object-contain shrink-0"
            />

            <div class="flex flex-col">
              <span class="text-xl font-bold leading-none tracking-tight text-[#4000c6]">
                A-VOTE
              </span>

              <span class="mt-1 text-[10px] font-medium uppercase tracking-wider text-[#797488]">
                Sovereign Trust
              </span>
            </div>
          </a>

          <div class="hidden items-center gap-2 border-l border-[#c9c3d9]/30 pl-4 lg:flex">

            <div
              class="inline-flex items-center gap-2 rounded-full bg-[#e9ddff] px-3 py-1 text-[11px] font-medium text-[#23005c]">
              <span class="h-2 w-2 animate-pulse rounded-full bg-[#4000c6]"></span>
              {{ electionTitle }}
            </div>

            <div
              class="inline-flex items-center gap-2 rounded-full bg-[#eff4ff] px-3 py-1 text-[11px] font-medium text-[#4000c6]">
              <span class="material-symbols-outlined text-[14px]">
                lock
              </span>
              Keamanan Suara Aktif
            </div>

          </div>
        </div>

        <!-- USER -->
        <div class="flex items-center gap-4">

          <div class="hidden text-right sm:flex sm:flex-col">
            <span class="text-sm font-semibold leading-tight">
              {{ voter?.name || 'Mahasiswa Pemilih' }}
            </span>

            <span class="text-[11px] leading-tight text-[#484456]">
              Mhs. Aktif / NIM: {{ voter?.nim || '-' }}
            </span>
          </div>

          <div
            class="flex h-8 w-8 items-center justify-center rounded-full bg-[#4000c6] text-white ring-2 ring-[#e6deff] text-xs font-bold">
            {{ voter?.name ? voter.name.split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase() : '👤' }}
          </div>

          <button @click="logout" type="button" title="Keluar / Selesai" class="rounded-lg p-2 text-red-600 hover:bg-red-50 cursor-pointer">
            <span class="material-symbols-outlined text-[20px]">
              logout
            </span>
          </button>

        </div>

      </div>
    </header>


    <!-- MAIN -->
    <main class="receipt-print-main min-h-screen bg-[#f8f9ff] pt-20">

      <div class="receipt-print-container mx-auto w-full max-w-[1360px] px-4 py-8 lg:px-8 lg:py-10">


        <!-- SUCCESS STATUS -->
        <div
          class="receipt-print-banner mb-8 flex flex-col justify-between gap-4 rounded-2xl bg-[#eff4ff] p-4 shadow-sm md:flex-row md:items-center lg:px-7 lg:py-5">

          <div class="flex min-w-0 items-start gap-3 sm:items-center">

            <div
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#4000c6] text-white shadow-md">
              <span class="material-symbols-outlined text-[20px]">
                verified
              </span>
            </div>

            <div class="flex min-w-0 flex-col">

              <div class="flex flex-wrap items-center gap-2">

                <span class="text-base font-semibold leading-tight">
                  Suara Anda Telah Berhasil Dicatat & Tersegel Aman
                </span>

                <span
                  class="inline-flex items-center gap-1 rounded-full bg-[#e9ddff] px-2.5 py-0.5 text-[11px] font-medium uppercase text-[#23005c]">
                  <span class="h-1.5 w-1.5 rounded-full bg-[#4000c6]"></span>
                  SHA-256 Valid
                </span>

              </div>

              <span class="mt-0.5 text-xs text-[#484456]">
                Protokol Demokrasi Digital Mahasiswa •
                Sesi Resmi Panitia PEMIRA 2026
              </span>

            </div>

          </div>


          <div class="flex shrink-0 items-center gap-4 self-end md:self-auto">

            <div class="flex flex-col text-right">

              <span class="text-[10px] uppercase tracking-wider text-[#797488]">
                Waktu Stempel Transaksi
              </span>

              <span class="font-mono text-xs font-semibold">
                {{ formattedVotedAt }}
              </span>

            </div>

            <div class="hidden h-8 w-px bg-[#d3e4fe] sm:block"></div>

            <div
              class="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-[#4000c6] shadow-sm">
              <span class="material-symbols-outlined text-[16px]">
                lock
              </span>
              Terkunci & Sah
            </div>

          </div>

        </div>


        <!-- PROGRESS -->
        <section class="mb-8 rounded-2xl border border-[#dce9ff]/60 bg-white p-4 shadow-sm lg:p-6 print:hidden">

          <div class="mb-4 flex items-center justify-between gap-2 border-b border-[#dce9ff]/40 pb-2">

            <div class="flex items-center gap-2">
              <span class="material-symbols-outlined text-[16px] text-[#4000c6]">
                linear_scale
              </span>

              <span class="text-[11px] font-semibold uppercase tracking-wider text-[#797488]">
                Progres Alur Pemilihan
              </span>
            </div>

            <div class="flex items-center gap-2">

              <span class="text-[11px] font-medium text-[#484456]">
                Tahap 4 dari 4
              </span>

              <span
                class="inline-flex items-center gap-1 rounded-full bg-[#e9ddff] px-2.5 py-0.5 text-[11px] font-semibold text-[#23005c]">
                <span class="h-1.5 w-1.5 rounded-full bg-[#4000c6]"></span>
                100% Selesai
              </span>

            </div>

          </div>


          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">


            <!-- STEP 01 -->
            <div class="flex items-center gap-3 rounded-lg bg-[#eff4ff] p-3">

              <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e9ddff] text-[#4000c6]">
                <span class="material-symbols-outlined text-[18px]">
                  check_circle
                </span>
              </div>

              <div class="flex min-w-0 flex-col">
                <span class="text-[10px] uppercase text-[#797488]">
                  Tahap 01
                </span>

                <span class="truncate text-sm font-semibold">
                  Verifikasi Data Pemilih
                </span>

                <span class="text-[11px] font-medium text-[#4000c6]">
                  Terverifikasi
                </span>
              </div>

            </div>


            <!-- STEP 02 -->
            <div class="flex items-center gap-3 rounded-lg bg-[#eff4ff] p-3">

              <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e9ddff] text-[#4000c6]">
                <span class="material-symbols-outlined text-[18px]">
                  check_circle
                </span>
              </div>

              <div class="flex min-w-0 flex-col">
                <span class="text-[10px] uppercase text-[#797488]">
                  Tahap 02
                </span>

                <span class="truncate text-sm font-semibold">
                  Ketentuan & Regulasi
                </span>

                <span class="text-[11px] font-medium text-[#4000c6]">
                  Disetujui
                </span>
              </div>

            </div>


            <!-- STEP 03 -->
            <div class="flex items-center gap-3 rounded-lg bg-[#eff4ff] p-3">

              <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e9ddff] text-[#4000c6]">
                <span class="material-symbols-outlined text-[18px]">
                  check_circle
                </span>
              </div>

              <div class="flex min-w-0 flex-col">
                <span class="text-[10px] uppercase text-[#797488]">
                  Tahap 03
                </span>

                <span class="truncate text-sm font-semibold">
                  Bilik Suara Digital
                </span>

                <span class="text-[11px] font-medium text-[#4000c6]">
                  Suara Digunakan
                </span>
              </div>

            </div>


            <!-- STEP 04 -->
            <div
              class="flex items-center gap-3 rounded-lg bg-[#582be8] p-3 text-white shadow-[0_2px_8px_-2px_rgba(88,43,232,0.3)]">

              <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#4000c6]">
                <span class="material-symbols-outlined text-[18px]" style="font-variation-settings: 'FILL' 1;">
                  verified
                </span>
              </div>

              <div class="flex min-w-0 flex-col">

                <span class="text-[10px] uppercase text-[#d1c7ff]">
                  Tahap 04
                </span>

                <span class="truncate text-sm font-semibold">
                  Bukti Suara Digital
                </span>

                <span class="flex items-center gap-1 text-[11px] font-semibold text-[#e9ddff]">
                  <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-white"></span>
                  Tersegel Sah
                </span>

              </div>

            </div>

          </div>

        </section>


        <!-- CONTENT -->
        <div class="flex flex-col items-stretch gap-8 lg:flex-row">


          <!-- LEFT -->
          <div class="flex min-w-0 flex-1 flex-col gap-8">


            <!-- RECEIPT CARD -->
            <section class="receipt-print-card relative overflow-hidden rounded-2xl bg-white shadow-xl">

              <div class="h-2 w-full bg-gradient-to-r from-[#4000c6] via-[#8455ef] to-[#e6deff]"></div>

              <div class="receipt-print-card-body p-5 sm:p-8 lg:p-10">


                <!-- TITLE -->
                <div
                  class="mb-7 flex flex-col justify-between gap-4 border-b border-[#dce9ff] pb-6 sm:flex-row sm:items-center print:mb-4 print:pb-4">

                  <div class="flex items-center gap-4">

                    <div
                      class="relative flex h-14 w-14 sm:h-16 sm:w-16 shrink-0 items-center justify-center rounded-2xl bg-[#e6deff] text-[#4000c6] shadow-inner">
                      <span class="material-symbols-outlined text-[32px] sm:text-[36px]" style="font-variation-settings: 'FILL' 1;">
                        check_circle
                      </span>

                      <span class="absolute -right-1 -top-1 flex h-3.5 w-3.5">
                        <span
                          class="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#8455ef] opacity-75"></span>
                        <span class="relative inline-flex h-3.5 w-3.5 rounded-full bg-[#4000c6]"></span>
                      </span>
                    </div>

                    <div>

                      <span class="text-xs font-bold uppercase tracking-widest text-[#4000c6]">
                        Tanda Terima Suara Elektronik
                      </span>

                      <h1 class="mt-0.5 text-2xl sm:text-[28px] lg:text-3xl font-bold tracking-tight">
                        Terima Kasih Atas Partisipasi Anda!
                      </h1>

                    </div>

                  </div>


                  <div class="flex items-center gap-2 self-start rounded-xl bg-[#eff4ff] px-4 py-2.5 sm:self-auto shrink-0">
                    <span class="material-symbols-outlined text-[18px] text-[#6b38d4]">
                      verified_user
                    </span>

                    <span class="font-mono text-xs sm:text-sm font-semibold">
                      PEMIRA 2026/CERT-892
                    </span>
                  </div>

                </div>


                <!-- DESCRIPTION -->
                <p class="mb-8 text-base sm:text-[17px] leading-relaxed text-[#484456] print:mb-4 print:text-sm">

                  Hak suara Anda untuk
                  <span class="font-semibold text-[#0b1c30]">
                    {{ electionTitle }}
                  </span>

                  telah berhasil dicatat ke dalam sistem A-Vote secara sah dan terisolasi.
                  Pilihan kandidat Anda dirahasiakan dan dipisahkan sepenuhnya dari identitas pemilih.

                </p>


                <!-- VOTER INFORMATION -->
                <div class="mb-8 rounded-2xl bg-[#f8f9ff] p-5 sm:p-7 print:mb-4 print:p-4">

                  <div class="grid grid-cols-1 gap-6 md:grid-cols-2">


                    <div class="flex flex-col gap-1.5">

                      <span class="text-[11px] uppercase tracking-wider text-[#797488]">
                        Identitas Pemilih (Terverifikasi)
                      </span>

                      <span class="text-xl sm:text-2xl font-bold tracking-tight">
                        {{ voterName }}
                      </span>

                      <span class="text-xs sm:text-sm text-[#484456]">
                        {{ voterFaculty }}
                      </span>

                    </div>


                    <div class="flex flex-col gap-1.5">

                      <span class="text-[11px] uppercase tracking-wider text-[#797488]">
                        Nomor Induk Mahasiswa (NIM)
                      </span>

                      <div class="flex flex-wrap items-center gap-2">

                        <span class="font-mono text-base sm:text-lg font-bold">
                          {{ voterNim }}
                        </span>

                        <span
                          class="inline-flex items-center gap-1 rounded-full bg-[#e9ddff] px-2.5 py-0.5 text-[11px] font-medium text-[#23005c]">
                          <span class="material-symbols-outlined text-[13px]">
                            domain_verification
                          </span>
                          Data Pemilih Terverifikasi
                        </span>

                      </div>

                      <span class="text-xs sm:text-sm text-[#484456]">
                        Status Hak Pilih: Selesai Digunakan
                      </span>

                    </div>

                  </div>


                  <!-- HASH -->
                  <div class="mt-6 flex flex-col gap-2.5 border-t border-[#dce9ff] pt-5 print:mt-4 print:pt-3">

                    <div class="flex flex-wrap items-center justify-between gap-2">

                      <span class="text-[11px] uppercase tracking-wider text-[#797488]">
                        Token Bukti Partisipasi Pemilih (Participation Token)
                      </span>

                      <span class="flex items-center gap-1 text-xs font-medium text-[#4000c6]">
                        <span class="material-symbols-outlined text-[15px]">
                          shield
                        </span>
                        HMAC-SHA256 Tersegel
                      </span>

                    </div>


                    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-white p-3.5 sm:p-4 shadow-sm border border-[#dce9ff]/60">

                      <span class="min-w-0 flex-1 select-all break-all font-mono text-xs sm:text-sm font-semibold leading-relaxed tracking-tight">
                        {{ receiptToken }}
                      </span>

                      <button type="button"
                        @click="copyToken"
                        class="inline-flex shrink-0 items-center justify-center gap-1.5 self-end sm:self-center rounded-lg bg-[#e6deff] px-4 py-2 text-xs sm:text-sm font-semibold text-[#1b0062] cursor-pointer hover:bg-[#d8ccff] transition print:hidden">
                        <span class="material-symbols-outlined text-[16px]">
                          {{ isCopied ? 'done' : 'content_copy' }}
                        </span>

                        {{ isCopied ? 'Tersalin!' : 'Salin' }}
                      </button>

                    </div>

                  </div>


                  <!-- VALIDATORS -->
                  <div class="mt-5 grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2 print:mt-3 print:gap-3">

                    <div class="flex items-center gap-2.5 rounded-xl bg-white p-3.5">
                      <span class="material-symbols-outlined text-[20px] text-[#6b38d4]">
                        dns
                      </span>

                      <div class="flex min-w-0 flex-col">

                        <span class="text-[11px] text-[#797488]">
                          Node Validator #01
                        </span>

                        <span class="truncate text-xs sm:text-sm font-medium">
                          Server Pusat PPTIK Kampus
                        </span>

                      </div>
                    </div>


                    <div class="flex items-center gap-2.5 rounded-xl bg-white p-3.5">
                      <span class="material-symbols-outlined text-[20px] text-[#6b38d4]">
                        hub
                      </span>

                      <div class="flex min-w-0 flex-col">

                        <span class="text-[11px] text-[#797488]">
                          Node Validator #03
                        </span>

                        <span class="truncate text-xs sm:text-sm font-medium">
                          Saksi Independen & Pengawas PEMIRA
                        </span>

                      </div>
                    </div>

                  </div>

                </div>


                <!-- QR -->
                <div class="flex flex-col items-center gap-6 rounded-2xl bg-[#eff4ff] p-6 text-center sm:flex-row sm:items-center sm:p-7 sm:text-left lg:gap-8 lg:p-8 print:p-4 print:gap-5">

                  <div class="receipt-print-qr-box rounded-2xl bg-white p-3.5 sm:p-4 shadow-sm border border-[#dce9ff]/80 flex items-center justify-center shrink-0 [&_svg]:max-w-full [&_svg]:h-auto">
                    <ClientOnly>
                      <QrcodeVue
                        v-if="receiptToken && receiptToken !== 'TOKEN-SEDANG-DIVERIFIKASI'"
                        :value="receiptToken"
                        :size="210"
                        :margin="2"
                        level="M"
                        render-as="svg"
                      />
                      <div v-else class="h-[190px] w-[190px] sm:h-[210px] sm:w-[210px] flex items-center justify-center text-xs text-slate-400 bg-slate-50 rounded-xl">
                        QR Memuat...
                      </div>
                      <template #fallback>
                        <div class="h-[190px] w-[190px] sm:h-[210px] sm:w-[210px] bg-slate-100 animate-pulse rounded-xl flex items-center justify-center text-xs text-slate-400">
                          QR Memuat...
                        </div>
                      </template>
                    </ClientOnly>
                  </div>


                  <div class="flex min-w-0 flex-1 flex-col">

                    <span class="text-lg sm:text-xl font-semibold text-[#0b1c30]">
                      Stempel QR Validitas Digital
                    </span>

                    <span class="mt-2 text-xs sm:text-sm leading-relaxed text-[#484456]">
                      Pindai melalui kamera HP atau scanner Panitia PEMIRA
                      untuk memeriksa status rekaman suara Anda pada
                      sistem tanpa memaparkan pilihan paslon Anda.
                    </span>

                    <span class="mt-3 inline-flex items-center justify-center sm:justify-start text-xs font-mono font-semibold text-[#4000c6]">
                      Status: RESI DIGITAL RESMI TERDAFTAR
                    </span>

                  </div>

                </div>


                <!-- ACTIONS -->
                <div
                  class="mt-8 flex flex-col items-stretch justify-between gap-4 border-t border-[#dce9ff] pt-6 sm:flex-row sm:items-center print:hidden">

                  <button type="button" onclick="window.print()"
                    class="inline-flex items-center justify-center gap-2 rounded-xl bg-[#582be8] px-6 py-3.5 sm:px-7 sm:py-4 text-sm sm:text-base font-semibold text-white shadow-md transition hover:bg-[#4000c6] cursor-pointer">
                    <span class="material-symbols-outlined text-[20px]">
                      download
                    </span>

                    Unduh Bukti Suara (PDF Receipt)
                  </button>


                  <NuxtLink to="/voter/logout"
                    class="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-100 hover:bg-slate-200 px-6 py-3.5 sm:px-7 sm:py-4 text-sm sm:text-base font-semibold text-slate-700 transition">
                    <span class="material-symbols-outlined text-[20px] text-slate-600">
                      logout
                    </span>
                    Selesai &amp; Keluar
                  </NuxtLink>

                </div>

              </div>

            </section>


            <!-- SECURITY -->
            <section class="rounded-2xl bg-white p-6 shadow-sm lg:p-8 print:hidden">

              <div class="mb-6 flex items-center gap-3">

                <div class="flex h-8 w-8 items-center justify-center rounded-lg bg-[#e9ddff] text-[#4000c6]">
                  <span class="material-symbols-outlined text-[20px]">
                    security
                  </span>
                </div>

                <div>

                  <h2 class="text-lg font-semibold">
                    Jaminan Keamanan & Kerahasiaan Pilihan
                  </h2>

                  <p class="text-xs text-[#484456]">
                    Prinsip Asas LUBER JURDIL dengan Dukungan
                    One-Way Cryptographic Hashing
                  </p>

                </div>

              </div>


              <div class="mb-6 rounded-xl bg-[#f8f9ff] p-4 text-sm leading-relaxed text-[#484456]">
                Pilihan kandidat yang Anda berikan telah diacak
                menggunakan rumus satu arah
                <span class="font-mono font-semibold text-[#0b1c30]">
                  One-Way Encryption
                </span>.

                Sistem memutus korelasi langsung antara identitas NIM
                Anda dan nomor urut paslon terpilih.

                Bahkan administrator server, Panitia PEMIRA, maupun pihak mana pun
                tidak memiliki kunci untuk membongkar siapa paslon
                yang Anda pilih.
              </div>


              <div class="grid grid-cols-1 gap-4 md:grid-cols-3">


                <div class="flex flex-col gap-2 rounded-xl bg-[#eff4ff] p-4">

                  <div class="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-[#4000c6] shadow-sm">
                    <span class="material-symbols-outlined text-[18px]">
                      block
                    </span>
                  </div>

                  <span class="text-sm font-semibold">
                    Anti-Double Voting
                  </span>

                  <p class="text-xs leading-normal text-[#484456]">
                    Token otentikasi hak suara Anda langsung hangus
                    otomatis di server auth SSO untuk mencegah suara ganda.
                  </p>

                </div>


                <div class="flex flex-col gap-2 rounded-xl bg-[#eff4ff] p-4">

                  <div class="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-[#4000c6] shadow-sm">
                    <span class="material-symbols-outlined text-[18px]">
                      lock_clock
                    </span>
                  </div>

                  <span class="text-sm font-semibold">
                    Imutabilitas Konsensus
                  </span>

                  <p class="text-xs leading-normal text-[#484456]">
                    Tercatat permanen di blok #2026-PEMIRA-01.
                    Data tidak dapat disunting, diubah, maupun dihapus
                    sepihak.
                  </p>

                </div>


                <div class="flex flex-col gap-2 rounded-xl bg-[#eff4ff] p-4">

                  <div class="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-[#4000c6] shadow-sm">
                    <span class="material-symbols-outlined text-[18px]">
                      policy
                    </span>
                  </div>

                  <span class="text-sm font-semibold">
                    Akses Audit Terbuka
                  </span>

                  <p class="text-xs leading-normal text-[#484456]">
                    Transparansi total. Saksi pasangan calon dan Panwaslu
                    kampus dapat memvalidasi keutuhan pohon hash Merkle.
                  </p>

                </div>

              </div>

            </section>

          </div>


          <!-- RIGHT SIDEBAR -->
          <aside class="flex w-full min-w-0 flex-col gap-8 lg:w-[360px] lg:shrink-0 print:hidden">


            <!-- SECURITY WARNING -->
            <section class="rounded-xl bg-white p-6 shadow-sm">

              <div class="mb-3 flex items-center gap-2 text-red-600">

                <span class="material-symbols-outlined text-[20px]">
                  warning
                </span>

                <h2 class="text-base font-bold text-[#0b1c30]">
                  Peringatan Keamanan Perangkat
                </h2>

              </div>

              <p class="mb-4 text-xs leading-relaxed text-[#484456]">
                Apakah Anda menggunakan gawai pinjaman, komputer
                di Perpustakaan, atau PC Lab Kampus?

                Pastikan untuk keluar dari sesi akun demi mencegah
                penyalahgunaan identitas.
              </p>

              <NuxtLink to="/voter/logout"
                class="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-red-700">
                <span class="material-symbols-outlined text-[18px]">
                  logout
                </span>

                Keluar dari Sesi (Logout Aman)
              </NuxtLink>

              <span class="mt-2 block text-center font-mono text-[10px] text-[#797488]">
                Sesi lokal akan ditutup otomatis dalam
                <span class="font-bold text-[#0b1c30]">
                  02:57
                </span>
              </span>

            </section>


            <!-- SCHEDULE -->
            <section class="flex flex-col gap-4 rounded-xl bg-white p-6 shadow-sm">

              <div class="flex items-center gap-2">

                <span class="material-symbols-outlined text-[20px] text-[#4000c6]">
                  event_upcoming
                </span>

                <h3 class="text-base font-bold">
                  Jadwal Sidang Pleno Panitia PEMIRA
                </h3>

              </div>


              <div class="space-y-3">

                <div class="flex flex-col gap-1 rounded-lg bg-[#f8f9ff] p-3">

                  <div class="flex items-center justify-between">

                    <span class="text-[10px] uppercase text-[#797488]">
                      Penutupan Bilik Suara
                    </span>

                    <span class="font-mono text-[10px] font-bold text-[#4000c6]">
                      16:00 WIB
                    </span>

                  </div>

                  <span class="text-xs font-medium">
                    Batas akhir partisipasi e-voting online
                  </span>

                </div>


                <div class="flex flex-col gap-1 rounded-lg bg-[#eff4ff] p-3">

                  <div class="flex items-center justify-between">

                    <span class="text-[10px] font-bold uppercase text-[#4000c6]">
                      Pengumuman Resmi Pleno
                    </span>

                    <span class="rounded-full bg-[#4000c6] px-2 py-0.5 text-[10px] font-bold text-white">
                      18:00 WIB
                    </span>

                  </div>

                  <span class="text-xs font-semibold">
                    Gedung Student Center • Lantai 2
                  </span>

                  <span class="text-xs text-[#484456]">
                    Serta siaran langsung di YouTube BEM KM Official
                  </span>

                </div>

              </div>

            </section>


            <!-- HELP -->
            <section class="rounded-xl bg-white p-6 shadow-sm">

              <h3 class="mb-3 flex items-center gap-2 text-base font-bold">

                <span class="material-symbols-outlined text-[20px] text-[#6b38d4]">
                  support_agent
                </span>

                Pusat Bantuan & Pengaduan

              </h3>

              <p class="mb-4 text-xs leading-relaxed text-[#484456]">
                Menemukan kendala atau ingin melaporkan dugaan
                pelanggaran pada pemilihan?

                Hubungi panitia pengawas:
              </p>


              <div class="flex flex-col gap-2 text-xs">

                <div class="flex items-center gap-2">
                  <span class="material-symbols-outlined text-[18px] text-[#4000c6]">
                    call
                  </span>

                  <span class="font-mono">
                    Helpdesk Panitia PEMIRA: +62 812-9988-7766
                  </span>
                </div>


                <div class="flex items-center gap-2">
                  <span class="material-symbols-outlined text-[18px] text-[#4000c6]">
                    mail
                  </span>

                  <span>
                    panwaslu.pemira@kampus.ac.id
                  </span>
                </div>


                <div class="flex items-center gap-2">
                  <span class="material-symbols-outlined text-[18px] text-[#4000c6]">
                    location_on
                  </span>

                  <span>
                    Sekretariat BEM Gedung Graha Mahasiswa Lt. 1
                  </span>
                </div>

              </div>

            </section>

          </aside>

        </div>

      </div>

    </main>


    <!-- FOOTER -->
    <footer class="mt-12 w-full border-t border-[#c9c3d9]/30 bg-white py-8 print:hidden">

      <div class="mx-auto flex max-w-[1360px] flex-col items-center justify-between gap-6 px-4 md:flex-row lg:px-8">

        <div class="flex items-center gap-4">

          <div class="flex h-8 w-8 items-center justify-center rounded-lg bg-[#582be8] text-white">
            <span class="material-symbols-outlined text-[18px]">
              verified_user
            </span>
          </div>

          <div class="flex flex-col">

            <span class="text-sm font-semibold">
              A-Vote Platform Demokrasi Digital
            </span>

            <span class="text-[10px] text-[#484456]">
              Sistem Pemilihan Terbuka Terverifikasi Zero-Knowledge Proof
            </span>

          </div>

        </div>


        <div class="flex items-center gap-6">

          <span class="font-mono text-[10px] text-[#484456]">
            Hash Protokol: 0x8f2d...94ca
          </span>

          <div class="hidden items-center gap-4 sm:flex">

            <a href="#" class="text-xs text-[#484456] hover:text-[#4000c6]">
              Protokol Audit
            </a>

            <a href="#" class="text-xs text-[#484456] hover:text-[#4000c6]">
              Integritas Data
            </a>

          </div>

        </div>

      </div>

    </footer>

  </div>
</template>

<style>
@media print {
  @page {
    size: A4 portrait;
    margin: 10mm 12mm;
  }

  html,
  body {
    background: #ffffff !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .receipt-print-main {
    padding-top: 0 !important;
    min-height: auto !important;
    background: #ffffff !important;
  }

  .receipt-print-container {
    max-width: 100% !important;
    padding: 0 !important;
  }

  .receipt-print-banner {
    margin-bottom: 12px !important;
    padding: 10px 14px !important;
    box-shadow: none !important;
    border: 1px solid #d3e4fe !important;
  }

  .receipt-print-card {
    box-shadow: none !important;
    border: 1px solid #cbd5e1 !important;
    break-inside: avoid;
    page-break-inside: avoid;
  }

  .receipt-print-card-body {
    padding: 18px 20px !important;
  }

  .receipt-print-qr-box svg {
    width: 150px !important;
    height: 150px !important;
  }
}
</style>