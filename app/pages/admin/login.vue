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
               LEFT : ADMIN PORTAL BRANDING
          ====================================================== -->
          <div
            class="bg-gradient-to-br from-[#f8f6ff] via-[#f5f1ff] to-[#eee9ff] p-6 lg:px-9 lg:py-6 flex flex-col items-center justify-center text-center"
          >
            <div class="max-w-md w-full flex flex-col items-center">
              <img
                src="/amikom.png"
                alt="Logo Universitas Amikom Purwokerto"
                class="w-24 sm:w-28 lg:w-32 max-h-28 lg:max-h-32 h-auto object-contain mb-3.5 sm:mb-4"
              />

              <h1
                class="text-xl sm:text-2xl lg:text-[26px] font-bold text-slate-900 tracking-tight leading-tight"
              >
                Portal Panitia PEMIRA
              </h1>

              <p
                class="text-xs sm:text-[13px] text-slate-600 leading-relaxed mt-2 max-w-sm"
              >
                Sistem E-Voting Berbasis Web untuk Pemilihan Umum Mahasiswa Raya BEM Universitas Amikom Purwokerto.
              </p>

              <p
                class="text-[11px] font-medium text-slate-500 mt-2.5"
              >
                Akses terbatas bagi Panitia &amp; Pengawas Pemilihan.
              </p>
            </div>
          </div>

          <!-- =====================================================
               RIGHT : ADMIN LOGIN
          ====================================================== -->
          <div
            class="p-6 lg:px-9 lg:py-6 flex flex-col justify-center bg-white"
          >
            <div class="max-w-md w-full mx-auto">

              <!-- Brand Logo -->
              <div class="flex items-center gap-2.5 mb-3.5">
                <img
                  src="/A-voting%20logo.png"
                  alt="A-Vote Logo"
                  class="w-8 h-8 object-contain shrink-0"
                />
                <div class="flex items-center gap-2">
                  <span class="text-lg font-bold tracking-tight text-[#582be8]">A-Vote</span>
                  <span class="text-[10px] px-2 py-0.5 rounded-md font-semibold bg-purple-50 text-purple-700 border border-purple-200">
                    Admin Panel
                  </span>
                </div>
              </div>

              <!-- Heading -->
              <div class="mb-4">
                <span
                  class="text-[11px] font-semibold text-[#582be8] uppercase tracking-wider block leading-none"
                >
                  Akses Admin
                </span>

                <h2
                  class="text-xl sm:text-2xl font-bold text-slate-900 mt-1.5 leading-tight"
                >
                  Login Admin / Panitia
                </h2>

                <p
                  class="text-xs sm:text-[13px] text-slate-500 mt-1 leading-relaxed"
                >
                  Masuk menggunakan akun administrator yang telah
                  diberikan oleh sistem.
                </p>
              </div>

              <!-- Form -->
              <form class="space-y-3.5" @submit.prevent="handleLogin">

                <!-- Error Alert -->
                <div
                  v-if="localError || authError"
                  class="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-start gap-2.5"
                >
                  <i class="fa-solid fa-triangle-exclamation text-rose-500 text-sm mt-0.5 shrink-0" aria-hidden="true"></i>
                  <span class="flex-1 leading-relaxed">{{ localError || authError }}</span>
                </div>

                <!-- Email -->
                <div>
                  <label
                    for="email"
                    class="block text-xs sm:text-[13px] font-semibold text-slate-800 mb-1.5"
                  >
                    Email
                  </label>

                  <div class="relative">
                    <span
                      class="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 pointer-events-none"
                    >
                      <i class="fa-solid fa-envelope text-sm" aria-hidden="true"></i>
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
                      class="w-full py-2.5 pl-10 pr-4 bg-slate-50 border border-purple-100 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#582be8] focus:ring-2 focus:ring-purple-100 transition-all duration-200 disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                <!-- Password -->
                <div>
                  <label
                    for="password"
                    class="block text-xs sm:text-[13px] font-semibold text-slate-800 mb-1.5"
                  >
                    Password
                  </label>

                  <div class="relative">
                    <span
                      class="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 pointer-events-none"
                    >
                      <i class="fa-solid fa-lock text-sm" aria-hidden="true"></i>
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
                      class="w-full py-2.5 pl-10 pr-10 bg-slate-50 border border-purple-100 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#582be8] focus:ring-2 focus:ring-purple-100 transition-all duration-200 disabled:opacity-60 disabled:cursor-not-allowed"
                    />

                    <button
                      type="button"
                      @click="showPassword = !showPassword"
                      class="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-[#582be8] cursor-pointer"
                      :aria-label="showPassword ? 'Sembunyikan password' : 'Lihat password'"
                    >
                      <i
                        :class="showPassword ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye'"
                        class="text-sm"
                        aria-hidden="true"
                      ></i>
                    </button>
                  </div>
                </div>

                <!-- Login Button -->
                <button
                  type="submit"
                  :disabled="loading"
                  class="w-full py-2.5 bg-[#582be8] hover:bg-[#4820ca] disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 shadow-md shadow-purple-600/15 hover:shadow-lg hover:shadow-purple-600/20 transition-all duration-200 active:scale-[0.99] cursor-pointer"
                >
                  <template v-if="loading">
                    <i class="fa-solid fa-spinner fa-spin text-sm text-white" aria-hidden="true"></i>
                    <span>Memproses...</span>
                  </template>
                  <template v-else>
                    <span>Masuk ke Dashboard</span>
                    <i class="fa-solid fa-arrow-right text-xs" aria-hidden="true"></i>
                  </template>
                </button>

              </form>

              <!-- Security Info -->
              <div
                class="mt-4 flex items-center justify-center gap-2 text-center"
              >
                <i class="fa-solid fa-shield-halved text-[#582be8] text-xs shrink-0" aria-hidden="true"></i>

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