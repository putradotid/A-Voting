<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute } from 'vue-router'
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

const route = useRoute()
const nuxtApp = useNuxtApp()
const getDb = (): Firestore | null => {
  if (!import.meta.client) return null
  return (nuxtApp.$firestore || nuxtApp.$db) as Firestore | null
}

const { user, logout, loading, waitUntilReady } = useAdminAuth()
const {
  elections,
  fetchElections,
  fetchActiveElection,
  getActiveElection
} = useElections()
const {
  masterCandidatesDatabase,
  fetchMasterCandidates
} = useElectionCandidates()

// State kesiapan client untuk sinkronisasi render SSR dan client hydration
const isClientReady = ref(false)
const nowMs = ref<number>(Date.now())

// State Mobile Sidebar Drawer (dibagikan dengan AdminSidebar.vue)
const isMobileSidebarOpen = useState<boolean>('admin-mobile-sidebar-open', () => false)

// State Notifikasi Popover
const isNotifOpen = ref(false)
const activeNotifTab = ref<'warnings' | 'votes'>('warnings')
const notifContainerRef = ref<HTMLElement | null>(null)

// Live Feed Anonim (Aktivitas Suara Terkini dari election_dpt)
const liveFeedItems = ref<AnonymousFeedItem[]>([])
const pausedQueuedItems = ref<AnonymousFeedItem[]>([])
const isFeedPaused = ref(false)
const unreadLiveVotes = ref(0)

let unsubElections: Unsubscribe | null = null
let unsubActiveDpt: Unsubscribe | null = null
let scheduleCheckTimer: ReturnType<typeof setInterval> | null = null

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

function getElectionTotalDpt(e: Election): number {
  return e.dptCount !== undefined && e.dptCount > 0 ? e.dptCount : (e.dptTarget || 0)
}

const unverifiedMasterCandidatesCount = computed(() =>
  masterCandidatesDatabase.value.filter(m => m.status && m.status !== 'Terverifikasi KPU').length
)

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

const totalBadgeCount = computed(() => actionWarnings.value.length + unreadLiveVotes.value)
const badgeLabel = computed(() => {
  if (totalBadgeCount.value <= 0) return ''
  return totalBadgeCount.value > 99 ? '99+' : String(totalBadgeCount.value)
})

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

function toggleNotifPopover() {
  isNotifOpen.value = !isNotifOpen.value
  if (isNotifOpen.value) {
    isMobileSidebarOpen.value = false
    if (activeNotifTab.value === 'votes') {
      unreadLiveVotes.value = 0
    }
  }
}

function toggleMobileSidebar() {
  const nextState = !isMobileSidebarOpen.value
  if (nextState) {
    closeNotifPopover()
  }
  isMobileSidebarOpen.value = nextState
}

function selectNotifTab(tab: 'warnings' | 'votes') {
  activeNotifTab.value = tab
  if (tab === 'votes') {
    unreadLiveVotes.value = 0
  }
}

function closeNotifPopover() {
  isNotifOpen.value = false
}

function toggleFeedPause() {
  if (isFeedPaused.value) {
    if (pausedQueuedItems.value.length > 0) {
      liveFeedItems.value = [...pausedQueuedItems.value, ...liveFeedItems.value].slice(0, 8)
      pausedQueuedItems.value = []
    }
    isFeedPaused.value = false
    if (isNotifOpen.value && activeNotifTab.value === 'votes') {
      unreadLiveVotes.value = 0
    }
  } else {
    isFeedPaused.value = true
  }
}

function handleDocumentClick(event: MouseEvent) {
  if (!isNotifOpen.value || !notifContainerRef.value) return
  const target = event.target as Node | null
  if (target && !notifContainerRef.value.contains(target)) {
    closeNotifPopover()
  }
}

function handleDocumentKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape' && isNotifOpen.value) {
    closeNotifPopover()
  }
}

