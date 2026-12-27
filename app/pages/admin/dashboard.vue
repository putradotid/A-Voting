<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  collection,
  onSnapshot,
  type Firestore,
  type Unsubscribe
} from 'firebase/firestore'
import { useElections, normalizeFirestoreElection, type Election } from '~/composables/useElections'
import { useElectionCandidates } from '~/composables/useElectionCandidates'
import { useStudentsMaster } from '~/composables/useStudentsMaster'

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
const {
  elections,
  activeElectionId,
  fetchElections,
  fetchActiveElection,
  getActiveElection
} = useElections()

const {
  masterCandidatesDatabase,
  fetchMasterCandidates,
  electionCandidateParticipationsDatabase,
  fetchCandidateParticipations
} = useElectionCandidates()

const {
  students: masterStudentsList,
  fetchMasterStudents
} = useStudentsMaster()

// ─── State ───────────────────────────────────────────────────────────────────
const isRefreshing = ref(false)
const nowMs = ref<number>(Date.now())
const tableFilter = ref<'all' | 'active' | 'overdue'>('all')

let unsubElections: Unsubscribe | null = null
let countdownTimer: ReturnType<typeof setInterval> | null = null

// ─── Agenda Aktif di Portal & Helper Jadwal ──────────────────────────────────
const activePortalElection = computed<Election | null>(() => {
  return getActiveElection()
})

function parseDateMs(dateStr?: string): number | null {
  if (!dateStr) return null
  const ms = new Date(dateStr).getTime()
  return isNaN(ms) ? null : ms
}

function isElectionOverdue(e: Election): boolean {
  if (e.status !== 'Berlangsung') return false
  const endMs = parseDateMs(e.endDate)
  return endMs !== null && endMs < nowMs.value
}

function isElectionNotStarted(e: Election): boolean {
  const startMs = parseDateMs(e.startDate)
  return startMs !== null && startMs > nowMs.value
}

function formatWibDateTime(dateStr?: string): string {
  const ms = parseDateMs(dateStr)
  if (ms === null) return 'Belum ditentukan'
  const d = new Date(ms)
  return (
    d.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }) +
    ', ' +
    d.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit'
    }) +
    ' WIB'
  )
}

function formatCountdownText(e: Election | null): { text: string; tone: 'active' | 'upcoming' | 'overdue' | 'neutral' } {
  if (!e) return { text: '—', tone: 'neutral' }
  if (e.status === 'Selesai') return { text: 'Agenda selesai', tone: 'neutral' }
  if (isElectionNotStarted(e)) return { text: 'Belum dimulai', tone: 'upcoming' }

  const endMs = parseDateMs(e.endDate)
  if (endMs === null) return { text: 'Jadwal belum diatur', tone: 'neutral' }

  const diff = endMs - nowMs.value
  if (diff <= 0) return { text: 'Lewat tenggat', tone: 'overdue' }

  const totalMinutes = Math.floor(diff / 60000)
  const days = Math.floor(totalMinutes / (60 * 24))
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60)
  const minutes = totalMinutes % 60

  if (days > 0) {
    return { text: `Tersisa ${days} hari ${hours} jam`, tone: 'active' }
  }
  if (hours > 0) {
    return { text: `Tersisa ${hours} jam ${minutes} menit`, tone: 'active' }
  }
  return { text: `Tersisa ${Math.max(1, minutes)} menit`, tone: 'active' }
}

function getElectionTotalDpt(e: Election): number {
  return e.dptCount !== undefined && e.dptCount > 0 ? e.dptCount : (e.dptTarget || 0)
}

function getElectionVotedCount(e: Election): number {
  return e.dptVoted || 0
}

function getElectionTurnout(e: Election): number {
  const total = getElectionTotalDpt(e)
  if (total <= 0) return 0
  const voted = getElectionVotedCount(e)
  return Number(((voted / total) * 100).toFixed(1))
}

