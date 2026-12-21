<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  collection,
  onSnapshot,
  type Firestore,
  type Unsubscribe
} from 'firebase/firestore'
import { useElections, normalizeFirestoreElection, type Election } from '~/composables/useElections'

definePageMeta({
  layout: 'admin',
  middleware: 'admin-auth'
})

const nuxtApp = useNuxtApp()
const getDb = (): Firestore | null => {
  if (!import.meta.client) return null
  return (nuxtApp.$firestore || nuxtApp.$db) as Firestore | null
}

// ─── Composables ─────────────────────────────────────────────────────────────
const { elections, fetchElections, fetchActiveElection, getActiveElection } = useElections()

// ─── State ───────────────────────────────────────────────────────────────────
const isRefreshing = ref(false)
let unsubElections: Unsubscribe | null = null

// ─── Active / Selected Election (Untuk 4 Kartu KPI Atas) ───────────────────────
const selectedElection = computed<Election | null>(() => {
  if (!elections.value.length) return null
  const activePortal = getActiveElection()
  if (activePortal) return activePortal
  const active = elections.value.find(e => e.status === 'Berlangsung')
  return active || elections.value[0] || null
})

// ─── Partisipasi & Metrik Pemilihan Terpilih ─────────────────────────────────
const dptTotal = computed(() => {
  if (!selectedElection.value) return 0
  return selectedElection.value.dptCount !== undefined && selectedElection.value.dptCount > 0
    ? selectedElection.value.dptCount
    : (selectedElection.value.dptTarget || 0)
})

const dptVoted = computed(() => {
  if (!selectedElection.value) return 0
  return selectedElection.value.dptVoted || 0
})

const dptUnvoted = computed(() => {
  return Math.max(0, dptTotal.value - dptVoted.value)
})

const turnoutPercentage = computed(() => {
  if (dptTotal.value === 0) return 0
  return Number(((dptVoted.value / dptTotal.value) * 100).toFixed(1))
})

// ─── Metrik Global Seluruh Pemilihan ─────────────────────────────────────────
const totalElectionsCount = computed(() => elections.value.length)
const activeElectionsCount = computed(() => elections.value.filter(e => e.status === 'Berlangsung').length)

// ─── Real-Time Firestore Listener ────────────────────────────────────────────
function setupElectionsListener() {
  const db = getDb()
  if (!db) return
  try {
    unsubElections = onSnapshot(collection(db, 'elections'), (snapshot) => {
      const loaded: Election[] = []
      snapshot.forEach((docSnap) => {
        loaded.push(normalizeFirestoreElection(docSnap.id, docSnap.data()))
      })
      elections.value = loaded
    }, (err) => {
      console.warn('[Dashboard] Real-time elections listener warning:', err)
    })
  } catch (err) {
    console.warn('[Dashboard] Gagal memasang listener elections:', err)
  }
}

async function handleManualRefresh() {
  if (isRefreshing.value) return
  isRefreshing.value = true
  try {
    await Promise.all([
      fetchElections(true),
      fetchActiveElection(true)
    ])
  } finally {
    setTimeout(() => {
      isRefreshing.value = false
    }, 600)
  }
}

onMounted(async () => {
  await Promise.all([
    fetchElections(),
    fetchActiveElection()
  ])
  setupElectionsListener()
})

onUnmounted(() => {
  if (unsubElections) {
    unsubElections()
    unsubElections = null
  }
})
</script>

