<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  collection,
  onSnapshot,
  query,
  where,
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

interface AnonymousFeedItem {
  id: string
  electionId: string
  timestampLabel: string
  sortMs: number
  isInitial: boolean
}

interface ActionWarningItem {
  id: string
  severity: 'warning' | 'info'
  title: string
  description: string
  to: string
  actionLabel: string
}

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

// Live Feed Anonim (Aktivitas Suara Terkini dari election_dpt)
const liveFeedItems = ref<AnonymousFeedItem[]>([])
const pausedQueuedItems = ref<AnonymousFeedItem[]>([])
const isFeedPaused = ref(false)
const activeDptTotal = ref(0)
const activeDptVoted = ref(0)
const activeDptLoaded = ref(false)

let unsubElections: Unsubscribe | null = null
let unsubActiveDpt: Unsubscribe | null = null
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
  if (activePortalElection.value?.id === e.id && activeDptLoaded.value) {
    return activeDptTotal.value
  }
  return e.dptCount !== undefined && e.dptCount > 0 ? e.dptCount : (e.dptTarget || 0)
}

function getElectionVotedCount(e: Election): number {
  if (activePortalElection.value?.id === e.id && activeDptLoaded.value) {
    return activeDptVoted.value
  }
  return e.dptVoted || 0
}

function getElectionUnvotedCount(e: Election): number {
  return Math.max(0, getElectionTotalDpt(e) - getElectionVotedCount(e))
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

// ─── Kesiapan Data Master & Panel Perlu Tindakan ─────────────────────────────
const totalMasterCandidatesCount = computed(() => masterCandidatesDatabase.value.length)
const verifiedMasterCandidatesCount = computed(() =>
  masterCandidatesDatabase.value.filter(m => m.status === 'Terverifikasi KPU').length
)
const unverifiedMasterCandidatesCount = computed(() =>
  masterCandidatesDatabase.value.filter(m => m.status && m.status !== 'Terverifikasi KPU').length
)
const totalMasterStudentsCount = computed(() => masterStudentsList.value.length)

const actionWarnings = computed<ActionWarningItem[]>(() => {
  const items: ActionWarningItem[] = []

  // 1. Agenda Berlangsung namun sudah melewati endDate
  for (const e of elections.value) {
    if (isElectionOverdue(e)) {
      items.push({
        id: `overdue-${e.id}`,
        severity: 'warning',
        title: `Agenda #${e.id} Lewat Tenggat`,
        description: `"${e.name}" masih berstatus Berlangsung meskipun jadwal berakhir (${formatWibDateTime(e.endDate)}) sudah terlewat.`,
        to: `/admin/elections/${e.id}`,
        actionLabel: 'Periksa Agenda'
      })
    }
  }

  // 2. Kandidat Master belum terverifikasi
  if (unverifiedMasterCandidatesCount.value > 0) {
    items.push({
      id: 'unverified-master-candidates',
      severity: 'warning',
      title: `${unverifiedMasterCandidatesCount.value} Kandidat Belum Terverifikasi`,
      description: 'Terdapat kandidat master berstatus Menunggu Berkas, Revisi Dukungan, atau Ditolak yang perlu ditinjau.',
      to: '/admin/candidates',
      actionLabel: 'Tinjau Kandidat'
    })
  }

  // 3. Agenda Draft dengan DPT atau kandidat masih 0
  for (const e of elections.value) {
    if (e.status === 'Draft') {
      const dptTotal = getElectionTotalDpt(e)
      const candCount = e.candidatesCount ?? e.candidates ?? 0
      if (dptTotal === 0 || candCount === 0) {
        items.push({
          id: `draft-incomplete-${e.id}`,
          severity: 'info',
          title: `Setup Draft #${e.id} Belum Lengkap`,
          description: `"${e.name}" masih berstatus Draft dengan ${dptTotal} DPT dan ${candCount} kandidat terdaftar.`,
          to: `/admin/elections/${e.id}`,
          actionLabel: 'Lengkapi Setup'
        })
      }
    }
  }

  // 4. Agenda aktif belum ditentukan di portal
  if (elections.value.length > 0 && !activePortalElection.value) {
    items.push({
      id: 'no-active-portal',
      severity: 'info',
      title: 'Belum Ada Agenda Aktif di Portal Pemilih',
      description: 'Pasang salah satu agenda sebagai aktif agar pemilih dapat masuk dan melakukan verifikasi.',
      to: '/admin/elections',
      actionLabel: 'Pilih Agenda'
    })
  }

  return items
})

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

// ─── Anonymous Live Feed Helpers ─────────────────────────────────────────────
function formatFeedTime(input: Date | string): string {
  const d = input instanceof Date ? input : new Date(input)
  if (isNaN(d.getTime())) return 'Waktu tidak tercatat'
  return (
    d.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }) + ' WIB'
  )
}

