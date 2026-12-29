<script setup lang="ts">
definePageMeta({
  layout: false
})

useHead({
  htmlAttrs: {
    class: 'scroll-smooth'
  }
})

interface VotingFlowStep {
  step: string
  iconClass: string
  title: string
  description: string
  footerLabel: string
}

const votingSteps: VotingFlowStep[] = [
  {
    step: 'LANGKAH 01',
    iconClass: 'fa-solid fa-id-card',
    title: 'Login Pemilih',
    description: 'Masuk menggunakan NIM dan password 6 digit yang terdaftar pada Daftar Pemilih Tetap (DPT) aktif.',
    footerLabel: 'Terdaftar di DPT'
  },
  {
    step: 'LANGKAH 02',
    iconClass: 'fa-solid fa-camera',
    title: 'Syarat & Liveness Check',
    description: 'Setujui pernyataan integritas lalu lakukan deteksi wajah dan kedipan mata langsung di kamera peramban.',
    footerLabel: 'Tanpa Simpan Foto'
  },
  {
    step: 'LANGKAH 03',
    iconClass: 'fa-solid fa-check-to-slot',
    title: 'Bilik Suara Digital',
    description: 'Tinjau profil serta visi-misi pasangan calon, pilih satu kandidat, lalu konfirmasi penguncian suara.',
    footerLabel: '1 Pemilih, 1 Suara'
  },
  {
    step: 'LANGKAH 04',
    iconClass: 'fa-solid fa-qrcode',
    title: 'Bukti Suara QR Code',
    description: 'Pilihan dicatat anonim terpisah dari identitas pemilih dan menghasilkan resi QR Code (HMAC-SHA256).',
    footerLabel: 'Dapat Diunduh PDF'
  }
]
</script>