function cleanupElectionsListener() {
  if (unsubElections) {
    unsubElections()
    unsubElections = null
  }
}

function cleanupActiveDptListener() {
  if (unsubActiveDpt) {
    unsubActiveDpt()
    unsubActiveDpt = null
  }
}

function setupElectionsListener() {
  cleanupElectionsListener()
  if (!import.meta.client) return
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
      console.warn('[AdminHeader] Elections listener warning:', err)
    })
  } catch (err) {
    console.warn('[AdminHeader] Gagal memasang listener elections:', err)
  }
}

function setupActiveDptListener(electionId: string | null | undefined) {
  cleanupActiveDptListener()
  liveFeedItems.value = []
  pausedQueuedItems.value = []
  unreadLiveVotes.value = 0

  const cleanId = String(electionId || '').trim()
  if (!cleanId || !import.meta.client) return

  const db = getDb()
  if (!db) return

  // Set internal hanya untuk mendeteksi transisi baru false -> true; tidak pernah menyimpan PII/token.
  const seenVotedDocIds = new Set<string>()
  let isInitialSnapshot = true

  try {
    const q = query(collection(db, 'election_dpt'), where('electionId', '==', cleanId))
    unsubActiveDpt = onSnapshot(q, (snapshot) => {
      if (isInitialSnapshot) {
        const initialRecords: AnonymousFeedItem[] = []
        snapshot.forEach((docSnap) => {
          const data = docSnap.data()
          if (data?.hasVoted === true) {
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
        })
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
        if (!(isNotifOpen.value && activeNotifTab.value === 'votes')) {
          unreadLiveVotes.value += newlyArrived.length
        }
      }
    }, (err) => {
      console.warn('[AdminHeader] Active DPT listener warning:', err)
    })
  } catch (err) {
    console.warn('[AdminHeader] Gagal memasang listener election_dpt:', err)
  }
}

watch(isMobileSidebarOpen, (open) => {
  if (open) {
    closeNotifPopover()
  }
})

watch(
  () => route.fullPath,
  () => {
    closeNotifPopover()
  }
)

watch(
  () => activePortalElection.value?.id || null,
  (newId, oldId) => {
    if (newId !== oldId) {
      if (user.value) {
        setupActiveDptListener(newId)
      } else {
        cleanupActiveDptListener()
      }
    }
  }
)

onMounted(async () => {
  if (import.meta.client) {
    document.addEventListener('click', handleDocumentClick)
    document.addEventListener('keydown', handleDocumentKeyDown)
    scheduleCheckTimer = setInterval(() => {
      nowMs.value = Date.now()
    }, 30000)

    try {
      await waitUntilReady()
      if (user.value) {
        await Promise.all([
          fetchElections(),
          fetchActiveElection(),
          fetchMasterCandidates()
        ])
        setupElectionsListener()
        if (activePortalElection.value?.id) {
          setupActiveDptListener(activePortalElection.value.id)
        }
      }
    } catch (err) {
      console.error('[AdminHeader] Kendala sinkronisasi sesi auth di client:', err)
    } finally {
      isClientReady.value = true
    }
  }
})

onUnmounted(() => {
  if (import.meta.client) {
    document.removeEventListener('click', handleDocumentClick)
    document.removeEventListener('keydown', handleDocumentKeyDown)
  }
  if (scheduleCheckTimer) {
    clearInterval(scheduleCheckTimer)
    scheduleCheckTimer = null
  }
  cleanupElectionsListener()
  cleanupActiveDptListener()
})

const handleLogout = async () => {
  if (isLogoutDisabled.value) return
  isMobileSidebarOpen.value = false
  closeNotifPopover()
  cleanupElectionsListener()
  cleanupActiveDptListener()
  await logout()
  await navigateTo('/admin/login')
}

// Pada render awal (SSR & hydration), tampilkan fallback konsisten 'Memuat...'
// Setelah lifecycle client siap, tampilkan email admin sebenarnya dari Firebase Auth
const displayEmail = computed(() => {
  if (!isClientReady.value) {
    return 'Memuat...'
  }
  return user.value?.email || 'admin@kampus.ac.id'
})

const displayInitials = computed(() => {
  if (!isClientReady.value || !user.value?.email) {
    return 'AD'
  }
  return user.value.email.slice(0, 2).toUpperCase()
})

const isLogoutDisabled = computed(() => {
  if (!isClientReady.value) {
    return true
  }
  return loading.value
})
</script>

<template>
  <!-- =====================================================
       TOP NAVIGATION
  ====================================================== -->
  <header
    class="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-sm"
  >
    <div
      class="px-3 sm:px-6 py-3 flex items-center justify-between gap-2"
    >
      <!-- Brand -->
      <div class="flex items-center gap-1.5 sm:gap-4 lg:gap-6 min-w-0">
        <!-- Mobile Menu Button -->
        <button
          type="button"
          @click="toggleMobileSidebar"
          :aria-expanded="isMobileSidebarOpen"
          aria-controls="admin-mobile-sidebar"
          aria-label="Buka menu navigasi"
          title="Menu"
          class="md:hidden inline-flex items-center justify-center w-9 h-9 -ml-1 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition shrink-0 cursor-pointer"
        >
          <svg
            class="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M4 6h16M4 12h16M4 18h16"
            />
          </svg>
        </button>

        <NuxtLink to="/admin/dashboard" class="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <img
            src="/A-voting%20logo.png"
            alt="A-Vote Logo"
            class="w-8 h-8 sm:w-9 sm:h-9 object-contain shrink-0"
          />

          <div class="flex items-center gap-2 min-w-0">
            <span
              class="text-lg sm:text-xl font-bold tracking-tight text-[#582be8] whitespace-nowrap"
            >
              A-Vote
            </span>

            <span
              class="hidden sm:inline-flex text-xs px-2 py-0.5 rounded-md font-semibold bg-purple-50 text-purple-700 border border-purple-200"
            >
              Admin
            </span>
          </div>
        </NuxtLink>

        <!-- Security Status -->
        <div
          class="hidden lg:flex items-center gap-2 px-3 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-xs font-medium"
        >
          <span
            class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"
          ></span>

          <span>
            Sistem Enkripsi: Aktif &amp; Terlindungi (SHA-256)
          </span>
        </div>
      </div>

      <!-- Search -->
      <div class="hidden md:block w-72 lg:w-96">
        <div class="relative">
          <span
            class="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400"
          >
            <svg
              class="w-4 h-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
              />
            </svg>
          </span>

          <input
            type="text"
            placeholder="Cari NIM, pemilih, atau ID pemilihan..."
            class="w-full pl-9 pr-4 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-[#582be8] transition"
          />
        </div>
      </div>

      <!-- User -->
      <div class="flex items-center gap-2 sm:gap-4 shrink-0">
        <!-- Notification Popover Container -->
        <div ref="notifContainerRef" class="relative">
          <button
            type="button"
            aria-label="Notifikasi"
            title="Notifikasi"
            :aria-expanded="isNotifOpen"
            @click="toggleNotifPopover"
            class="relative p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
          >
            <svg
              class="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
              />
            </svg>

            <span
              v-if="totalBadgeCount > 0"
              class="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center leading-none ring-2 ring-white"
            >
              {{ badgeLabel }}
            </span>
          </button>

          <!-- Popover / Dropdown -->
          <Transition
            enter-active-class="transition duration-150 ease-out"
            enter-from-class="opacity-0 scale-95 -translate-y-1"
            enter-to-class="opacity-100 scale-100 translate-y-0"
            leave-active-class="transition duration-100 ease-in"
            leave-from-class="opacity-100 scale-100 translate-y-0"
            leave-to-class="opacity-0 scale-95 -translate-y-1"
          >
            <div
              v-if="isNotifOpen"
              role="dialog"
              aria-label="Panel Notifikasi Admin"
              class="fixed inset-x-4 top-[4.5rem] sm:inset-x-auto sm:top-auto sm:absolute sm:right-0 sm:mt-2 w-auto sm:w-[390px] max-w-[400px] z-50 bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden"
            >
              <!-- Popover Header & Tabs -->
              <div class="px-4 pt-3.5 pb-2.5 border-b border-slate-100 bg-slate-50/70">
                <div class="flex items-center justify-between gap-2 mb-2.5">
                  <div class="flex items-center gap-2">
                    <span class="text-xs font-bold text-slate-900">Notifikasi Admin</span>
                    <span
                      v-if="totalBadgeCount > 0"
                      class="px-1.5 py-0.5 rounded-md bg-purple-100 text-[#582be8] text-[10px] font-bold font-mono"
                    >
                      {{ badgeLabel }}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Tutup notifikasi"
                    @click="closeNotifPopover"
                    class="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition cursor-pointer"
                  >
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                <!-- 2 Tabs -->
                <div class="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-200/60">
                  <button
                    type="button"
                    @click="selectNotifTab('warnings')"
                    :class="[
                      'flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer',
                      activeNotifTab === 'warnings'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    ]"
                  >
                    <span>Peringatan</span>
                    <span
                      :class="[
                        'px-1.5 py-0.2 rounded-full text-[10px] font-bold font-mono',
                        actionWarnings.length > 0
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-700'
                      ]"
                    >
                      {{ actionWarnings.length }}
                    </span>
                  </button>

                  <button
                    type="button"
                    @click="selectNotifTab('votes')"
                    :class="[
                      'flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer',
                      activeNotifTab === 'votes'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    ]"
                  >
                    <span>Suara Masuk</span>
                    <span
                      v-if="unreadLiveVotes > 0"
                      class="px-1.5 py-0.2 rounded-full text-[10px] font-bold font-mono bg-emerald-500 text-white"
                    >
                      {{ unreadLiveVotes > 99 ? '99+' : unreadLiveVotes }}
                    </span>
                    <span
                      v-else-if="activePortalElection && !isFeedPaused"
                      class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"
                    ></span>
                  </button>
                </div>
              </div>

              <!-- Popover Body (Scrollable) -->
              <div class="max-h-[420px] overflow-y-auto p-3.5">
                <!-- TAB 1: PERINGATAN -->
                <div v-if="activeNotifTab === 'warnings'" class="space-y-2.5">
                  <div
                    v-for="item in actionWarnings"
                    :key="item.id"
                    :class="[
                      'p-3 rounded-xl border space-y-2',
                      item.severity === 'warning'
                        ? 'bg-amber-50/70 border-amber-200'
                        : 'bg-slate-50 border-slate-200'
                    ]"
                  >
                    <div class="flex items-start gap-2">
                      <svg
                        v-if="item.severity === 'warning'"
                        class="w-4 h-4 text-amber-600 shrink-0 mt-0.5"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        stroke-width="2"
                        aria-hidden="true"
                      >
                        <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                      </svg>
                      <svg
                        v-else
                        class="w-4 h-4 text-blue-600 shrink-0 mt-0.5"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        stroke-width="2"
                        aria-hidden="true"
                      >
                        <path stroke-linecap="round" stroke-linejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      <div class="min-w-0 text-xs">
                        <p class="font-bold text-slate-900">{{ item.title }}</p>
                        <p class="text-[11px] text-slate-600 mt-0.5 leading-relaxed">{{ item.description }}</p>
                      </div>
                    </div>

                    <div class="flex justify-end">
                      <NuxtLink
                        :to="item.to"
                        @click="closeNotifPopover"
                        class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-[#582be8] hover:bg-purple-50 hover:border-purple-200 transition whitespace-nowrap"
                      >
                        <span>{{ item.actionLabel }}</span>
                        <span>→</span>
                      </NuxtLink>
                    </div>
                  </div>

                  <div
                    v-if="actionWarnings.length === 0"
                    class="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2.5"
                  >
                    <svg class="w-5 h-5 text-emerald-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span class="font-medium leading-relaxed">Semua agenda dan berkas kandidat sudah tertangani.</span>
                  </div>
                </div>

                <!-- TAB 2: SUARA MASUK (FEED ANONIM) -->
                <div v-else class="space-y-3">
                  <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                    <div class="flex items-center gap-2 min-w-0">
                      <span
                        :class="[
                          'w-2 h-2 rounded-full shrink-0',
                          !isFeedPaused && activePortalElection ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
                        ]"
                      ></span>
                      <span class="text-[11px] font-semibold text-slate-700 truncate">
                        {{ isFeedPaused ? 'Dijeda' : 'LIVE' }}
                        <template v-if="activePortalElection">
                          &bull; #{{ activePortalElection.id }}
                        </template>
                      </span>
                    </div>

                    <button
                      type="button"
                      @click="toggleFeedPause"
                      class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {{ isFeedPaused ? 'Lanjutkan' : 'Jeda' }}
                    </button>
                  </div>

                  <p class="text-[11px] text-slate-500 leading-relaxed">
                    Aliran masuk anonim agenda aktif (tanpa nama, NIM, token, maupun pilihan kandidat).
                  </p>

                  <div
                    v-if="isFeedPaused && pausedQueuedItems.length > 0"
                    class="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-center justify-between gap-2"
                  >
                    <span>{{ pausedQueuedItems.length }} suara baru tertahan</span>
                    <button
                      type="button"
                      @click="toggleFeedPause"
                      class="font-bold text-amber-900 underline cursor-pointer whitespace-nowrap"
                    >
                      Tampilkan
                    </button>
                  </div>

                  <div v-if="activePortalElection && liveFeedItems.length > 0" class="space-y-2">
                    <div
                      v-for="item in liveFeedItems"
                      :key="item.id"
                      class="header-feed-enter flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-100 text-xs"
                    >
                      <div class="flex items-center gap-2 min-w-0">
                        <span class="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-emerald-100 text-emerald-700 shrink-0">
                          <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                        </span>
                        <div class="min-w-0">
                          <p class="font-semibold text-slate-800 truncate">+1 suara sah tercatat</p>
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

                  <div
                    v-else
                    class="py-7 px-3 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500"
                  >
                    <p class="font-medium text-slate-600">
                      <template v-if="!activePortalElection">
                        Belum ada agenda aktif untuk dipantau.
                      </template>
                      <template v-else>
                        Belum ada aktivitas suara masuk pada agenda aktif.
                      </template>
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </Transition>
        </div>

        <div class="h-6 w-px bg-slate-200"></div>

        <!-- Profile -->
        <div class="flex items-center gap-3">
          <div
            class="w-8 h-8 rounded-full bg-purple-100 text-purple-700 font-semibold flex items-center justify-center text-xs border border-purple-200"
          >
            {{ displayInitials }}
          </div>

          <div class="hidden sm:block text-left leading-tight">
            <p class="text-xs font-semibold text-slate-800 truncate max-w-[150px]">
              {{ displayEmail }}
            </p>

            <p class="text-[11px] text-[#582be8] font-medium">
              Administrator
            </p>
          </div>

          <button
            type="button"
            @click="handleLogout"
            :disabled="isLogoutDisabled"
            title="Logout"
            aria-label="Logout"
            class="inline-flex items-center justify-center p-2 text-red-600 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <svg
              class="w-5 h-5"
              viewBox="0 -960 960 960"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h280v80H200v560h280v80H200Zm440-160-55-58 102-102H360v-80h327L585-622l55-58 200 200-200 200Z" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  </header>
</template>

<style scoped>
@keyframes headerFeedSlideIn {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.header-feed-enter {
  animation: headerFeedSlideIn 0.22s ease-out;
}
</style>
