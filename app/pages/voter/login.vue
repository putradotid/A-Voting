<script setup lang="ts">
import { ref } from 'vue'
import { useVoterSession } from '~/composables/useVoterSession'

definePageMeta({
  layout: 'auth',
  middleware: 'voter-auth'
})

const { login, loading } = useVoterSession()

const nim = ref('')
const password = ref('')
const showPassword = ref(false)
const errorMessage = ref('')

async function handleLogin() {
  if (loading.value) return

  const cleanNim = nim.value.trim().replace(/\s+/g, '').toUpperCase()
  const cleanPassword = password.value.trim()

  if (!cleanNim || !cleanPassword) {
    errorMessage.value = 'NIM dan password wajib diisi.'
    return
  }

  if (!/^[A-Z0-9.-]{4,30}$/.test(cleanNim)) {
    errorMessage.value = 'Format NIM tidak valid. Gunakan huruf dan/atau angka (contoh: 23SA11A082).'
    return
  }

  if (!/^\d{6}$/.test(cleanPassword)) {
    errorMessage.value = 'Password harus terdiri dari 6 digit angka.'
    return
  }

  nim.value = cleanNim
  errorMessage.value = ''

  try {
    const voter = await login(cleanNim, cleanPassword)
    if (voter.alreadyVoted || voter.hasVoted) {
      await navigateTo(voter.redirectTo || '/voter/receipt')
    } else {
      await navigateTo(voter.redirectTo || '/voter/pre-voting')
    }
  } catch (err: any) {
    errorMessage.value = err.message || 'NIM atau Password tidak sesuai.'
  }
}
</script>