<template>
  <main class="relative min-h-screen overflow-x-clip bg-white font-sans text-slate-900 antialiased selection:bg-purple-100 selection:text-[#582be8]">
    <!-- Top Bar Ringkas -->
    <header class="sticky top-0 z-40 h-16 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
      <div class="h-full max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-4">
        <div class="flex items-center gap-2.5 min-w-0">
          <img
            src="/A-voting%20logo.png"
            alt="Logo A-Vote"
            class="w-8 h-8 object-contain shrink-0"
          />
          <span class="text-lg font-bold tracking-tight text-[#582be8] shrink-0">
            A-Vote
          </span>
          <span class="hidden sm:inline-block text-xs font-medium text-slate-500 border-l border-slate-200 pl-2.5 truncate">
            PEMIRA BEM Universitas Amikom Purwokerto
          </span>
        </div>

        <a
          href="#alur"
          class="text-sm font-medium text-slate-600 hover:text-[#582be8] transition-colors shrink-0"
        >
          Alur Pemilihan
        </a>
      </div>
    </header>

    <!-- Section 1: Hero (Utuh 1 Layar Laptop) -->
    <section class="relative md:min-h-[calc(100svh-4rem)] md:max-h-[760px] flex flex-col items-center justify-center px-4 sm:px-6 py-10 md:py-8 text-center">
      <div class="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[min(92vw,720px)] h-[320px] bg-gradient-to-tr from-purple-200/40 via-violet-100/30 to-indigo-100/20 blur-3xl -z-10 rounded-full"></div>

      <div class="max-w-5xl w-full mx-auto flex flex-col items-center">
        <div class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-violet-50 border border-purple-200/80 text-[#582be8] text-xs font-semibold tracking-wide mb-5 shadow-xs">
          <span class="w-1.5 h-1.5 rounded-full bg-[#582be8] animate-pulse shrink-0"></span>
          <span>A-Vote &bull; PEMIRA BEM</span>
        </div>

        <h1 class="text-3xl sm:text-4xl lg:text-[46px] font-extrabold text-slate-950 tracking-tight leading-[1.16] mb-4 max-w-4xl mx-auto">
          <span class="block">Suara Anda, Masa Depan Kita.</span>
          <span class="block text-[#582be8]">Pemilihan Digital Aman &amp; Transparan.</span>
        </h1>

        <p class="text-sm sm:text-base lg:text-[17px] text-slate-600 max-w-2xl mx-auto font-normal leading-relaxed mb-7">
          Platform e-voting berbasis web untuk PEMIRA BEM Universitas Amikom Purwokerto dengan verifikasi kehadiran wajah (Liveness Detection), surat suara anonim terpisah, dan bukti resi QR Code.
        </p>

        <div class="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3.5 w-full max-w-xs sm:max-w-none mb-7">
          <NuxtLink
            to="/voter/login"
            class="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 bg-[#582be8] hover:bg-[#471ecc] text-white font-semibold text-sm rounded-xl shadow-lg shadow-purple-600/20 transition-all duration-150 hover:-translate-y-0.5"
          >
            <i class="fa-solid fa-user" aria-hidden="true"></i>
            <span>Masuk sebagai Pemilih</span>
          </NuxtLink>

          <NuxtLink
            to="/admin/login"
            class="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 bg-white hover:bg-purple-50/70 text-[#582be8] font-semibold text-sm border border-purple-200 hover:border-purple-300 rounded-xl transition-all duration-150 shadow-xs"
          >
            <i class="fa-solid fa-shield-halved" aria-hidden="true"></i>
            <span>Masuk Admin / Panitia</span>
          </NuxtLink>
        </div>

        <a
          href="#alur"
          class="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-500 hover:text-[#582be8] transition-colors"
        >
          <span>Lihat Alur Pemungutan Suara</span>
          <i class="fa-solid fa-arrow-down text-xs" aria-hidden="true"></i>
        </a>
      </div>
    </section>

    <!-- Section 2: Alur Pemungutan Suara -->
    <section id="alur" class="scroll-mt-16 bg-slate-50/80 border-t border-slate-200/70 py-14 sm:py-20">
      <div class="max-w-6xl mx-auto px-4 sm:px-6">
        <div class="text-center max-w-2xl mx-auto mb-10 sm:mb-12">
          <span class="inline-block text-xs font-semibold text-[#582be8] bg-violet-50 border border-purple-200/80 px-3.5 py-1 rounded-full uppercase tracking-wider mb-3">
            Alur Pemungutan Suara
          </span>
          <h2 class="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            4 Langkah Mudah Memberikan Suara
          </h2>
          <p class="text-sm text-slate-600 mt-2 leading-relaxed">
            Tahapan pemungutan suara dirancang terstruktur, mudah diikuti mahasiswa, dan terlindungi di setiap langkah.
          </p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <article
            v-for="item in votingSteps"
            :key="item.step"
            class="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between shadow-xs hover:border-purple-200 transition-colors"
          >
            <div>
              <div class="flex items-center justify-between gap-2 mb-4">
                <span class="text-[11px] font-bold text-[#582be8] bg-violet-50 px-2.5 py-1 rounded-full uppercase tracking-wider">
                  {{ item.step }}
                </span>
              </div>

              <div class="w-10 h-10 rounded-xl bg-violet-50 text-[#582be8] flex items-center justify-center text-lg mb-4">
                <i :class="item.iconClass" aria-hidden="true"></i>
              </div>

              <h3 class="text-base font-bold text-slate-900 mb-2">
                {{ item.title }}
              </h3>

              <p class="text-sm text-slate-600 leading-relaxed">
                {{ item.description }}
              </p>
            </div>

            <div class="mt-5 pt-3.5 border-t border-slate-100 text-xs font-semibold text-slate-500">
              {{ item.footerLabel }}
            </div>
          </article>
        </div>

        <div class="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-slate-600">
          <span class="inline-flex items-center gap-2">
            <i class="fa-solid fa-lock text-[#582be8]" aria-hidden="true"></i>
            <span>Transaksi atomik anti-suara ganda</span>
          </span>
          <span class="inline-flex items-center gap-2">
            <i class="fa-solid fa-shield-halved text-[#582be8]" aria-hidden="true"></i>
            <span>Transmisi HTTPS</span>
          </span>
          <span class="inline-flex items-center gap-2">
            <i class="fa-solid fa-qrcode text-[#582be8]" aria-hidden="true"></i>
            <span>Verifikasi resi tanpa membuka pilihan</span>
          </span>
        </div>
      </div>
    </section>

    <!-- Footer Ringkas -->
    <footer class="py-6 border-t border-slate-200/80 bg-white text-center text-sm text-slate-500 px-4">
      A-Vote &bull; PEMIRA BEM Universitas Amikom Purwokerto
    </footer>
  </main>
</template>