function parseFirestoreTimestampMs(val: any): number | null {
  if (!val) return null
  if (typeof val.toDate === 'function') {
    return val.toDate().getTime()
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const ms = new Date(val).getTime()
    return isNaN(ms) ? null : ms
  }
  return null
}

function toggleFeedPause() {
  if (isFeedPaused.value) {
    if (pausedQueuedItems.value.length > 0) {
      liveFeedItems.value = [...pausedQueuedItems.value, ...liveFeedItems.value].slice(0, 8)
      pausedQueuedItems.value = []
    }
    isFeedPaused.value = false
  } else {
    isFeedPaused.value = true
  }
}

// ─── Real-Time Firestore Listeners ───────────────────────────────────────────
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

function cleanupActiveDptListener() {
  if (unsubActiveDpt) {
    unsubActiveDpt()
    unsubActiveDpt = null
  }
}

function setupActiveDptListener(electionId: string | null | undefined) {
  cleanupActiveDptListener()
  liveFeedItems.value = []
  pausedQueuedItems.value = []
  activeDptLoaded.value = false
  activeDptTotal.value = 0
  activeDptVoted.value = 0

  const cleanId = String(electionId || '').trim()
  if (!cleanId || !import.meta.client) return

  const db = getDb()
  if (!db) return

  // Set hanya dipakai secara internal di closure untuk mendeteksi transisi baru false -> true
  // Tidak menyimpan maupun merender nama, NIM, atau token pemilih.
  const seenVotedDocIds = new Set<string>()
  let isInitialSnapshot = true

  try {
    const q = query(collection(db, 'election_dpt'), where('electionId', '==', cleanId))
    unsubActiveDpt = onSnapshot(q, (snapshot) => {
      let total = 0
      let voted = 0
      const initialRecords: AnonymousFeedItem[] = []

      snapshot.forEach((docSnap) => {
        total++
        const data = docSnap.data()
        if (data?.hasVoted === true) {
          voted++
          if (isInitialSnapshot) {
            seenVotedDocIds.add(docSnap.id)
            const votedMs = parseFirestoreTimestampMs(data.votedAt)
            initialRecords.push({
              id: `init-${initialRecords.length}-${votedMs ?? 0}`,
              electionId: cleanId,
              timestampLabel: votedMs !== null ? formatFeedTime(new Date(votedMs)) : 'Waktu tidak tercatat',
              sortMs: votedMs ?? 0,
              isInitial: true
            })
          }
        }
      })

      activeDptTotal.value = total
      activeDptVoted.value = voted
      activeDptLoaded.value = true

      if (isInitialSnapshot) {
        isInitialSnapshot = false
        initialRecords.sort((a, b) => b.sortMs - a.sortMs)
        liveFeedItems.value = initialRecords.slice(0, 8)
        return
      }

      const newlyArrived: AnonymousFeedItem[] = []
      const receiveNow = new Date()
      const receiveMs = receiveNow.getTime()

      snapshot.docChanges().forEach((change) => {
        if (change.type === 'removed') {
          seenVotedDocIds.delete(change.doc.id)
          return
        }
        const data = change.doc.data()
        if (data?.hasVoted === true && !seenVotedDocIds.has(change.doc.id)) {
          seenVotedDocIds.add(change.doc.id)
          const itemMs = parseFirestoreTimestampMs(data.votedAt) ?? receiveMs
          newlyArrived.push({
            id: `live-${receiveMs}-${Math.random().toString(36).slice(2, 7)}`,
            electionId: cleanId,
            timestampLabel: formatFeedTime(new Date(itemMs)),
            sortMs: itemMs,
            isInitial: false
          })
        } else if (data?.hasVoted !== true && seenVotedDocIds.has(change.doc.id)) {
          seenVotedDocIds.delete(change.doc.id)
        }
      })

      if (newlyArrived.length > 0) {
        newlyArrived.sort((a, b) => b.sortMs - a.sortMs)
        if (isFeedPaused.value) {
          pausedQueuedItems.value = [...newlyArrived, ...pausedQueuedItems.value]
        } else {
          liveFeedItems.value = [...newlyArrived, ...liveFeedItems.value].slice(0, 8)
        }
      }
    }, (err) => {
      console.warn('[Dashboard] Active DPT listener warning:', err)
    })
  } catch (err) {
    console.warn('[Dashboard] Gagal memasang listener election_dpt:', err)
  }
}

