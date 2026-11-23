<script setup lang="ts">
definePageMeta({
  layout: 'voter'
})

// Waktu saat ini
const currentDateFormatted = computed(() => {
  return new Date().toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })
})
</script>

<template>
  <div class="min-h-[80vh] flex items-center justify-center py-10 px-4 sm:px-6 lg:px-8">
    <div class="max-w-2xl w-full text-center">
      <!-- Shield & Lock Badge Icon -->
      <div class="relative inline-flex items-center justify-center mb-6">
        <div class="w-24 h-24 rounded-3xl bg-purple-50 border border-purple-100 flex items-center justify-center shadow-lg shadow-purple-500/10">
          <span class="material-symbols-outlined text-[48px] text-[#582be8]">
            lock
          </span>
        </div>
        <div class="absolute -bottom-2 -right-2 w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-md">
          <span class="material-symbols-outlined text-[20px]">
            visibility_off
          </span>
        </div>
      </div>

      <!-- Main Heading -->
      <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-purple-100 text-[#582be8] mb-3">
        Regulasi PEMIRA Amikom Purwokerto
      </span>
      <h1 class="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mb-3">
        Akses Hitung Cepat (Live Count) Dibatasi
      </h1>
      <p class="text-sm text-slate-600 max-w-xl mx-auto leading-relaxed mb-8">
        Sesuai dengan ketentuan dan tata tertib Panitia Pemilihan Raya (PEMIRA) Universitas Amikom Purwokerto, akses pemantauan hasil perhitungan suara sementara (Live Count) <strong>hanya dapat dipantau oleh Panitia Pengawas Pemilihan (PPH) dan Saksi Resmi</strong> selama masa pemungutan suara berlangsung.
      </p>

      <!-- Information Cards -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mb-8 text-left">
        <div class="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-sm">
          <div class="w-8 h-8 rounded-xl bg-purple-50 text-[#582be8] flex items-center justify-center mb-2.5">
            <span class="material-symbols-outlined text-[18px]">how_to_vote</span>
          </div>
          <h4 class="text-xs font-bold text-slate-900 mb-1">Status Bilik</h4>
          <p class="text-[11px] text-slate-500 leading-normal">
            Pemungutan suara sedang berlangsung di bilik terenkripsi.
          </p>
        </div>

        <div class="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-sm">
          <div class="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2.5">
            <span class="material-symbols-outlined text-[18px]">verified_user</span>
          </div>
          <h4 class="text-xs font-bold text-slate-900 mb-1">Integritas Suara</h4>
          <p class="text-[11px] text-slate-500 leading-normal">
            Asas LUBER JURDIL dijaga ketat tanpa kebocoran pilihan suara.
          </p>
        </div>

        <div class="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-sm">
          <div class="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center mb-2.5">
            <span class="material-symbols-outlined text-[18px]">campaign</span>
          </div>
          <h4 class="text-xs font-bold text-slate-900 mb-1">Pengumuman Resmi</h4>
          <p class="text-[11px] text-slate-500 leading-normal">
            Hasil rekapitulasi sah diumumkan pasca sidang pleno penutupan.
          </p>
        </div>
      </div>

      <!-- Detail Notice Box -->
      <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 text-left leading-relaxed mb-8 flex items-start gap-3">
        <span class="material-symbols-outlined text-[20px] text-slate-400 shrink-0 mt-0.5">info</span>
        <div>
          <p class="font-semibold text-slate-800 mb-0.5">Mengapa Live Count Tidak Terbuka untuk Umum?</p>
          <p class="text-[11px] text-slate-500">
            Pembatasan ini bertujuan untuk mencegah pembentukan opini (bandwagon effect) dan menjaga independensi setiap mahasiswa dalam menentukan pilihannya hingga batas waktu pemungutan suara resmi berakhir.
          </p>
        </div>
      </div>

      <!-- Action Buttons -->
      <div class="flex flex-col sm:flex-row items-center justify-center gap-3">
        <NuxtLink
          to="/voter/voting"
          class="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#582be8] hover:bg-[#471ec7] text-white text-xs font-bold shadow-md shadow-purple-600/20 transition cursor-pointer"
        >
          <span class="material-symbols-outlined text-[18px]">how_to_vote</span>
          Masuk ke Bilik Suara
        </NuxtLink>

        <NuxtLink
          to="/voter/receipt"
          class="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold shadow-sm transition cursor-pointer"
        >
          <span class="material-symbols-outlined text-[18px]">receipt_long</span>
          Cek Resi Suara Saya
        </NuxtLink>

        <NuxtLink
          to="/"
          class="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-3 text-xs font-semibold text-slate-500 hover:text-slate-800 transition cursor-pointer"
        >
          <span class="material-symbols-outlined text-[18px]">home</span>
          Beranda Utama
        </NuxtLink>
      </div>

      <p class="text-[10px] text-slate-400 font-mono mt-8">
        Panitia Pemilihan Raya (PEMIRA) • Universitas Amikom Purwokerto • {{ currentDateFormatted }}
      </p>
    </div>
  </div>
</template>
