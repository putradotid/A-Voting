<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAdminAuth } from '~/composables/useAdminAuth'
import { useElections } from '~/composables/useElections'

definePageMeta({
  layout: 'admin',
  middleware: 'admin-auth',
})

const config = useRuntimeConfig()
const { user, getAdminEmails } = useAdminAuth()
const {
  elections,
  activeElectionId,
  electionsLoading,
  electionsError,
  fetchElections,
  fetchActiveElection,
} = useElections()

const isRefreshing = ref(false)

const activeElection = computed(() => {
  if (!activeElectionId.value) return null
  return elections.value.find((e) => e.id === activeElectionId.value) ?? null
})

const adminEmails = computed(() => getAdminEmails())
const currentAdminEmail = computed(() => user.value?.email || '-')
const firebaseProjectId = computed(() => String(config.public.firebaseProjectId || '-').trim() || '-')

const refreshSettingsOverview = async () => {
  if (isRefreshing.value) return
  isRefreshing.value = true
  try {
    await Promise.all([
      fetchActiveElection(),
      fetchElections(true),
    ])
  } finally {
    isRefreshing.value = false
  }
}

onMounted(() => {
  refreshSettingsOverview()
})
</script>

<template>
  <div class="mx-auto w-full max-w-6xl space-y-5 antialiased">
    <!-- Header -->
    <section class="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div class="space-y-1.5 min-w-0">
        <div class="inline-flex items-center gap-1.5 rounded-full bg-purple-50 border border-purple-100 px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide text-[#582be8]">
          <i class="fa-solid fa-gear text-[10px]" aria-hidden="true"></i>
          <span>KONFIGURASI AKTUAL SISTEM</span>
        </div>

        <h1 class="text-2xl sm:text-[28px] font-extrabold tracking-tight text-slate-900 leading-tight">
          Pengaturan Sistem
        </h1>

        <p class="max-w-2xl text-xs sm:text-sm leading-relaxed text-slate-500">
          Ringkasan konfigurasi aktif portal pemilih pada Cloud Firestore (<code class="font-mono text-[#582be8]">system_settings/active_election</code>), daftar akses admin, dan parameter keamanan aktual A-Vote.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2.5 shrink-0">
        <button
          type="button"
          :disabled="isRefreshing || electionsLoading"
          @click="refreshSettingsOverview"
          class="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
        >
          <i
            :class="['fa-solid fa-rotate text-sm', (isRefreshing || electionsLoading) ? 'fa-spin text-[#582be8]' : '']"
            aria-hidden="true"
          ></i>
          <span>Muat Ulang</span>
        </button>

        <NuxtLink
          to="/admin/elections"
          class="inline-flex items-center gap-2 rounded-xl bg-[#582be8] px-4 py-2 text-sm font-semibold text-white shadow-md shadow-purple-600/20 transition hover:bg-[#471ec7]"
        >
          <i class="fa-solid fa-check-to-slot text-sm" aria-hidden="true"></i>
          <span>Kelola Agenda Aktif</span>
        </NuxtLink>
      </div>
    </section>

    <!-- Main Grid -->
    <div class="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
      <!-- Kolom Kiri -->
      <div class="space-y-5 lg:col-span-7">
        <!-- 1. Status Agenda Aktif Portal (Firestore: system_settings/active_election) -->
        <section class="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-[#582be8]">
                <i class="fa-solid fa-database text-base" aria-hidden="true"></i>
              </div>
              <div class="min-w-0">
                <h2 class="text-base font-bold text-slate-900">Agenda Aktif Portal Pemilih</h2>
                <p class="text-xs text-slate-500 mt-0.5">
                  Dokumen Cloud Firestore <code class="font-mono text-[#582be8]">system_settings/active_election</code>
                </p>
              </div>
            </div>
            <span
              :class="[
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold shrink-0',
                activeElectionId
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border border-amber-200'
              ]"
            >
              <span :class="['h-1.5 w-1.5 rounded-full', activeElectionId ? 'bg-emerald-500' : 'bg-amber-500']"></span>
              {{ activeElectionId ? 'TERPASANG' : 'KOSONG' }}
            </span>
          </div>

          <div
            v-if="electionsError"
            class="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800"
          >
            <i class="fa-solid fa-circle-exclamation text-sm text-rose-600 shrink-0 mt-0.5" aria-hidden="true"></i>
            <div class="space-y-1">
              <p class="font-semibold">Gagal memuat status pemilihan aktif</p>
              <p class="text-rose-700">{{ electionsError }}</p>
            </div>
          </div>

          <div
            v-else-if="electionsLoading && !activeElectionId"
            class="animate-pulse rounded-xl border border-slate-100 bg-slate-50 p-4 space-y-2.5"
          >
            <div class="h-4 w-48 rounded bg-slate-200"></div>
            <div class="h-3 w-32 rounded bg-slate-200"></div>
          </div>

          <div
            v-else-if="activeElectionId"
            class="rounded-xl border border-purple-100 bg-purple-50/40 p-4 space-y-3"
          >
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="font-mono text-[11px] font-semibold text-[#582be8]">
                  ID: {{ activeElectionId }}
                </p>
                <h3 class="text-sm sm:text-base font-bold text-slate-900 mt-0.5 break-words">
                  {{ activeElection?.name || 'Memuat detail agenda pemilihan...' }}
                </h3>
              </div>
              <span
                v-if="activeElection?.status"
                class="rounded-lg bg-white border border-purple-200 px-2.5 py-1 text-[11px] font-semibold text-[#582be8] shrink-0"
              >
                {{ activeElection.status }}
              </span>
            </div>

            <div
              v-if="activeElection"
              class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-purple-100 text-xs"
            >
              <div class="rounded-lg bg-white px-3 py-2 border border-slate-100">
                <span class="text-[10px] font-mono uppercase text-slate-400 block">Jadwal</span>
                <span class="font-semibold text-slate-700">
                  {{ activeElection.startDate || '-' }} s.d. {{ activeElection.endDate || '-' }}
                </span>
              </div>
              <div class="rounded-lg bg-white px-3 py-2 border border-slate-100">
                <span class="text-[10px] font-mono uppercase text-slate-400 block">Total DPT</span>
                <span class="font-semibold text-slate-700">
                  {{ (activeElection.dptCount ?? activeElection.dptTarget ?? 0).toLocaleString('id-ID') }} pemilih
                </span>
              </div>
              <div class="rounded-lg bg-white px-3 py-2 border border-slate-100">
                <span class="text-[10px] font-mono uppercase text-slate-400 block">Kandidat / Paslon</span>
                <span class="font-semibold text-slate-700">
                  {{ (activeElection.candidatesCount ?? activeElection.candidates ?? 0).toLocaleString('id-ID') }} terdaftar
                </span>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span class="text-[11px] text-slate-500">
                Penggantian atau pelepasan agenda aktif dilakukan melalui menu Manajemen Pemilihan.
              </span>
              <NuxtLink
                :to="`/admin/election-${activeElectionId}`"
                class="inline-flex items-center gap-1.5 text-xs font-semibold text-[#582be8] hover:underline shrink-0"
              >
                <span>Buka Detail Pemilihan</span>
                <i class="fa-solid fa-arrow-up-right-from-square text-[11px]" aria-hidden="true"></i>
              </NuxtLink>
            </div>
          </div>

          <div
            v-else
            class="rounded-xl border border-amber-200 bg-amber-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div class="flex items-start gap-2.5 text-xs text-amber-900">
              <i class="fa-solid fa-circle-info text-sm text-amber-600 shrink-0 mt-0.5" aria-hidden="true"></i>
              <p class="leading-relaxed">
                Saat ini belum ada agenda pemilihan yang diaktifkan di portal pemilih (<code class="font-mono">activeElectionId: null</code>).
              </p>
            </div>
            <NuxtLink
              to="/admin/elections"
              class="inline-flex items-center justify-center rounded-lg bg-white border border-amber-200 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition shrink-0"
            >
              Pilih Agenda
            </NuxtLink>
          </div>
        </section>

        <!-- 2. Identitas Penyelenggara & Info Sistem Ringkas -->
        <section class="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
          <div class="flex items-center gap-3">
            <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-[#582be8]">
              <i class="fa-solid fa-landmark text-base" aria-hidden="true"></i>
            </div>
            <div>
              <h2 class="text-base font-bold text-slate-900">Identitas Penyelenggara &amp; Info Aplikasi</h2>
              <p class="text-xs text-slate-500 mt-0.5">Informasi statis penyelenggaraan dan environment aktif</p>
            </div>
          </div>

          <div class="flex items-center gap-4 rounded-xl border border-slate-100 bg-slate-50 p-3.5">
            <div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-2">
              <img
                src="/amikom.png"
                alt="Logo Universitas Amikom Purwokerto"
                class="h-full w-full object-contain"
              />
            </div>
            <div class="min-w-0">
              <p class="text-sm font-bold text-slate-900">Universitas Amikom Purwokerto</p>
              <p class="text-xs text-slate-600 mt-0.5">PEMIRA BEM Universitas Amikom Purwokerto 2026</p>
            </div>
          </div>

          <dl class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div class="rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
              <dt class="text-[10px] font-mono uppercase text-slate-400">Platform</dt>
              <dd class="font-semibold text-slate-800 mt-0.5">A-Vote (Nuxt 4 + Cloud Firestore)</dd>
            </div>
            <div class="rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
              <dt class="text-[10px] font-mono uppercase text-slate-400">Zona Waktu Referensi</dt>
              <dd class="font-semibold text-slate-800 mt-0.5">Asia/Jakarta (WIB / UTC+07:00)</dd>
            </div>
            <div class="rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
              <dt class="text-[10px] font-mono uppercase text-slate-400">Firebase Project ID</dt>
              <dd class="font-mono font-semibold text-slate-800 mt-0.5 truncate">{{ firebaseProjectId }}</dd>
            </div>
            <div class="rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
              <dt class="text-[10px] font-mono uppercase text-slate-400">Sumber Data Pemilih</dt>
              <dd class="font-semibold text-slate-800 mt-0.5">Master Data Lokal (Cloud Firestore)</dd>
            </div>
          </dl>
        </section>
      </div>

      <!-- Kolom Kanan -->
      <div class="space-y-5 lg:col-span-5">
        <!-- 3. Otorisasi Admin Aktual -->
        <section class="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
          <div class="flex items-center gap-3">
            <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-[#582be8]">
              <i class="fa-solid fa-user text-base" aria-hidden="true"></i>
            </div>
            <div>
              <h2 class="text-base font-bold text-slate-900">Akses Panitia Terdaftar</h2>
              <p class="text-xs text-slate-500 mt-0.5">Sesuai Firebase Auth &amp; whitelist environment</p>
            </div>
          </div>

          <div class="rounded-xl border border-slate-100 bg-slate-50 p-3.5 space-y-2 text-xs">
            <div class="flex items-center justify-between gap-2">
              <span class="text-slate-500 font-medium">Akun Sedang Login:</span>
              <span class="inline-flex items-center gap-1 font-semibold text-emerald-700">
                <i class="fa-solid fa-circle-check text-xs" aria-hidden="true"></i>
                <span>Terautentikasi</span>
              </span>
            </div>
            <p class="font-mono text-xs font-semibold text-slate-900 break-all">
              {{ currentAdminEmail }}
            </p>
          </div>

          <div class="space-y-2">
            <div class="flex items-center justify-between text-xs">
              <span class="font-semibold text-slate-700">Whitelist Email Admin (<code class="font-mono text-[11px]">NUXT_PUBLIC_ADMIN_EMAILS</code>)</span>
              <span class="font-mono text-[11px] font-semibold text-[#582be8]">{{ adminEmails.length }} akun</span>
            </div>

            <ul v-if="adminEmails.length > 0" class="space-y-1.5">
              <li
                v-for="email in adminEmails"
                :key="email"
                class="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-700 break-all"
              >
                <i class="fa-solid fa-envelope text-xs text-slate-400 shrink-0" aria-hidden="true"></i>
                <span>{{ email }}</span>
              </li>
            </ul>
            <p v-else class="text-xs text-slate-500 italic">
              Daftar whitelist belum terbaca di konfigurasi runtime publik.
            </p>
          </div>
        </section>

        <!-- 4. Ringkasan Keamanan & Kebijakan Sistem Aktual -->
        <section class="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
          <div class="flex items-center gap-3">
            <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-[#582be8]">
              <i class="fa-solid fa-shield-halved text-base" aria-hidden="true"></i>
            </div>
            <div>
              <h2 class="text-base font-bold text-slate-900">Kebijakan Keamanan Aktif</h2>
              <p class="text-xs text-slate-500 mt-0.5">Parameter tetap pada kode server &amp; bilik suara</p>
            </div>
          </div>

          <ul class="space-y-2.5 text-xs">
            <li class="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <i class="fa-solid fa-clock text-sm text-[#582be8] shrink-0 mt-0.5" aria-hidden="true"></i>
              <div>
                <p class="font-semibold text-slate-800">Durasi Sesi Pemilih: 30 Menit</p>
                <p class="text-slate-500 mt-0.5 leading-relaxed">
                  Disimpan dalam HTTP-Only Cookie bertanda tangan HMAC-SHA256 beserta proteksi token CSRF.
                </p>
              </div>
            </li>

            <li class="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <i class="fa-solid fa-camera text-sm text-[#582be8] shrink-0 mt-0.5" aria-hidden="true"></i>
              <div>
                <p class="font-semibold text-slate-800">Verifikasi Liveness Sisi Peramban</p>
                <p class="text-slate-500 mt-0.5 leading-relaxed">
                  Deteksi wajah dan kedipan mata (<code class="font-mono">EAR</code>) via <code class="font-mono">face-api.js</code> tanpa menyimpan foto wajah ke server.
                </p>
              </div>
            </li>

            <li class="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <i class="fa-solid fa-lock text-sm text-[#582be8] shrink-0 mt-0.5" aria-hidden="true"></i>
              <div>
                <p class="font-semibold text-slate-800">Pencatatan Suara Atomik &amp; Anonim</p>
                <p class="text-slate-500 mt-0.5 leading-relaxed">
                  Status memilih di <code class="font-mono">election_dpt</code> dan surat suara di <code class="font-mono">election_votes</code> dipisah serta menggunakan pembulatan waktu.
                </p>
              </div>
            </li>

            <li class="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <i class="fa-solid fa-qrcode text-sm text-[#582be8] shrink-0 mt-0.5" aria-hidden="true"></i>
              <div>
                <p class="font-semibold text-slate-800">Resi QR Code &amp; Live Count Terkunci</p>
                <p class="text-slate-500 mt-0.5 leading-relaxed">
                  Bukti suara memakai token <code class="font-mono">HMAC-SHA256</code> untuk verifikasi panitia, sementara hitung cepat dikunci khusus Admin.
                </p>
              </div>
            </li>
          </ul>
        </section>
      </div>
    </div>

    <footer class="border-t border-slate-200 py-4 text-center text-xs text-slate-400">
      A-Vote Admin • PEMIRA BEM Universitas Amikom Purwokerto 2026
    </footer>
  </div>
</template>
