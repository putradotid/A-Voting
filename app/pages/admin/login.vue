<script setup lang="ts">
import { ref } from 'vue'

definePageMeta({
  layout: 'auth',
  middleware: 'admin-auth',
})

const { login, loading, error: authError } = useAdminAuth()

const email = ref('')
const password = ref('')
const showPassword = ref(false)
const localError = ref<string | null>(null)

const validateForm = (): boolean => {
  localError.value = null

  if (!email.value.trim()) {
    localError.value = 'Email wajib diisi.'
    return false
  }

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  if (!emailPattern.test(email.value.trim())) {
    localError.value = 'Format email tidak valid.'
    return false
  }

  if (!password.value) {
    localError.value = 'Password wajib diisi.'
    return false
  }

  return true
}

const handleLogin = async () => {
  if (loading.value) return

  if (!validateForm()) return

  const success = await login(email.value.trim(), password.value)
  if (success) {
    await navigateTo('/admin/dashboard')
  }
}
</script>

<template>
  <div class="grid grid-cols-1 lg:grid-cols-2">


          <!-- =====================================================
               LEFT : ADMIN PORTAL INFORMATION
          ====================================================== -->
          <div
            class="bg-gradient-to-br from-[#f8f6ff] via-[#f5f1ff] to-[#eee9ff] p-6 sm:p-10 lg:p-12 flex flex-col justify-center"
          >
            <div class="flex flex-col">

              <!-- Header -->
              <div>
                <h1
                  class="text-2xl sm:text-3xl lg:text-4xl font-bold text-slate-900 tracking-tight leading-tight"
                >
                  Portal Manajemen Pemilihan
                </h1>

                <p
                  class="text-xs sm:text-sm text-slate-600 leading-relaxed mt-3 max-w-lg"
                >
                  Akses terbatas untuk Panitia PEMIRA Universitas Amikom Purwokerto.
                </p>
              </div>

              <!-- Operational Highlights -->
              <div class="mt-7 space-y-3.5">
                <div
                  class="bg-white/95 border border-purple-100/80 rounded-xl p-4 shadow-sm flex items-start gap-3.5"
                >
                  <div
                    class="w-9 h-9 rounded-lg bg-purple-50 text-[#582be8] flex items-center justify-center shrink-0 border border-purple-100"
                  >
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                    </svg>
                  </div>
                  <div class="min-w-0">
                    <h2 class="text-xs sm:text-sm font-bold text-slate-900">
                      Autentikasi Terlindungi
                    </h2>
                    <p class="text-xs text-slate-600 leading-relaxed mt-1">
                      Login admin menggunakan akun terdaftar melalui Firebase Authentication.
                    </p>
                  </div>
                </div>

                <div
                  class="bg-white/95 border border-purple-100/80 rounded-xl p-4 shadow-sm flex items-start gap-3.5"
                >
                  <div
                    class="w-9 h-9 rounded-lg bg-purple-50 text-[#582be8] flex items-center justify-center shrink-0 border border-purple-100"
                  >
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
                    </svg>
                  </div>
                  <div class="min-w-0">
                    <h2 class="text-xs sm:text-sm font-bold text-slate-900">
                      Pengelolaan Terpusat
                    </h2>
                    <p class="text-xs text-slate-600 leading-relaxed mt-1">
                      Kelola agenda pemilihan, data mahasiswa/DPT, dan profil kandidat.
                    </p>
                  </div>
                </div>

                <div
                  class="bg-white/95 border border-purple-100/80 rounded-xl p-4 shadow-sm flex items-start gap-3.5"
                >
                  <div
                    class="w-9 h-9 rounded-lg bg-purple-50 text-[#582be8] flex items-center justify-center shrink-0 border border-purple-100"
                  >
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
                    </svg>
                  </div>
                  <div class="min-w-0">
                    <h2 class="text-xs sm:text-sm font-bold text-slate-900">
                      Monitoring &amp; Verifikasi Resi
                    </h2>
                    <p class="text-xs text-slate-600 leading-relaxed mt-1">
                      Pantau partisipasi secara <em class="not-italic font-medium text-slate-700">real-time</em> dan verifikasi resi QR Code (<span class="font-mono text-[11px] text-[#582be8]">HMAC-SHA256</span>) tanpa membuka pilihan pemilih.
                    </p>
                  </div>
                </div>
              </div>

            </div>
          </div>

          <!-- =====================================================
               RIGHT : ADMIN LOGIN
          ====================================================== -->
          <div
            class="p-6 sm:p-10 lg:p-12 flex flex-col justify-center bg-white"
          >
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
                    Admin Panel
                  </span>
                </div>
              </div>

              <!-- Heading -->
              <div class="mb-8">
                <span
                  class="text-[11px] font-semibold text-[#582be8] uppercase tracking-wider"
                >
                  Akses Admin
                </span>

                <h2
                  class="text-2xl sm:text-3xl font-bold text-slate-900 mt-2"
                >
                  Login Admin / Panitia
                </h2>

                <p
                  class="text-sm text-slate-500 mt-2 leading-relaxed"
                >
                  Masuk menggunakan akun administrator yang telah
                  diberikan oleh sistem.
                </p>
              </div>

              <!-- Form -->
              <form class="space-y-5" @submit.prevent="handleLogin">

                <!-- Error Alert -->
                <div
                  v-if="localError || authError"
                  class="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-start gap-2.5"
                >
                  <span class="text-rose-500 text-base leading-none">⚠</span>
                  <span class="flex-1 leading-relaxed">{{ localError || authError }}</span>
                </div>

                <!-- Email -->
                <div>
                  <label
                    for="email"
                    class="block text-sm font-semibold text-slate-800 mb-2"
                  >
                    Email
                  </label>

                  <div class="relative">
                    <span
                      class="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 pointer-events-none"
                    >
                      ✉
                    </span>

                    <input
                      id="email"
                      name="email"
                      type="email"
                      v-model="email"
                      :disabled="loading"
                      @input="localError = null"
                      placeholder="admin@kampus.ac.id"
                      autocomplete="email"
                      class="w-full h-12 pl-11 pr-4 bg-slate-50 border border-purple-100 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#582be8] focus:ring-2 focus:ring-purple-100 transition-all duration-200 disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                <!-- Password -->
                <div>
                  <label
                    for="password"
                    class="block text-sm font-semibold text-slate-800 mb-2"
                  >
                    Password
                  </label>

                  <div class="relative">
                    <span
                      class="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 pointer-events-none"
                    >
                      🔒
                    </span>

                    <input
                      id="password"
                      name="password"
                      :type="showPassword ? 'text' : 'password'"
                      v-model="password"
                      :disabled="loading"
                      @input="localError = null"
                      placeholder="Masukkan password"
                      autocomplete="current-password"
                      class="w-full h-12 pl-11 pr-11 bg-slate-50 border border-purple-100 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#582be8] focus:ring-2 focus:ring-purple-100 transition-all duration-200 disabled:opacity-60 disabled:cursor-not-allowed"
                    />

                    <button
                      type="button"
                      @click="showPassword = !showPassword"
                      class="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-[#582be8]"
                      :aria-label="showPassword ? 'Sembunyikan password' : 'Lihat password'"
                    >
                      {{ showPassword ? '👁' : '◉' }}
                    </button>
                  </div>
                </div>

                <!-- Login Button -->
                <button
                  type="submit"
                  :disabled="loading"
                  class="w-full h-12 bg-[#582be8] hover:bg-[#4820ca] disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 shadow-md shadow-purple-600/15 hover:shadow-lg hover:shadow-purple-600/20 transition-all duration-200 active:scale-[0.99] cursor-pointer"
                >
                  <template v-if="loading">
                    <svg class="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                      <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    <span>Memproses...</span>
                  </template>
                  <template v-else>
                    <span class="text-lg">→</span>
                    <span>Masuk ke Dashboard</span>
                  </template>
                </button>

              </form>

              <!-- Security Info -->
              <div
                class="mt-7 flex items-center justify-center gap-2 text-center"
              >
                <span
                  class="text-[#582be8]"
                >
                  🛡️
                </span>

                <p
                  class="text-[11px] text-slate-400 leading-relaxed"
                >
                  Akses terbatas khusus Panitia PEMIRA melalui Firebase Authentication.
                </p>
              </div>

            </div>
          </div>

  </div>
</template>