<template>
  <div class="grid grid-cols-1 lg:grid-cols-2">

          <!-- LEFT -->
          <div
            class="bg-gradient-to-br from-[#f8f6ff] via-[#f5f1ff] to-[#eee9ff] p-6 lg:px-9 lg:py-6 flex flex-col items-center justify-center text-center">
            <div class="max-w-md w-full flex flex-col items-center">

              <!-- Status -->
              <div
                class="inline-flex items-center justify-center gap-2 bg-white/85 backdrop-blur border border-purple-200/80 px-3 py-1 rounded-full shadow-sm mb-3.5 sm:mb-4 max-w-full">
                <span class="relative flex w-2 h-2 shrink-0">
                  <span
                    class="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-500 opacity-75"></span>

                  <span class="relative inline-flex rounded-full w-2 h-2 bg-[#582be8]"></span>
                </span>

                <span class="text-[10px] sm:text-[11px] font-semibold text-[#582be8] uppercase tracking-wider leading-tight sm:whitespace-nowrap">
                  PEMIRA 2026 SEDANG BERLANGSUNG
                </span>
              </div>

              <img
                src="/amikom.png"
                alt="Logo Universitas Amikom Purwokerto"
                class="w-24 sm:w-28 lg:w-32 max-h-28 lg:max-h-32 h-auto object-contain mb-3.5 sm:mb-4"
              />

              <h1 class="text-xl sm:text-2xl lg:text-[28px] font-bold text-slate-900 tracking-tight leading-tight">
                Suara Anda
                <span class="text-[#582be8]">Berarti.</span>
              </h1>

              <p class="text-xs sm:text-[13px] text-slate-600 leading-relaxed mt-2 max-w-sm">
                Gunakan hak pilih Anda pada Pemilihan Presiden &amp; Wakil Presiden BEM Universitas Amikom Purwokerto periode 2026.
              </p>

              <p class="text-[11px] font-medium text-slate-500 mt-2.5">
                Aman, Rahasia &amp; Terverifikasi
              </p>

            </div>
          </div>

          <!-- RIGHT -->
          <div class="p-6 lg:px-9 lg:py-6 flex flex-col justify-center bg-white">
            <div class="max-w-md w-full mx-auto">

              <!-- Brand Logo -->
              <div class="flex items-center gap-2.5 mb-3">
                <img
                  src="/A-voting%20logo.png"
                  alt="A-Vote Logo"
                  class="w-8 h-8 object-contain shrink-0"
                />
                <div class="flex items-center gap-2">
                  <span class="text-lg font-bold tracking-tight text-[#582be8]">A-Vote</span>
                  <span class="text-[10px] px-2 py-0.5 rounded-md font-semibold bg-purple-50 text-purple-700 border border-purple-200">
                    Bilik Suara Mahasiswa
                  </span>
                </div>
              </div>

              <div class="mb-3.5">
                <span class="text-[11px] font-semibold text-[#582be8] uppercase tracking-wider block leading-none">
                  Akses Pemilih
                </span>

                <h2 class="text-xl sm:text-2xl font-bold text-slate-900 mt-1.5 leading-tight">
                  Login Mahasiswa
                </h2>

                <p class="text-xs sm:text-[13px] text-slate-500 mt-1 leading-snug">
                  Masuk menggunakan identitas mahasiswa yang
                  terdaftar pada sistem kampus.
                </p>
              </div>

              <form @submit.prevent="handleLogin" class="space-y-3">

                <!-- Alert Pesan Kegagalan Generik -->
                <div v-if="errorMessage" class="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2.5 animate-shake">
                  <i class="fa-solid fa-triangle-exclamation text-rose-500 text-sm mt-0.5 shrink-0" aria-hidden="true"></i>
                  <p class="leading-relaxed font-medium">{{ errorMessage }}</p>
                </div>

                <!-- NIM -->
                <div>
                  <label for="nim" class="block text-xs sm:text-[13px] font-semibold text-slate-800 mb-1.5">
                    Nomor Induk Mahasiswa (NIM)
                  </label>

                  <div class="relative">
                    <span class="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 pointer-events-none">
                      <i class="fa-solid fa-id-card text-sm" aria-hidden="true"></i>
                    </span>

                    <input id="nim" v-model="nim" name="nim" type="text" placeholder="Contoh: 23SA11A082" autocomplete="username"
                      @input="nim = nim.toUpperCase()"
                      class="w-full py-2.5 pl-10 pr-4 bg-slate-50 border border-purple-100 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#582be8] focus:ring-2 focus:ring-purple-100 transition-all duration-200 uppercase" />
                  </div>
                </div>

                <!-- PASSWORD 6 DIGIT -->
                <div>
                  <label for="password" class="block text-xs sm:text-[13px] font-semibold text-slate-800 mb-1.5">
                    Password
                  </label>

                  <div class="relative">
                    <span class="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 pointer-events-none">
                      <i class="fa-solid fa-key text-sm" aria-hidden="true"></i>
                    </span>

                    <input
                      id="password"
                      v-model="password"
                      name="password"
                      :type="showPassword ? 'text' : 'password'"
                      maxlength="6"
                      inputmode="numeric"
                      autocomplete="current-password"
                      placeholder="Masukkan 6 digit password"
                      @input="password = password.replace(/\D/g, '').slice(0, 6)"
                      class="w-full py-2.5 pl-10 pr-11 bg-slate-50 border border-purple-100 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#582be8] focus:ring-2 focus:ring-purple-100 transition-all duration-200 tracking-widest"
                    />

                    <button
                      type="button"
                      @click="showPassword = !showPassword"
                      :aria-label="showPassword ? 'Sembunyikan password' : 'Lihat password'"
                      :title="showPassword ? 'Sembunyikan password' : 'Lihat password'"
                      class="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-[#582be8] transition-colors cursor-pointer"
                    >
                      <i :class="[showPassword ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye', 'text-sm']" aria-hidden="true"></i>
                    </button>
                  </div>

                  <p class="text-[11px] text-slate-400 mt-1 leading-tight">
                    Masukkan 6 digit password yang diberikan oleh Panitia PEMIRA.
                  </p>
                </div>

                <button
                  type="submit"
                  :disabled="loading"
                  class="w-full py-2.5 bg-[#582be8] hover:bg-[#4820ca] disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 shadow-md shadow-purple-600/15 hover:shadow-lg hover:shadow-purple-600/20 transition-all duration-200 active:scale-[0.99] cursor-pointer"
                >
                  <template v-if="loading">
                    <i class="fa-solid fa-spinner fa-spin text-sm text-white" aria-hidden="true"></i>
                    <span>Memverifikasi Identitas...</span>
                  </template>
                  <template v-else>
                    <span>Masuk ke Bilik Suara</span>
                    <i class="fa-solid fa-arrow-right text-xs" aria-hidden="true"></i>
                  </template>
                </button>

              </form>

              <div class="mt-5 bg-purple-50 border border-purple-100 rounded-xl px-3 py-2.5 flex items-start gap-2.5">
                <i class="fa-solid fa-lock text-[#582be8] text-sm mt-0.5 shrink-0" aria-hidden="true"></i>

                <p class="text-[11px] text-purple-800 leading-snug">
                  Data login Anda digunakan hanya untuk proses verifikasi
                  pemilih dan tidak ditampilkan kepada pihak lain.
                </p>
              </div>

            </div>
          </div>

  </div>
</template>