// ─── KPI Metrics ─────────────────────────────────────────────────────────────
const totalElectionsCount = computed(() => elections.value.length)
const ongoingElectionsCount = computed(() => elections.value.filter(e => e.status === 'Berlangsung').length)
const finishedOrDraftCount = computed(() => elections.value.filter(e => e.status === 'Selesai' || e.status === 'Draft').length)
const scheduledElectionsCount = computed(() => elections.value.filter(e => e.status === 'Terjadwal').length)

const inScheduleOngoingCount = computed(() =>
  elections.value.filter(e => e.status === 'Berlangsung' && !isElectionOverdue(e)).length
)
const overdueOngoingCount = computed(() =>
  elections.value.filter(e => isElectionOverdue(e)).length
)

const activePortalDptTotal = computed(() => {
  if (!activePortalElection.value) return 0
  return getElectionTotalDpt(activePortalElection.value)
})

const activePortalDptVoted = computed(() => {
  if (!activePortalElection.value) return 0
  return getElectionVotedCount(activePortalElection.value)
})

const activePortalDptUnvoted = computed(() => {
  if (!activePortalElection.value) return 0
  return Math.max(0, activePortalDptTotal.value - activePortalDptVoted.value)
})

const activePortalTurnout = computed(() => {
  if (!activePortalElection.value || activePortalDptTotal.value <= 0) return 0
  return Number(((activePortalDptVoted.value / activePortalDptTotal.value) * 100).toFixed(1))
})

const activePortalCountdown = computed(() => formatCountdownText(activePortalElection.value))

const activeReadyCandidatesCount = computed(() => {
  if (!activePortalElection.value) return 0
  const targetId = activePortalElection.value.id
  return electionCandidateParticipationsDatabase.value.filter(
    p => p.electionId === targetId && p.isInBallot && p.status === 'Terverifikasi KPU'
  ).length
})

// ─── Kesiapan Data Master ───────────────────────────────────────────────────
const totalMasterCandidatesCount = computed(() => masterCandidatesDatabase.value.length)
const verifiedMasterCandidatesCount = computed(() =>
  masterCandidatesDatabase.value.filter(m => m.status === 'Terverifikasi KPU').length
)
const unverifiedMasterCandidatesCount = computed(() =>
  masterCandidatesDatabase.value.filter(m => m.status && m.status !== 'Terverifikasi KPU').length
)
const totalMasterStudentsCount = computed(() => masterStudentsList.value.length)

// ─── Filter Tabel Agenda Pemilihan ───────────────────────────────────────────
const filteredElections = computed(() => {
  if (tableFilter.value === 'active') {
    return elections.value.filter(e => e.id === activeElectionId.value)
  }
  if (tableFilter.value === 'overdue') {
    return elections.value.filter(e => isElectionOverdue(e))
  }
  return elections.value
})

// ─── Real-Time Firestore Listener (Elections) ────────────────────────────────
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
    nowMs.value = Date.now()
    await Promise.all([
      fetchElections(true),
      fetchActiveElection(true),
      fetchMasterCandidates(true),
      fetchCandidateParticipations(activePortalElection.value?.id, true),
      fetchMasterStudents(true)
    ])
  } finally {
    setTimeout(() => {
      isRefreshing.value = false
    }, 600)
  }
}

onMounted(async () => {
  nowMs.value = Date.now()
  countdownTimer = setInterval(() => {
    nowMs.value = Date.now()
  }, 30000)

  await Promise.all([
    fetchElections(),
    fetchActiveElection(),
    fetchMasterCandidates(),
    fetchCandidateParticipations(),
    fetchMasterStudents()
  ])

  setupElectionsListener()
})

onUnmounted(() => {
  if (countdownTimer) {
    clearInterval(countdownTimer)
    countdownTimer = null
  }
  if (unsubElections) {
    unsubElections()
    unsubElections = null
  }
})
</script>