<template>
  <div>
    <!-- Page Header -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
      <div>
        <h1 class="text-2xl lg:text-3xl font-extrabold text-slate-900 tracking-tight">
          Admin Dashboard
        </h1>
        <p class="text-xs sm:text-sm text-slate-500 mt-1">
          Ringkasan agenda pemilihan, partisipasi DPT, dan status keamanan pemungutan suara secara terpusat.
        </p>
      </div>

      <div class="flex items-center gap-3">
        <!-- Refresh Button -->
        <button
          type="button"
          :disabled="isRefreshing"
          @click="handleManualRefresh"
          class="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 shadow-sm transition cursor-pointer disabled:opacity-60"
          title="Sinkronisasi ulang data dari Cloud Firestore"
        >
          <span :class="['material-symbols-outlined text-[18px] text-slate-500', isRefreshing ? 'animate-spin text-[#582be8]' : '']">
            refresh
          </span>
          <span>{{ isRefreshing ? 'Menyinkronkan...' : 'Refresh Data' }}</span>
        </button>

        <NuxtLink
          to="/admin/elections"
          class="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-md shadow-purple-600/25 transition cursor-pointer"
        >
          <span class="material-symbols-outlined text-[18px]">add</span>
          Kelola Agenda Pemilihan
        </NuxtLink>
      </div>
    </div>

    <!-- =================================================
         TOP KPI METRICS
    ================================================== -->
    <section class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 mb-8">
      <!-- Total Elections -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-purple-200 hover:shadow transition">
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Total Agenda Pemilihan
          </span>
          <span class="p-2 rounded-xl bg-purple-50 text-[#582be8]">
            <span class="material-symbols-outlined text-[20px]">ballot</span>
          </span>
        </div>
        <div class="mt-3 flex items-baseline gap-2">
          <span class="text-3xl font-extrabold text-[#582be8]">
            {{ totalElectionsCount }}
          </span>
          <span class="text-xs font-medium text-slate-500">
            Agenda Terdaftar
          </span>
        </div>
        <p class="text-xs text-slate-400 mt-2">
          Koleksi pemilihan aktif &amp; arsip
        </p>
      </div>

      <!-- Active Elections -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-emerald-200 hover:shadow transition">
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Pemilihan Berlangsung
          </span>
          <span class="p-2 rounded-xl bg-emerald-50 text-emerald-600">
            <span class="material-symbols-outlined text-[20px]">bolt</span>
          </span>
        </div>
        <div class="mt-3 flex items-baseline gap-2">
          <span class="text-3xl font-extrabold text-emerald-600">
            {{ activeElectionsCount }}
          </span>
          <span class="text-xs font-semibold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
            Live Voting
          </span>
        </div>
        <p class="text-xs text-slate-400 mt-2">
          Bilik suara sedang menerima suara
        </p>
      </div>

      <!-- Total Voters (DPT Pemilihan Terpilih) -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-blue-200 hover:shadow transition">
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            DPT Pemilihan Terpilih
          </span>
          <span class="p-2 rounded-xl bg-blue-50 text-blue-600">
            <span class="material-symbols-outlined text-[20px]">group</span>
          </span>
        </div>
        <div class="mt-3 flex items-baseline gap-2">
          <span class="text-3xl font-extrabold text-blue-600">
            {{ dptTotal.toLocaleString('id-ID') }}
          </span>
          <span class="text-xs font-medium text-slate-500">
            Pemilih Tetap
          </span>
        </div>
        <p class="text-xs text-slate-400 mt-2">
          {{ dptUnvoted.toLocaleString('id-ID') }} mahasiswa belum mencoblos
        </p>
      </div>

      <!-- Votes Cast -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-indigo-200 hover:shadow transition">
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Suara Masuk Sah
          </span>
          <span class="p-2 rounded-xl bg-indigo-50 text-indigo-600">
            <span class="material-symbols-outlined text-[20px]">how_to_vote</span>
          </span>
        </div>
        <div class="mt-3 flex items-baseline gap-2">
          <span class="text-3xl font-extrabold text-indigo-600">
            {{ dptVoted.toLocaleString('id-ID') }}
          </span>
          <span class="text-xs font-semibold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700">
            {{ turnoutPercentage }}% Partisipasi
          </span>
        </div>
        <p class="text-xs text-slate-400 mt-2">
          Tercatat aman di koleksi Firestore
        </p>
      </div>
    </section>

    <!-- =================================================
         TAUTAN MONITORING SUARA PER AGENDA
    ================================================== -->
    <div class="mb-8 px-4 py-3 rounded-xl bg-purple-50/70 border border-purple-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
      <div class="flex items-center gap-2.5 text-purple-900">
        <span class="material-symbols-outlined text-[18px] text-[#582be8] shrink-0">monitoring</span>
        <span>
          <strong>Hitung Cepat (Live Count)</strong>, Pie Chart partisipasi, dan daftar pemilih yang sudah mencoblos kini tersedia pada tab <strong>Monitoring Suara</strong> di setiap detail pemilihan.
        </span>
      </div>
      <NuxtLink
        :to="selectedElection ? `/admin/elections/${selectedElection.id}?tab=monitoring` : '/admin/elections'"
        class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-purple-200 text-[#582be8] font-semibold hover:bg-purple-100/60 transition shrink-0 self-start sm:self-auto"
      >
        <span>Buka Monitoring Suara</span>
        <span>→</span>
      </NuxtLink>
    </div>

    <!-- =================================================
         SECTION 2: DAFTAR SELURUH PEMILIHAN & AUDIT LEDGER
    ================================================== -->
    <div class="grid grid-cols-1 xl:grid-cols-3 gap-8">
      <!-- Tabel Semua Agenda Pemilihan -->
      <section class="xl:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div class="flex items-center justify-between pb-4 border-b border-slate-100">
          <div>
            <h2 class="text-base font-bold text-slate-900">
              Daftar Agenda Pemilihan
            </h2>
            <p class="text-xs text-slate-500">
              Status partisipasi dan waktu pelaksanaan seluruh agenda pemilihan kampus.
            </p>
          </div>

          <NuxtLink
            to="/admin/elections"
            class="text-xs font-semibold text-[#582be8] hover:text-purple-700"
          >
            Lihat Semua →
          </NuxtLink>
        </div>

        <div class="overflow-x-auto mt-4">
          <table class="w-full text-left text-xs text-slate-600">
            <thead class="text-[11px] uppercase bg-slate-50 text-slate-400 font-semibold">
              <tr>
                <th class="py-3 px-4 rounded-l-lg">Nama Pemilihan</th>
                <th class="py-3 px-3">Status</th>
                <th class="py-3 px-3">Partisipasi</th>
                <th class="py-3 px-3">Batas Waktu</th>
                <th class="py-3 px-4 text-right rounded-r-lg">Aksi</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="e in elections" :key="e.id" class="hover:bg-slate-50/60 transition">
                <td class="py-3.5 px-4">
                  <div class="flex items-center gap-2.5">
                    <div :class="['w-2.5 h-2.5 rounded-full', e.status === 'Berlangsung' ? 'bg-emerald-500 animate-pulse' : (e.status === 'Terjadwal' ? 'bg-amber-400' : 'bg-slate-300')]"></div>
                    <div>
                      <div class="text-slate-900 font-bold">
                        {{ e.name }}
                      </div>
                      <div class="text-[11px] font-mono text-slate-400">
                        ID: #{{ e.id }}
                      </div>
                    </div>
                  </div>
                </td>

                <td class="py-3.5 px-3">
                  <span
                    :class="[
                      'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold',
                      e.status === 'Berlangsung' ? 'bg-emerald-100 text-emerald-800' : (e.status === 'Terjadwal' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600')
                    ]"
                  >
                    {{ e.status }}
                  </span>
                </td>

                <td class="py-3.5 px-3">
                  <div class="w-36">
                    <div class="flex justify-between text-[10px] text-slate-500 font-medium mb-1">
                      <span>{{ e.turnout }}%</span>
                      <span class="font-mono">{{ e.dptVoted }} / {{ e.dptCount || e.dptTarget }}</span>
                    </div>
                    <div class="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        class="h-full bg-[#582be8] rounded-full"
                        :style="{ width: `${e.turnout}%` }"
                      ></div>
                    </div>
                  </div>
                </td>

                <td class="py-3.5 px-3 whitespace-nowrap text-slate-500 text-[11px]">
                  {{ e.endDate ? new Date(e.endDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-' }}
                </td>

                <td class="py-3.5 px-4 text-right">
                  <NuxtLink
                    :to="`/admin/election-${e.id}`"
                    class="px-2.5 py-1 text-xs font-semibold rounded-lg text-[#582be8] hover:bg-purple-50 border border-purple-200 transition"
                  >
                    Detail &amp; DPT
                  </NuxtLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Sidebar: Integritas Audit Ledger -->
      <section class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col justify-between">
        <div>
          <div class="flex items-center justify-between pb-3 border-b border-slate-100">
            <div class="flex items-center gap-2">
              <span class="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
              <h3 class="text-sm font-bold text-slate-900">
                Audit Kriptografi Real-Time
              </h3>
            </div>
            <span class="text-[10px] font-mono uppercase bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
              SHA-256 Ledger
            </span>
          </div>

          <div class="mt-4 space-y-3.5">
            <div class="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
              <div class="p-1.5 rounded-lg bg-emerald-100 text-emerald-700 shrink-0">
                <span class="material-symbols-outlined text-[16px]">verified</span>
              </div>
              <div class="text-xs">
                <p class="font-semibold text-slate-800">
                  Surat Suara Terenkripsi
                </p>
                <p class="text-[11px] font-mono text-slate-500">
                  {{ dptVoted }} Dokumen Tersimpan di election_votes
                </p>
                <span class="text-[10px] text-slate-400">
                  Anonim murni tanpa identitas pemilih
                </span>
              </div>
            </div>

            <div class="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
              <div class="p-1.5 rounded-lg bg-purple-100 text-purple-700 shrink-0">
                <span class="material-symbols-outlined text-[16px]">how_to_reg</span>
              </div>
              <div class="text-xs">
                <p class="font-semibold text-slate-800">
                  DPT Pemilih Tervalidasi
                </p>
                <p class="text-[11px] font-mono text-slate-500">
                  {{ dptVoted }} Mahasiswa Telah Memilih
                </p>
                <span class="text-[10px] text-slate-400">
                  {{ dptUnvoted }} Hak Suara Belum Digunakan
                </span>
              </div>
            </div>

            <div class="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
              <div class="p-1.5 rounded-lg bg-blue-100 text-blue-700 shrink-0">
                <span class="material-symbols-outlined text-[16px]">lock</span>
              </div>
              <div class="text-xs">
                <p class="font-semibold text-slate-800">
                  Aturan Keamanan Aktif
                </p>
                <p class="text-[11px] text-slate-500">
                  Akses surat suara tertutup publik (LUBER JURDIL)
                </p>
                <span class="text-[10px] text-slate-400">
                  Firestore Rules: Protected
                </span>
              </div>
            </div>
          </div>
        </div>

        <div class="mt-6 pt-4 border-t border-slate-100">
          <NuxtLink
            to="/admin/audit"
            class="w-full inline-flex items-center justify-center gap-2 p-3 bg-purple-50 hover:bg-purple-100 rounded-xl border border-purple-200 text-xs font-bold text-[#582be8] transition cursor-pointer"
          >
            <span class="material-symbols-outlined text-[18px]">fact_check</span>
            Buka Halaman Audit Lengkap
          </NuxtLink>
        </div>
      </section>
    </div>
  </div>
</template>