watch(
  () => activePortalElection.value?.id || null,
  (newId, oldId) => {
    if (newId !== oldId) {
      setupActiveDptListener(newId)
    }
  }
)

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
  if (activePortalElection.value?.id) {
    setupActiveDptListener(activePortalElection.value.id)
  }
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
  cleanupActiveDptListener()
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
          Pusat kontrol operasional agenda pemilihan, status jadwal portal, dan aktivitas suara masuk anonim.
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
          class="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-md shadow-purple-600/25 transition cursor-pointer whitespace-nowrap"
        >
          <span class="material-symbols-outlined text-[18px]">add</span>
          Kelola Agenda Pemilihan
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
            <span class="material-symbols-outlined text-[20px]">ballot</span>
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
            <span class="material-symbols-outlined text-[20px]">bolt</span>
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
            <span class="material-symbols-outlined text-[20px]">group</span>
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
            <span class="material-symbols-outlined text-[20px]">how_to_vote</span>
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
              <span class="material-symbols-outlined text-[14px]">schedule</span>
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
              <span class="material-symbols-outlined text-[17px]">monitoring</span>
              <span>Monitoring Suara</span>
            </NuxtLink>
            <NuxtLink
              :to="`/admin/elections/${activePortalElection.id}`"
              class="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold shadow-sm transition whitespace-nowrap shrink-0"
            >
              <span>Kelola Agenda</span>
              <span>→</span>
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
          <span class="material-symbols-outlined text-[22px]">ballot</span>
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
        <span>→</span>
      </NuxtLink>
    </section>

    <!-- =================================================
         3. PANEL PERLU TINDAKAN / PERINGATAN
    ================================================== -->
    <section class="mb-8 bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
      <div class="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div class="flex items-center gap-2">
          <span
            :class="[
              'material-symbols-outlined text-[20px]',
              actionWarnings.length > 0 ? 'text-amber-600' : 'text-emerald-600'
            ]"
          >
            {{ actionWarnings.length > 0 ? 'notifications_active' : 'task_alt' }}
          </span>
          <h2 class="text-sm sm:text-base font-bold text-slate-900">
            Perlu Tindakan &amp; Peringatan Operasional
          </h2>
        </div>
        <span
          :class="[
            'text-[11px] font-bold px-2.5 py-0.5 rounded-full',
            actionWarnings.length > 0 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
          ]"
        >
          {{ actionWarnings.length > 0 ? `${actionWarnings.length} Item` : 'Aman' }}
        </span>
      </div>

      <div v-if="actionWarnings.length > 0" class="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div
          v-for="item in actionWarnings"
          :key="item.id"
          :class="[
            'p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3',
            item.severity === 'warning'
              ? 'bg-amber-50/70 border-amber-200'
              : 'bg-slate-50 border-slate-200'
          ]"
        >
          <div class="flex items-start gap-2.5 min-w-0">
            <span
              :class="[
                'material-symbols-outlined text-[18px] shrink-0 mt-0.5',
                item.severity === 'warning' ? 'text-amber-600' : 'text-blue-600'
              ]"
            >
              {{ item.severity === 'warning' ? 'warning' : 'info' }}
            </span>
            <div class="min-w-0 text-xs">
              <p class="font-bold text-slate-900">{{ item.title }}</p>
              <p class="text-slate-600 mt-0.5 leading-relaxed">{{ item.description }}</p>
            </div>
          </div>

          <NuxtLink
            :to="item.to"
            class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-[#582be8] hover:bg-purple-50 hover:border-purple-200 transition whitespace-nowrap shrink-0 self-end sm:self-center"
          >
            <span>{{ item.actionLabel }}</span>
            <span>→</span>
          </NuxtLink>
        </div>
      </div>

      <div
        v-else
        class="mt-4 p-3.5 rounded-xl bg-emerald-50/80 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2.5"
      >
        <span class="material-symbols-outlined text-[18px] text-emerald-600 shrink-0">check_circle</span>
        <span class="font-medium">Semua agenda dan berkas kandidat sudah tertangani.</span>
      </div>
    </section>

    <!-- =================================================
         4 & 5 & 6: TABEL AGENDA PEMILIHAN & PANEL KANAN
    ================================================== -->
    <div class="grid grid-cols-1 xl:grid-cols-3 gap-8 items-start">
      <!-- 4. Tabel Semua Agenda Pemilihan -->
      <section class="xl:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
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
            class="text-xs font-semibold text-[#582be8] hover:text-purple-700 whitespace-nowrap shrink-0"
          >
            Lihat Semua →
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

        <div class="overflow-x-auto mt-4">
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
                    <span>→</span>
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

      <!-- Kolom Kanan: Aktivitas Suara Terkini + Status Data & Keamanan -->
      <div class="flex flex-col gap-6">
        <!-- 5. Panel Kanan Atas: Aktivitas Suara Terkini (Live Feed Anonim) -->
        <section class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          <div class="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div class="flex items-center gap-2 min-w-0">
              <span
                :class="[
                  'w-2.5 h-2.5 rounded-full shrink-0',
                  !isFeedPaused && activePortalElection ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
                ]"
              ></span>
              <h3 class="text-sm font-bold text-slate-900 truncate">
                Aktivitas Suara Terkini
              </h3>
            </div>

            <div class="flex items-center gap-1.5 shrink-0">
              <span
                :class="[
                  'text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-full',
                  isFeedPaused
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                ]"
              >
                {{ isFeedPaused ? 'Dijeda' : 'Live' }}
              </span>
              <button
                type="button"
                @click="toggleFeedPause"
                class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 transition cursor-pointer whitespace-nowrap"
              >
                {{ isFeedPaused ? 'Lanjutkan' : 'Jeda' }}
              </button>
            </div>
          </div>

          <p class="text-[11px] text-slate-500 mt-2.5 leading-relaxed">
            Aliran masuk anonim pada agenda aktif (tanpa nama, NIM, token, maupun pilihan kandidat).
          </p>

          <!-- Info antrean event saat Dijeda -->
          <div
            v-if="isFeedPaused && pausedQueuedItems.length > 0"
            class="mt-3 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-center justify-between gap-2"
          >
            <span>{{ pausedQueuedItems.length }} aktivitas baru tertahan</span>
            <button
              type="button"
              @click="toggleFeedPause"
              class="font-bold text-amber-900 underline cursor-pointer whitespace-nowrap"
            >
              Tampilkan
            </button>
          </div>

          <!-- Feed List -->
          <div v-if="activePortalElection && liveFeedItems.length > 0" class="mt-4 space-y-2.5">
            <div
              v-for="item in liveFeedItems"
              :key="item.id"
              class="feed-item-enter flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs"
            >
              <div class="flex items-center gap-2 min-w-0">
                <span class="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-emerald-100 text-emerald-700 shrink-0">
                  <span class="material-symbols-outlined text-[15px]">how_to_vote</span>
                </span>
                <div class="min-w-0">
                  <p class="font-semibold text-slate-800 truncate">
                    +1 suara sah tercatat
                  </p>
                  <span class="inline-block text-[10px] font-mono text-[#582be8] bg-purple-50 px-1.5 py-0.2 rounded border border-purple-100 mt-0.5">
                    #{{ item.electionId }}
                  </span>
                </div>
              </div>

              <span class="text-[11px] font-mono text-slate-500 shrink-0 text-right">
                {{ item.timestampLabel }}
              </span>
            </div>
          </div>

          <!-- Empty State Feed -->
          <div
            v-else
            class="mt-4 py-8 px-4 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500"
          >
            <span class="material-symbols-outlined text-[28px] text-slate-300">stream</span>
            <p class="mt-1.5 font-medium text-slate-600">
              <template v-if="!activePortalElection">
                Belum ada agenda aktif untuk dipantau.
              </template>
              <template v-else>
                Belum ada aktivitas suara masuk pada agenda aktif.
              </template>
            </p>
          </div>
        </section>

        <!-- 6. Panel Kanan Bawah: Status Data & Keamanan -->
        <section class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col justify-between">
          <div>
            <div class="flex items-center justify-between pb-3 border-b border-slate-100">
              <div class="flex items-center gap-2">
                <span class="material-symbols-outlined text-[18px] text-[#582be8]">shield</span>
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
                  <span class="material-symbols-outlined text-[16px]">inventory_2</span>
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
                  <span class="material-symbols-outlined text-[16px]">how_to_reg</span>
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
                  <span class="material-symbols-outlined text-[16px]">lock</span>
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
              <span class="material-symbols-outlined text-[18px]">fact_check</span>
              Buka Halaman Audit Lengkap
            </NuxtLink>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
@keyframes feedSlideIn {
  from {
    opacity: 0;
    transform: translateY(-6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.feed-item-enter {
  animation: feedSlideIn 0.25s ease-out;
}
</style>
