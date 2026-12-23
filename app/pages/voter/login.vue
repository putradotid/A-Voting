<script setup lang="ts">
import { ref } from 'vue'
import { useVoterSession } from '~/composables/useVoterSession'

definePageMeta({
  layout: 'auth',
  middleware: 'voter-auth'
})

const { login, loading } = useVoterSession()

const nim = ref('')
const dob = ref('')
const errorMessage = ref('')

async function handleLogin() {
  if (loading.value) return

  if (!nim.value.trim() || !dob.value.trim()) {
    errorMessage.value = 'NIM dan tanggal lahir wajib diisi.'
    return
  }

  errorMessage.value = ''

  try {
    const voter = await login(nim.value.trim(), dob.value.trim())
    if (voter.alreadyVoted || voter.hasVoted) {
      await navigateTo(voter.redirectTo || '/voter/receipt')
    } else {
      await navigateTo(voter.redirectTo || '/voter/pre-voting')
    }
  } catch (err: any) {
    errorMessage.value = err.message || 'Gagal masuk ke bilik suara. Periksa kembali NIM dan tanggal lahir Anda.'
  }
}
</script>

<template>
  <div class="grid grid-cols-1 lg:grid-cols-2">

          <!-- LEFT -->
          <div
            class="bg-gradient-to-br from-[#f8f6ff] via-[#f5f1ff] to-[#eee9ff] px-6 py-8 sm:p-10 lg:p-12 flex flex-col items-center justify-center text-center">
            <div class="max-w-md w-full flex flex-col items-center">

              <!-- Status -->
              <div
                class="inline-flex items-center justify-center gap-2 bg-white/85 backdrop-blur border border-purple-200/80 px-3.5 py-1.5 rounded-full shadow-sm mb-5 sm:mb-6 max-w-full">
                <span class="relative flex w-2 h-2 shrink-0">
                  <span
                    class="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-500 opacity-75"></span>

                  <span class="relative inline-flex rounded-full w-2 h-2 bg-[#582be8]"></span>
                </span>

                <span class="text-[10px] sm:text-[11px] font-semibold text-[#582be8] uppercase tracking-wider leading-snug">
                  PEMIRA Universitas Amikom Purwokerto 2026 Sedang Berlangsung
                </span>
              </div>

              <img
                src="/amikom.png"
                alt="Logo Universitas Amikom Purwokerto"
                class="w-44 sm:w-52 h-auto object-contain mb-5 sm:mb-6"
              />

              <h1 class="text-2xl sm:text-3xl lg:text-4xl font-bold text-slate-900 tracking-tight leading-tight">
                Suara Anda
                <span class="text-[#582be8]">Berarti.</span>
              </h1>

              <p class="text-xs sm:text-sm text-slate-600 leading-relaxed mt-3 max-w-sm">
                Gunakan hak pilih Anda pada Pemilihan Presiden &amp; Wakil Presiden BEM Universitas Amikom Purwokerto periode 2026.
              </p>

              <p class="text-[11px] sm:text-xs font-medium text-slate-500 mt-4">
                Aman, Rahasia &amp; Terverifikasi
              </p>

            </div>
          </div>

          <!-- RIGHT -->
          <div class="p-6 sm:p-10 lg:p-12 flex flex-col justify-center bg-white">
            <div class="max-w-md w-full mx-auto">

              <!-- Brand Logo -->
              <div class="flex items-center gap-3 mb-6">
                <img
                  src="/A-voting%20logo.png"
                  alt="A-Vote Logo"
                  class="w-10 h-10 object-contain shrink-0"
                />
                <div class="flex items-center gap-2">
                  <span class="text-xl font-bold tracking-tight text-[#582be8]">A-Vote</span>
                  <span class="text-[10px] px-2 py-0.5 rounded-md font-semibold bg-purple-50 text-purple-700 border border-purple-200">
                    Bilik Suara Mahasiswa
                  </span>
                </div>
              </div>

              <div class="mb-8">
                <span class="text-[11px] font-semibold text-[#582be8] uppercase tracking-wider">
                  Akses Pemilih
                </span>

                <h2 class="text-2xl sm:text-3xl font-bold text-slate-900 mt-2">
                  Login Mahasiswa
                </h2>

                <p class="text-sm text-slate-500 mt-2 leading-relaxed">
                  Masuk menggunakan identitas mahasiswa yang
                  terdaftar pada sistem kampus.
                </p>
              </div>

              <form @submit.prevent="handleLogin" class="space-y-5">

                <!-- Alert Pesan Kegagalan Generik -->
                <div v-if="errorMessage" class="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2.5 animate-shake">
                  <span class="text-base shrink-0 leading-none">⚠️</span>
                  <p class="leading-relaxed font-medium">{{ errorMessage }}</p>
                </div>

                <!-- NIM -->
                <div>
                  <label for="nim" class="block text-sm font-semibold text-slate-800 mb-2">
                    Nomor Induk Mahasiswa (NIM)
                  </label>

                  <div class="relative">
                    <span class="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                      🪪
                    </span>

                    <input id="nim" v-model="nim" name="nim" type="text" placeholder="Contoh: 2108101012" autocomplete="username"
                      class="w-full h-12 pl-11 pr-4 bg-slate-50 border border-purple-100 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#582be8] focus:ring-2 focus:ring-purple-100 transition-all duration-200" />
                  </div>
                </div>

                <!-- DOB -->
                <div>
                  <label for="dob" class="block text-sm font-semibold text-slate-800 mb-2">
                    Tanggal Lahir
                  </label>

                  <div class="relative">
                    <span class="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                      📅
                    </span>

                    <input
                      id="dob"
                      v-model="dob"
                      name="dob"
                      type="text"
                      placeholder="YYYY-MM-DD"
                      class="w-full h-12 pl-11 pr-4 bg-slate-50 border border-purple-100 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#582be8] focus:ring-2 focus:ring-purple-100 transition-all duration-200"
                    />
                  </div>

                  <p class="text-[11px] text-slate-400 mt-2">
                    Pastikan tanggal lahir sesuai dengan data mahasiswa Anda.
                  </p>
                </div>

                <button
                  type="submit"
                  :disabled="loading"
                  class="w-full h-12 bg-[#582be8] hover:bg-[#4820ca] disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 shadow-md shadow-purple-600/15 hover:shadow-lg hover:shadow-purple-600/20 transition-all duration-200 active:scale-[0.99] cursor-pointer"
                >
                  <template v-if="loading">
                    <svg class="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                      <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                    </svg>
                    <span>Memverifikasi Identitas...</span>
                  </template>
                  <template v-else>
                    <span>Masuk ke Bilik Suara</span>
                    <span>→</span>
                  </template>
                </button>

              </form>

              <div class="flex flex-col items-center text-center mt-7 gap-2">
                <a href="#helpdesk" class="text-xs font-medium text-[#582be8] hover:underline">
                  Butuh bantuan login? Hubungi Panitia PEMIRA
                </a>

                <a href="#admin" class="text-xs text-slate-500 hover:text-[#582be8] transition-colors">
                  Login sebagai Admin / Panitia
                </a>
              </div>

              <div class="mt-8 bg-purple-50 border border-purple-100 rounded-xl p-3.5 flex items-start gap-3">
                <span>🔐</span>

                <p class="text-[11px] text-purple-800 leading-relaxed">
                  Data login Anda digunakan hanya untuk proses verifikasi
                  pemilih dan tidak ditampilkan kepada pihak lain.
                </p>
              </div>

            </div>
          </div>

  </div>
</template>