<template>
  <div>
    <!-- Page Header -->
    <div class="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-6">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2.5">
          <h1 class="text-2xl lg:text-3xl font-extrabold text-slate-900 tracking-tight">
            Admin Dashboard
          </h1>
          <span class="px-2.5 py-0.5 rounded-full bg-purple-50 text-[#582be8] font-mono text-[10px] font-semibold">
            {{ activePortalElection ? 'Portal Aktif' : 'Control Center' }}
          </span>
        </div>
        <p class="text-sm text-slate-500 mt-1.5 max-w-2xl leading-relaxed">
          Pusat kontrol operasional agenda pemilihan, status jadwal portal, dan integritas data pemilihan.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2.5 shrink-0">
        <!-- Refresh Button -->
        <button
          type="button"
          :disabled="isRefreshing"
          @click="handleManualRefresh"
          class="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 shadow-sm transition whitespace-nowrap cursor-pointer disabled:opacity-60"
          title="Sinkronisasi ulang data dari Cloud Firestore"
        >
          <i :class="['fa-solid fa-arrows-rotate text-sm text-slate-500', isRefreshing ? 'animate-spin text-[#582be8]' : '']" aria-hidden="true"></i>
          <span>{{ isRefreshing ? 'Menyinkronkan...' : 'Refresh Data' }}</span>
        </button>

        <NuxtLink
          to="/admin/elections"
          class="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-md shadow-purple-600/25 transition whitespace-nowrap cursor-pointer"
        >
          <i class="fa-solid fa-plus text-sm" aria-hidden="true"></i>
          <span>Kelola Agenda Pemilihan</span>
        </NuxtLink>
      </div>
    </div>

    <!-- =================================================
         1. 4 KARTU KPI ATAS
    ================================================== -->
    <section class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 mb-8">
      <!-- KPI 1: Agenda Terdaftar -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-purple-200 hover:shadow transition">
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Agenda Terdaftar
          </span>
          <span class="p-2 rounded-xl bg-purple-50 text-[#582be8]">
            <i class="fa-solid fa-check-to-slot text-[18px]" aria-hidden="true"></i>
          </span>
        </div>
        <div class="mt-3 flex items-baseline gap-2">
          <span class="text-3xl font-extrabold text-[#582be8]">
            {{ totalElectionsCount }}
          </span>
          <span class="text-xs font-medium text-slate-500">
            Agenda
          </span>
        </div>
        <p class="text-xs text-slate-500 mt-2">
          {{ ongoingElectionsCount }} Berlangsung &bull; {{ finishedOrDraftCount }} Selesai/Draft<span v-if="scheduledElectionsCount > 0"> &bull; {{ scheduledElectionsCount }} Terjadwal</span>
        </p>
      </div>

      <!-- KPI 2: Status Portal & Jadwal -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-emerald-200 hover:shadow transition">
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Status Portal &amp; Jadwal
          </span>
          <span class="p-2 rounded-xl bg-emerald-50 text-emerald-600">
            <i class="fa-solid fa-bolt text-[18px]" aria-hidden="true"></i>
          </span>
        </div>
        <div class="mt-3 flex items-baseline gap-2">
          <span :class="['text-3xl font-extrabold', activePortalElection ? 'text-emerald-600' : 'text-slate-400']">
            {{ activePortalElection ? '1 Aktif' : '0' }}
          </span>
          <span
            v-if="activePortalElection"
            class="text-xs font-semibold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800"
          >
            Aktif di Portal
          </span>
          <span
            v-else
            class="text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600"
          >
            Belum Dipasang
          </span>
        </div>
        <p class="text-xs text-slate-500 mt-2">
          {{ inScheduleOngoingCount }} dalam jadwal &bull;
          <span :class="overdueOngoingCount > 0 ? 'text-amber-700 font-semibold' : ''">
            {{ overdueOngoingCount }} lewat tenggat
          </span>
        </p>
      </div>

      <!-- KPI 3: DPT Agenda Aktif -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-blue-200 hover:shadow transition">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider truncate">
            DPT Agenda Aktif
          </span>
          <span class="p-2 rounded-xl bg-blue-50 text-blue-600 shrink-0">
            <i class="fa-solid fa-users text-[18px]" aria-hidden="true"></i>
          </span>
        </div>
        <div class="mt-3 flex items-baseline gap-2">
          <span class="text-3xl font-extrabold text-blue-600">
            {{ activePortalElection ? activePortalDptTotal.toLocaleString('id-ID') : '—' }}
          </span>
          <span v-if="activePortalElection" class="text-xs font-medium text-slate-500">
            Pemilih Tetap
          </span>
        </div>
        <p class="text-xs text-slate-500 mt-2 truncate">
          <template v-if="activePortalElection">
            Agenda <span class="font-mono font-semibold text-slate-700">#{{ activePortalElection.id }}</span>
          </template>
          <template v-else>
            Belum ada agenda aktif di portal
          </template>
        </p>
      </div>

      <!-- KPI 4: Partisipasi Agenda Aktif -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-indigo-200 hover:shadow transition">
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Partisipasi Agenda Aktif
          </span>
          <span class="p-2 rounded-xl bg-indigo-50 text-indigo-600">
            <i class="fa-solid fa-check-to-slot text-[18px]" aria-hidden="true"></i>
          </span>
        </div>
        <div class="mt-3 flex items-baseline gap-2 flex-wrap">
          <span class="text-2xl sm:text-3xl font-extrabold text-indigo-600 font-mono">
            <template v-if="activePortalElection">
              {{ activePortalDptVoted.toLocaleString('id-ID') }} / {{ activePortalDptTotal.toLocaleString('id-ID') }}
            </template>
            <template v-else>
              —
            </template>
          </span>
          <span
            v-if="activePortalElection"
            class="text-xs font-semibold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-mono"
          >
            {{ activePortalTurnout }}% Partisipasi
          </span>
        </div>
        <p class="text-xs text-slate-500 mt-2">
          <template v-if="activePortalElection">
            {{ activePortalDptUnvoted.toLocaleString('id-ID') }} pemilih belum menggunakan hak
          </template>
          <template v-else>
            Pasang agenda aktif untuk memantau partisipasi
          </template>
        </p>
      </div>
    </section>

    <!-- =================================================
         2. KARTU SPOTLIGHT AGENDA AKTIF DI PORTAL
    ================================================== -->
    <section
      v-if="activePortalElection"
      class="mb-8 rounded-2xl border border-purple-200 bg-gradient-to-r from-purple-50/80 via-white to-indigo-50/60 p-6 shadow-sm"
    >
      <div class="flex flex-col xl:flex-row xl:items-center justify-between gap-6">
        <!-- Info Agenda Aktif -->
        <div class="space-y-2.5 min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#582be8] text-white shadow-sm">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse"></span>
              Aktif di Portal
            </span>
            <span class="font-mono text-xs font-bold px-2.5 py-0.5 rounded-md bg-white border border-purple-200 text-[#582be8]">
              #{{ activePortalElection.id }}
            </span>
            <span
              :class="[
                'text-[11px] font-semibold px-2.5 py-0.5 rounded-full',
                activePortalElection.status === 'Berlangsung'
                  ? 'bg-emerald-100 text-emerald-800'
                  : activePortalElection.status === 'Terjadwal'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-100 text-slate-700'
              ]"
            >
              Status: {{ activePortalElection.status }}
            </span>
            <span
              :class="[
                'inline-flex items-center gap-1 text-[11px] font-mono font-semibold px-2.5 py-0.5 rounded-full border',
                activePortalCountdown.tone === 'overdue'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : activePortalCountdown.tone === 'active'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
              ]"
            >
              <i class="fa-regular fa-clock text-[13px]" aria-hidden="true"></i>
              {{ activePortalCountdown.text }}
            </span>
          </div>

          <div>
            <h2 class="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight break-words">
              {{ activePortalElection.name }}
            </h2>
            <p class="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>Jadwal Selesai: <strong class="text-slate-700">{{ formatWibDateTime(activePortalElection.endDate) }}</strong></span>
              <span>Kandidat Siap Bilik: <strong class="text-[#582be8]">{{ activeReadyCandidatesCount }} Paslon/Calon Terverifikasi</strong></span>
            </p>
          </div>
        </div>

        <!-- Progress Partisipasi + Quick Actions -->
        <div class="flex flex-col sm:flex-row sm:items-center gap-5 shrink-0">
          <div class="w-full sm:w-64 bg-white rounded-xl border border-slate-200/80 p-3.5 shadow-sm">
            <div class="flex items-center justify-between text-xs mb-1.5">
              <span class="font-semibold text-slate-600">Partisipasi DPT</span>
              <span class="font-mono font-bold text-[#582be8]">
                {{ activePortalDptVoted }} / {{ activePortalDptTotal }} ({{ activePortalTurnout }}%)
              </span>
            </div>
            <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                class="h-full bg-[#582be8] rounded-full transition-all duration-700"
                :style="{ width: `${Math.min(activePortalTurnout, 100)}%` }"
              ></div>
            </div>
          </div>

          <div class="flex items-center gap-2.5 shrink-0">
            <NuxtLink
              :to="`/admin/elections/${activePortalElection.id}?tab=monitoring`"
              class="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#582be8] hover:bg-[#471ec7] text-white text-xs font-semibold shadow-sm shadow-purple-600/20 transition whitespace-nowrap shrink-0"
            >
              <i class="fa-solid fa-chart-column text-[15px]" aria-hidden="true"></i>
              <span>Monitoring Suara</span>
            </NuxtLink>
            <NuxtLink
              :to="`/admin/elections/${activePortalElection.id}`"
              class="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold shadow-sm transition whitespace-nowrap shrink-0"
            >
              <span>Kelola Agenda</span>
              <i class="fa-solid fa-arrow-right text-[11px]" aria-hidden="true"></i>
            </NuxtLink>
          </div>
        </div>
      </div>
    </section>

    <!-- Empty State Spotlight jika belum ada agenda aktif di portal -->
    <section
      v-else
      class="mb-8 rounded-2xl border border-dashed border-slate-300 bg-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
          <i class="fa-solid fa-check-to-slot text-[20px]" aria-hidden="true"></i>
        </div>
        <div>
          <h2 class="text-sm font-bold text-slate-900">Belum Ada Agenda Aktif di Portal Pemilih</h2>
          <p class="text-xs text-slate-500 mt-0.5">
            Aktifkan salah satu agenda pemilihan agar mahasiswa dapat login dan mengakses bilik suara.
          </p>
        </div>
      </div>
      <NuxtLink
        to="/admin/elections"
        class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#582be8] hover:bg-[#471ec7] text-white text-xs font-semibold shadow-sm transition whitespace-nowrap shrink-0 self-start sm:self-auto"
      >
        <span>Atur Agenda Aktif</span>
        <i class="fa-solid fa-arrow-right text-[11px]" aria-hidden="true"></i>
      </NuxtLink>
    </section>

    <!-- =================================================
         3. GRID BAWAH SEIMBANG: DAFTAR AGENDA & STATUS KEAMANAN
    ================================================== -->
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      <!-- Tabel Semua Agenda Pemilihan -->
      <section class="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h2 class="text-base font-bold text-slate-900">
              Daftar Agenda Pemilihan
            </h2>
            <p class="text-xs text-slate-500">
              Status portal, tenggat waktu, dan partisipasi seluruh agenda pemilihan kampus.
            </p>
          </div>

          <NuxtLink
            to="/admin/elections"
            class="inline-flex items-center gap-1 text-xs font-semibold text-[#582be8] hover:text-purple-700 whitespace-nowrap shrink-0"
          >
            <span>Lihat Semua</span>
            <i class="fa-solid fa-arrow-right text-[11px]" aria-hidden="true"></i>
          </NuxtLink>
        </div>

        <!-- Filter Pills -->
        <div class="flex flex-wrap items-center gap-2 mt-4">
          <button
            type="button"
            @click="tableFilter = 'all'"
            :class="[
              'px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer',
              tableFilter === 'all'
                ? 'bg-[#582be8] text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
            ]"
          >
            Semua ({{ elections.length }})
          </button>
          <button
            type="button"
            @click="tableFilter = 'active'"
            :class="[
              'px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer',
              tableFilter === 'active'
                ? 'bg-[#582be8] text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
            ]"
          >
            Aktif di Portal ({{ activePortalElection ? 1 : 0 }})
          </button>
          <button
            type="button"
            @click="tableFilter = 'overdue'"
            :class="[
              'px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer',
              tableFilter === 'overdue'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
            ]"
          >
            Lewat Tenggat ({{ overdueOngoingCount }})
          </button>
        </div>

        <div class="overflow-x-auto mt-4 flex-1">
          <table class="w-full min-w-[640px] text-left text-xs text-slate-600">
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
              <tr v-for="e in filteredElections" :key="e.id" class="hover:bg-slate-50/60 transition">
                <td class="py-3.5 px-4">
                  <div class="flex items-start gap-2.5">
                    <div
                      :class="[
                        'w-2.5 h-2.5 rounded-full shrink-0 mt-1',
                        e.id === activeElectionId
                          ? 'bg-emerald-500 animate-pulse'
                          : e.status === 'Berlangsung'
                            ? 'bg-emerald-400'
                            : e.status === 'Terjadwal'
                              ? 'bg-amber-400'
                              : 'bg-slate-300'
                      ]"
                    ></div>
                    <div class="min-w-0">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="text-slate-900 font-bold break-words">
                          {{ e.name }}
                        </span>
                        <span
                          v-if="e.id === activeElectionId"
                          class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-[#582be8] whitespace-nowrap"
                        >
                          Aktif di Portal
                        </span>
                        <span
                          v-if="isElectionOverdue(e)"
                          class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 whitespace-nowrap"
                        >
                          Lewat Tenggat
                        </span>
                      </div>
                      <div class="text-[11px] font-mono text-slate-400 mt-0.5">
                        ID: #{{ e.id }}
                      </div>
                    </div>
                  </div>
                </td>

                <td class="py-3.5 px-3 whitespace-nowrap">
                  <span
                    :class="[
                      'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold',
                      e.status === 'Berlangsung'
                        ? 'bg-emerald-100 text-emerald-800'
                        : e.status === 'Terjadwal'
                          ? 'bg-amber-100 text-amber-800'
                          : e.status === 'Selesai'
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-slate-100 text-slate-600'
                    ]"
                  >
                    {{ e.status }}
                  </span>
                </td>

                <td class="py-3.5 px-3">
                  <div class="w-36">
                    <div class="flex justify-between text-[10px] text-slate-500 font-medium mb-1">
                      <span>{{ getElectionTurnout(e) }}%</span>
                      <span class="font-mono">{{ getElectionVotedCount(e) }} / {{ getElectionTotalDpt(e) }}</span>
                    </div>
                    <div class="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        class="h-full bg-[#582be8] rounded-full transition-all duration-500"
                        :style="{ width: `${Math.min(getElectionTurnout(e), 100)}%` }"
                      ></div>
                    </div>
                  </div>
                </td>

                <td class="py-3.5 px-3 whitespace-nowrap text-slate-500 text-[11px]">
                  {{ formatWibDateTime(e.endDate) }}
                </td>

                <td class="py-3.5 px-4 text-right">
                  <NuxtLink
                    :to="`/admin/elections/${e.id}`"
                    class="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg text-[#582be8] hover:bg-purple-50 border border-purple-200 transition whitespace-nowrap shrink-0"
                  >
                    <span>Kelola</span>
                    <i class="fa-solid fa-arrow-right text-[11px]" aria-hidden="true"></i>
                  </NuxtLink>
                </td>
              </tr>
            </tbody>
          </table>

          <div
            v-if="filteredElections.length === 0"
            class="py-10 text-center text-xs text-slate-500 border-t border-slate-100"
          >
            Tidak ada agenda pemilihan yang cocok dengan filter ini.
          </div>
        </div>
      </section>

      <!-- Panel Status Data & Keamanan -->
      <section class="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col justify-between">
        <div>
          <div class="flex items-center justify-between pb-3 border-b border-slate-100">
            <div class="flex items-center gap-2">
              <i class="fa-solid fa-shield-halved text-[16px] text-[#582be8]" aria-hidden="true"></i>
              <h3 class="text-sm font-bold text-slate-900">
                Status Data &amp; Keamanan
              </h3>
            </div>
            <span class="text-[10px] font-mono uppercase bg-purple-50 text-[#582be8] px-2 py-0.5 rounded font-semibold">
              LUBER JURDIL
            </span>
          </div>

          <div class="mt-4 space-y-3">
            <!-- Kesiapan Data Master -->
            <div class="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
              <div class="p-1.5 rounded-lg bg-purple-100 text-[#582be8] shrink-0">
                <i class="fa-solid fa-box-archive text-[14px]" aria-hidden="true"></i>
              </div>
              <div class="text-xs">
                <p class="font-semibold text-slate-800">
                  Kesiapan Data Master
                </p>
                <p class="text-[11px] font-mono text-slate-600 mt-0.5">
                  {{ verifiedMasterCandidatesCount }} / {{ totalMasterCandidatesCount }} kandidat terverifikasi
                </p>
                <span class="text-[10px] text-slate-400">
                  {{ unverifiedMasterCandidatesCount }} kandidat belum terverifikasi &bull; {{ totalMasterStudentsCount }} mahasiswa master
                </span>
              </div>
            </div>

            <!-- Pemisahan Identitas & Suara -->
            <div class="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
              <div class="p-1.5 rounded-lg bg-emerald-100 text-emerald-700 shrink-0">
                <i class="fa-solid fa-user-check text-[14px]" aria-hidden="true"></i>
              </div>
              <div class="text-xs">
                <p class="font-semibold text-slate-800">
                  Pemisahan Identitas &amp; Suara
                </p>
                <p class="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                  Data kehadiran pemilih (DPT) dipisahkan dari kotak suara anonim sehingga identitas tidak tertaut ke pilihan paslon.
                </p>
              </div>
            </div>

            <!-- Token Resi & Proteksi Akses -->
            <div class="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
              <div class="p-1.5 rounded-lg bg-blue-100 text-blue-700 shrink-0">
                <i class="fa-solid fa-lock text-[14px]" aria-hidden="true"></i>
              </div>
              <div class="text-xs">
                <p class="font-semibold text-slate-800">
                  Token Resi &amp; Proteksi Akses
                </p>
                <p class="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                  Resi bukti partisipasi memakai tanda tangan HMAC-SHA256 dan Firestore Rules menutup akses publik ke kotak suara.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div class="mt-5 pt-4 border-t border-slate-100">
          <NuxtLink
            to="/admin/audit"
            class="w-full inline-flex items-center justify-center gap-2 p-3 bg-purple-50 hover:bg-purple-100 rounded-xl border border-purple-200 text-xs font-bold text-[#582be8] transition cursor-pointer"
          >
            <i class="fa-solid fa-list-check text-[16px]" aria-hidden="true"></i>
            Buka Halaman Audit Lengkap
          </NuxtLink>
        </div>
      </section>
    </div>
  </div>
</template>
