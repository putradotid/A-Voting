<script setup lang="ts">
definePageMeta({
  layout: 'admin',
  middleware: 'admin-auth',
  path: '/admin/elections/:id',
  alias: ['/admin/election/:id', '/admin/elections/manage/:id']
})

const route = useRoute()
const router = useRouter()

import { onMounted, onUnmounted } from 'vue'
import { mapMaterialIconToFa } from '~/utils/iconMap'
import {
  collection,
  onSnapshot,
  query,
  where,
  type Firestore,
  type Unsubscribe
} from 'firebase/firestore'
import type {
  ElectionCandidate,
  CandidateType,
  CandidateVerificationStatus
} from '~/composables/useElectionCandidates'
import type { ElectionDptEntry } from '~/composables/useElectionDpt'
import type { Election, ElectionDetail, ElectionStatus } from '~/composables/useElections'
import {
  useElections,
  allowedTransitions,
  canTransitionStatus,
  getAvailableTransitions,
  validateElectionSchedule,
  formatDatetimeLocal
} from '~/composables/useElections'

const {
  getElectionById,
  fetchElectionById,
  fetchActiveElection,
  electionsLoading,
  electionsError,
  updateElection,
  deleteElection,
  isActiveElection,
  setActiveElection
} = useElections()

// ─── Current Election State ──────────────────────────────────────────
const rawId = computed(() => String(route.params.id || ''))
const isActiveRoute = computed(() => rawId.value === 'active')
const isActiveElectionNotFound = ref(false)
const currentElection = computed(() => getElectionById(rawId.value))

onMounted(async () => {
  if (isActiveRoute.value) {
    const activeId = await fetchActiveElection(true)
    if (activeId) {
      await router.replace(`/admin/elections/${activeId}`)
    } else {
      isActiveElectionNotFound.value = true
    }
    return
  }

  await Promise.all([
    fetchElectionById(rawId.value),
    fetchActiveElection(),
    loadElectionDptData(rawId.value),
    fetchMasterCandidates(),
    fetchCandidateParticipations(rawId.value)
  ])
  updateMonitoringTimestamp()
  setupMonitoringListeners(rawId.value)
})

// Pantau perubahan ID pemilihan dari parameter rute URL
watch(
  () => rawId.value,
  async (newId) => {
    cleanupMonitoringListeners()
    if (newId && newId !== 'active') {
      await Promise.all([
        fetchElectionById(newId),
        loadElectionDptData(newId),
        fetchCandidateParticipations(newId)
      ])
      updateMonitoringTimestamp()
      setupMonitoringListeners(newId)
    }
  }
)

onUnmounted(() => {
  cleanupMonitoringListeners()
})

async function handleSetActiveElection(id: string | null) {
  const res = await setActiveElection(id)
  triggerToast(res.message)
}

// ─── Navigation Tabs ─────────────────────────────────────────────────
type TabKey = 'ringkasan' | 'kandidat' | 'pemilih' | 'monitoring' | 'pengaturan'

const activeTab = ref<TabKey>('ringkasan')

// Sync with query param initially
const initQueryTab = route.query.tab as TabKey
if (initQueryTab && ['ringkasan', 'kandidat', 'pemilih', 'monitoring', 'pengaturan'].includes(initQueryTab)) {
  activeTab.value = initQueryTab
}

// Keep activeTab in sync with browser URL changes (e.g. back/forward navigation)
watch(
  () => route.query.tab,
  (newTab) => {
    if (newTab && ['ringkasan', 'kandidat', 'pemilih', 'monitoring', 'pengaturan'].includes(newTab as string)) {
      if (activeTab.value !== newTab) {
        activeTab.value = newTab as TabKey
      }
    }
  }
)

// Muat DPT secara on-demand saat tab pemilih atau monitoring dibuka jika belum dimuat
watch(
  () => activeTab.value,
  async (newTab) => {
    if ((newTab === 'pemilih' || newTab === 'monitoring') && currentElection.value?.id) {
      if (!isElectionDptLoaded(currentElection.value.id) || masterStudents.value.length === 0) {
        await loadElectionDptData(currentElection.value.id)
      }
    }
  }
)

function switchTab(key: TabKey) {
  activeTab.value = key
  if (route.query.tab !== key) {
    router.replace({ query: { ...route.query, tab: key } }).catch(() => {})
  }
}

const tabs = computed<{ key: TabKey; label: string; icon: string; count?: string | number }[]>(() => [
  { key: 'ringkasan', label: 'Ringkasan', icon: 'fa-solid fa-table-columns' },
  { key: 'kandidat', label: 'Kandidat', icon: 'fa-solid fa-users', count: currentElectionCandidates.value.length },
  { key: 'pemilih', label: 'Pemilih (DPT)', icon: 'fa-solid fa-user-check', count: currentElection.value?.dptCount !== undefined && currentElection.value.dptCount > 0 ? currentElection.value.dptCount.toLocaleString() : (currentElection.value?.dptTarget ? currentElection.value.dptTarget.toLocaleString() : undefined) },
  { key: 'monitoring', label: 'Monitoring Suara', icon: 'fa-solid fa-chart-column' },
  { key: 'pengaturan', label: 'Pengaturan & Aturan', icon: 'fa-solid fa-gear' }
])

// ─── Status Config ───────────────────────────────────────────────────
const statusTheme = computed(() => {
  if (!currentElection.value) {
    return {
      badgeBg: 'bg-slate-100 border-slate-200 text-slate-700',
      dot: 'bg-slate-400',
      ping: false,
      label: 'Tidak Ditemukan',
      cardBorder: 'border-slate-200'
    }
  }
  switch (currentElection.value.status) {
    case 'Berlangsung':
      return {
        badgeBg: 'bg-emerald-50 border-emerald-200 text-emerald-800',
        dot: 'bg-emerald-500',
        ping: true,
        label: 'Sedang Berlangsung (Live Voting)',
        cardBorder: 'border-emerald-200'
      }
    case 'Terjadwal':
      return {
        badgeBg: 'bg-amber-50 border-amber-200 text-amber-800',
        dot: 'bg-amber-500',
        ping: false,
        label: 'Terjadwal (Menunggu Bilik Buka)',
        cardBorder: 'border-amber-200'
      }
    case 'Draft':
      return {
        badgeBg: 'bg-slate-100 border-slate-200 text-slate-700',
        dot: 'bg-slate-400',
        ping: false,
        label: 'Draft (Tahap Persiapan)',
        cardBorder: 'border-slate-200'
      }
    case 'Selesai':
      return {
        badgeBg: 'bg-indigo-50 border-indigo-200 text-indigo-800',
        dot: 'bg-indigo-500',
        ping: false,
        label: 'Selesai & Terarsip',
        cardBorder: 'border-indigo-200'
      }
    default:
      return {
        badgeBg: 'bg-slate-100 border-slate-200 text-slate-700',
        dot: 'bg-slate-400',
        ping: false,
        label: currentElection.value.status,
        cardBorder: 'border-slate-200'
      }
  }
})

// ─── Format Helpers ──────────────────────────────────────────────────
function formatDate(dateStr: string): string {
  if (!dateStr) return '-'
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return '-'
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
  const day = String(d.getDate()).padStart(2, '0')
  const mon = months[d.getMonth()]
  const year = d.getFullYear()
  const hour = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${day} ${mon} ${year}, ${hour}:${min}`
}

function formatDateRange(start: string, end: string): string {
  if (!start && !end) return 'Jadwal belum ditentukan'
  if (!end) return `Mulai: ${formatDate(start)} WIB`
  return `${formatDate(start)} WIB — ${formatDate(end)} WIB`
}

// ─── Clipboard Toast ─────────────────────────────────────────────────
const copiedToast = ref(false)
function copyElectionId() {
  if (!currentElection.value) return
  navigator.clipboard.writeText(currentElection.value.id)
  copiedToast.value = true
  setTimeout(() => {
    copiedToast.value = false
  }, 2500)
}

// ─── Local Edit Modal State ──────────────────────────────────────────
const showEditModal = ref(false)
const originalStatus = ref<ElectionStatus>('Draft')
const editErrors = ref<Record<string, string>>({})
const editForm = ref({
  name: '',
  description: '',
  organization: '',
  position: '',
  period: '',
  level: '',
  status: 'Berlangsung' as ElectionStatus,
  startDate: '',
  endDate: '',
  announcementDate: ''
})

function openEditModal() {
  if (!currentElection.value) return
  originalStatus.value = currentElection.value.status
  editForm.value = {
    name: currentElection.value.name,
    description: currentElection.value.description,
    organization: currentElection.value.organization,
    position: currentElection.value.position,
    period: currentElection.value.period,
    level: currentElection.value.level,
    status: currentElection.value.status,
    startDate: formatDatetimeLocal(currentElection.value.startDate),
    endDate: formatDatetimeLocal(currentElection.value.endDate),
    announcementDate: formatDatetimeLocal(currentElection.value.announcementDate || '')
  }
  editErrors.value = {}
  showEditModal.value = true
}

function getEditableStatuses(status: ElectionStatus): ElectionStatus[] {
  return getAvailableTransitions(originalStatus.value)
}

function validateEditForm(): boolean {
  const errors: Record<string, string> = {}
  if (!editForm.value.name.trim()) errors.name = 'Nama pemilihan wajib diisi.'
  if (!editForm.value.level.trim()) errors.level = 'Tingkat pemilihan wajib diisi.'

  if (currentElection.value && editForm.value.status !== currentElection.value.status) {
    if (!canTransitionStatus(currentElection.value.status, editForm.value.status)) {
      const allowed = allowedTransitions[currentElection.value.status].join(', ') || 'tidak ada'
      errors.status = `Transisi status tidak valid: dari "${currentElection.value.status}" ke "${editForm.value.status}". Transisi yang diizinkan: ${allowed}.`
    }
  }

  const scheduleVal = validateElectionSchedule(editForm.value.status, editForm.value.startDate, editForm.value.endDate)
  if (!scheduleVal.valid) {
    Object.assign(errors, scheduleVal.errors)
  }

  if (editForm.value.announcementDate && isNaN(new Date(editForm.value.announcementDate).getTime())) {
    errors.announcementDate = 'Format tanggal pengumuman tidak valid.'
  }

  editErrors.value = errors
  return Object.keys(errors).length === 0
}

async function saveEditForm() {
  if (!currentElection.value) return
  if (!validateEditForm()) return

  const res = await updateElection(currentElection.value.id, {
    name: editForm.value.name.trim() || currentElection.value.name,
    description: editForm.value.description.trim(),
    organization: editForm.value.organization.trim() || currentElection.value.organization,
    position: editForm.value.position.trim() || currentElection.value.position,
    period: editForm.value.period.trim() || currentElection.value.period,
    level: editForm.value.level.trim() || currentElection.value.level,
    status: editForm.value.status,
    startDate: editForm.value.startDate,
    endDate: editForm.value.endDate,
    announcementDate: editForm.value.announcementDate || ''
  })

  if (!res.success) {
    editErrors.value.status = res.message
    return
  }

  triggerToast(res.message)
  showEditModal.value = false
}

// ─── DPT Management per Election (Composables) ────────────────────────
const masterStudents = useStudentsMaster()
const {
  getVotersByElection,
  isStudentInElectionDpt,
  assignStudentsToElection,
  removeStudentFromElection,
  fetchDptByElection,
  dptLoading,
  dptError,
  isElectionDptLoaded,
  checkStudentDptEligibility,
  migrateDummyDptToElection
} = useElectionDpt()

// Helper terpusat untuk memuat data DPT & Master Students dari Firestore
async function loadElectionDptData(electionId: string, force = false) {
  const cleanId = String(electionId || '').trim()
  if (!cleanId || cleanId === 'active') return

  try {
    await Promise.all([
      fetchDptByElection(cleanId, force),
      masterStudents.fetchMasterStudents(force)
    ])
  } catch (err) {
    console.error(`[election-[id]] Gagal memuat data DPT untuk #${cleanId}:`, err)
  }
}

// Helper generate password 6 digit acak langsung dari tabel DPT
const generatingPasswordNim = ref<string | null>(null)
async function handleGenerateVoterPassword(voter: { nim: string; name: string; isOrphaned?: boolean }) {
  if (!voter?.nim || voter.isOrphaned || generatingPasswordNim.value) return
  generatingPasswordNim.value = voter.nim
  try {
    const newPassword = masterStudents.generateRandomVoterPassword()
    await masterStudents.updateStudent(voter.nim, {
      password: newPassword,
      authStatus: 'Kredensial Siap',
      authNote: 'Password 6 Digit Aktif'
    })
    triggerToast(`Password 6 digit untuk ${voter.name} (${voter.nim}): ${newPassword}`)
  } catch (err: any) {
    triggerToast(`Gagal membuat password: ${err.message || 'Terjadi kesalahan sistem'}`)
  } finally {
    generatingPasswordNim.value = null
  }
}

// ─── Development-Only Runner: Eksekusi Migrasi DPT Terkontrol ────────
// PENTING: Helper ini TIDAK memanggil migrasi secara otomatis.
// Helper ini hanya dieksekusi ketika developer mengetik perintah secara manual di DevTools Console.
if (import.meta.dev && import.meta.client) {
  const dptMigrationRunner = async (targetElectionId: string = 'PEM-2026-01') => {
    console.log(`[DPT Migration] Memulai eksekusi migrasi DPT terkontrol ke agenda "${targetElectionId}"...`)
    try {
      const result = await migrateDummyDptToElection(targetElectionId, {
        resetVotingStatus: true
      })

      console.log(
        `%c[DPT Migration] Eksekusi migrasi selesai! Status: ${result.success ? 'BERHASIL' : 'SEBAGIAN / GAGAL'}`,
        `color: ${result.success ? '#10b981' : '#f59e0b'}; font-weight: bold; font-size: 13px;`
      )

      console.table({
        success: result.success,
        targetElectionId: result.targetElectionId,
        totalCandidates: result.totalCandidates,
        added: result.added,
        skipped: result.skipped,
        failed: result.failed,
        invalidRelations: result.invalidRelations,
        errors: result.errors.length
      })

      if (result.errors && result.errors.length > 0) {
        console.warn('[DPT Migration] Detail item bermasalah/dilewati:')
        console.table(result.errors)
      }

      return result
    } catch (err: any) {
      console.error('[DPT Migration] Eksekusi migrasi gagal atau ditolak:', err.message || err)
      throw err
    }
  }

  // Daftarkan ke window
  ;(window as any).__executeDptMigration = dptMigrationRunner

  // Cleanup helper saat halaman dilepas (unmounted) dengan verifikasi identitas fungsi
  onUnmounted(() => {
    if ((window as any).__executeDptMigration === dptMigrationRunner) {
      delete (window as any).__executeDptMigration
    }
  })
}

// Dynamic Voters in this Election (Derived from Election DPT Database)
const currentElectionVoters = computed(() => currentElection.value ? getVotersByElection(currentElection.value.id) : [])

// DPT Statistics for this Election
const dptStats = computed(() => {
  const voters = currentElectionVoters.value
  const total = voters.length
  const voted = voters.filter(v => v.hasVoted).length
  const unvoted = Math.max(0, total - voted)
  const turnout = total > 0 ? Number(((voted / total) * 100).toFixed(1)) : 0
  return { total, voted, unvoted, turnout }
})

// Metrik Partisipasi Terpadu (Total = Sudah Pilih + Belum Pilih, anti-negatif)
const participationSummary = computed(() => {
  const e = currentElection.value
  const dptLoaded = e ? isElectionDptLoaded(e.id) : false
  const total = (dptLoaded || dptStats.value.total > 0)
    ? dptStats.value.total
    : ((e?.dptCount !== undefined && e.dptCount > 0) ? e.dptCount : (e?.dptTarget || 0))
  const voted = (dptLoaded || dptStats.value.total > 0)
    ? dptStats.value.voted
    : (e?.dptVoted || 0)
  const unvoted = Math.max(0, total - voted)
  const turnout = total > 0 ? Number(((voted / total) * 100).toFixed(1)) : 0
  const unvotedPct = total > 0 ? Number(((unvoted / total) * 100).toFixed(1)) : 0

  return {
    total,
    voted,
    unvoted,
    turnout,
    turnoutText: turnout.toFixed(1),
    unvotedPctText: unvotedPct.toFixed(1)
  }
})

// ─── Monitoring Suara: Pie Chart, Live Count, Partisipasi DPT ─────────
const DONUT_RADIUS = 68
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS

const donutVotedStrokeDasharray = computed(() => {
  const { total, voted } = participationSummary.value
  if (total <= 0 || voted <= 0) return `0 ${DONUT_CIRCUMFERENCE}`
  if (voted >= total) return `${DONUT_CIRCUMFERENCE} 0`
  const arc = (voted / total) * DONUT_CIRCUMFERENCE
  return `${arc} ${DONUT_CIRCUMFERENCE}`
})

const isMonitoringRefreshing = ref(false)
const monitoringLastUpdated = ref('-')
let unsubMonitorParticipations: Unsubscribe | null = null
let unsubMonitorDpt: Unsubscribe | null = null

function updateMonitoringTimestamp() {
  const now = new Date()
  const hours = String(now.getHours()).padStart(2, '0')
  const minutes = String(now.getMinutes()).padStart(2, '0')
  const seconds = String(now.getSeconds()).padStart(2, '0')
  monitoringLastUpdated.value = `${hours}:${minutes}:${seconds} WIB`
}

function cleanupMonitoringListeners() {
  if (unsubMonitorParticipations) {
    unsubMonitorParticipations()
    unsubMonitorParticipations = null
  }
  if (unsubMonitorDpt) {
    unsubMonitorDpt()
    unsubMonitorDpt = null
  }
}

function setupMonitoringListeners(electionId: string) {
  cleanupMonitoringListeners()
  if (!import.meta.client) return
  const cleanId = String(electionId || '').trim()
  if (!cleanId || cleanId === 'active') return

  const nuxtApp = useNuxtApp()
  const db = (nuxtApp.$firestore || nuxtApp.$db) as Firestore | null
  if (!db) return

  try {
    let isInitialPartSnap = true
    const partQ = query(collection(db, 'candidate_participations'), where('electionId', '==', cleanId))
    unsubMonitorParticipations = onSnapshot(partQ, async (snapshot) => {
      if (isInitialPartSnap) {
        isInitialPartSnap = false
        return
      }
      let needsFullRefetch = false
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added' || change.type === 'removed') {
          needsFullRefetch = true
          return
        }
        const data = change.doc.data()
        const idx = electionCandidateParticipationsDatabase.value.findIndex(p => p.id === change.doc.id)
        if (idx !== -1) {
          const existing = electionCandidateParticipationsDatabase.value[idx]
          const nextStatus = data.status || existing.status
          electionCandidateParticipationsDatabase.value.splice(idx, 1, {
            ...existing,
            votesCount: typeof data.votesCount === 'number' ? data.votesCount : existing.votesCount,
            ballotNumber: data.ballotNumber ? String(data.ballotNumber).trim().padStart(2, '0') : existing.ballotNumber,
            status: nextStatus,
            isInBallot: typeof data.isInBallot === 'boolean' ? data.isInBallot : (nextStatus === 'Terverifikasi KPU')
          })
        } else {
          needsFullRefetch = true
        }
      })
      if (needsFullRefetch) {
        await fetchCandidateParticipations(cleanId, true)
      }
      updateMonitoringTimestamp()
    }, (err) => {
      console.warn('[Monitoring Suara] Participations listener warning:', err)
    })
  } catch (err) {
    console.warn('[Monitoring Suara] Gagal memasang listener participations:', err)
  }

  try {
    let isInitialDptSnap = true
    const dptQ = query(collection(db, 'election_dpt'), where('electionId', '==', cleanId))
    const dptDb = useState<ElectionDptEntry[]>('electionDptDatabase')
    unsubMonitorDpt = onSnapshot(dptQ, async (snapshot) => {
      if (isInitialDptSnap) {
        isInitialDptSnap = false
        return
      }
      let needsFullRefetch = false
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added' || change.type === 'removed') {
          needsFullRefetch = true
          return
        }
        const data = change.doc.data()
        const idx = dptDb.value.findIndex(d => d.id === change.doc.id)
        if (idx !== -1) {
          const existing = dptDb.value[idx]
          const parsedVotedAt = data.votedAt
            ? (typeof data.votedAt.toDate === 'function' ? data.votedAt.toDate().toISOString() : String(data.votedAt))
            : undefined
          dptDb.value.splice(idx, 1, {
            ...existing,
            hasVoted: data.hasVoted === true,
            votedAt: parsedVotedAt
          })
        } else {
          needsFullRefetch = true
        }
      })
      if (needsFullRefetch) {
        await fetchDptByElection(cleanId, true)
      }
      updateMonitoringTimestamp()
    }, (err) => {
      console.warn('[Monitoring Suara] DPT listener warning:', err)
    })
  } catch (err) {
    console.warn('[Monitoring Suara] Gagal memasang listener DPT:', err)
  }
}

async function refreshMonitoringData() {
  if (!currentElection.value || isMonitoringRefreshing.value) return
  isMonitoringRefreshing.value = true
  try {
    const id = currentElection.value.id
    await Promise.all([
      fetchElectionById(id),
      loadElectionDptData(id, true),
      fetchMasterCandidates(true),
      fetchCandidateParticipations(id, true)
    ])
    updateMonitoringTimestamp()
  } finally {
    setTimeout(() => {
      isMonitoringRefreshing.value = false
    }, 500)
  }
}

const monitoringTotalCandidateVotes = computed(() => {
  return currentElectionCandidates.value.reduce((acc, c) => acc + (c.votesCount || 0), 0)
})

const monitoringCandidateResults = computed(() => {
  const baseTotal = monitoringTotalCandidateVotes.value > 0
    ? monitoringTotalCandidateVotes.value
    : participationSummary.value.voted

  const list = currentElectionCandidates.value.map(c => {
    const votes = c.votesCount || 0
    const percentage = baseTotal > 0 ? Number(((votes / baseTotal) * 100).toFixed(1)) : 0
    return {
      ...c,
      votes,
      percentage,
      percentageText: percentage.toFixed(1),
      isLeading: false
    }
  })

  list.sort((a, b) => a.ballotNumber.localeCompare(b.ballotNumber, undefined, { numeric: true }))

  const maxVotes = Math.max(...list.map(c => c.votes), 0)
  if (maxVotes > 0) {
    for (const item of list) {
      if (item.votes === maxVotes) {
        item.isLeading = true
      }
    }
  }

  return list
})

const monitoringVoterFilter = ref<'voted' | 'unvoted' | 'all'>('voted')
const monitoringVoterSearch = ref('')

const filteredMonitoringVoters = computed(() => {
  const q = monitoringVoterSearch.value.trim().toLowerCase()
  return currentElectionVoters.value
    .filter(v => {
      const matchTab =
        monitoringVoterFilter.value === 'all' ||
        (monitoringVoterFilter.value === 'voted' ? v.hasVoted : !v.hasVoted)
      if (!matchTab) return false
      if (!q) return true
      return v.name.toLowerCase().includes(q) || v.nim.toLowerCase().includes(q)
    })
    .sort((a, b) => {
      if (a.hasVoted !== b.hasVoted) return a.hasVoted ? -1 : 1
      if (a.votedAt && b.votedAt) return b.votedAt.localeCompare(a.votedAt)
      return a.name.localeCompare(b.name, 'id')
    })
})

function formatMonitoringVotedAt(dateStr?: string): string {
  if (!dateStr) return '—'
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }) + ', ' + d.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit'
  }) + ' WIB'
}

// ─── DPT Table Filters ────────────────────────────────────────────────
const dptSearchQuery = ref('')
const dptFacultyFilter = ref('Semua')
const dptStatusFilter = ref('Semua')

const filteredElectionVoters = computed(() => {
  return currentElectionVoters.value.filter(v => {
    const matchSearch = !dptSearchQuery.value.trim() ||
      v.name.toLowerCase().includes(dptSearchQuery.value.toLowerCase().trim()) ||
      v.nim.includes(dptSearchQuery.value.trim()) ||
      v.email.toLowerCase().includes(dptSearchQuery.value.toLowerCase().trim())
    const matchFaculty = dptFacultyFilter.value === 'Semua' ||
      v.faculty === dptFacultyFilter.value ||
      v.facultyCode === dptFacultyFilter.value
    const matchStatus = dptStatusFilter.value === 'Semua' ||
      (dptStatusFilter.value === 'Sudah Memilih' ? v.hasVoted : !v.hasVoted)
    return matchSearch && matchFaculty && matchStatus
  })
})

// Checkbox selection in DPT table
const selectedDptIds = ref<string[]>([])
const isAllDptSelected = computed(() => {
  return filteredElectionVoters.value.length > 0 &&
    filteredElectionVoters.value.every(v => selectedDptIds.value.includes(v.dptId))
})
function toggleSelectAllDpt() {
  if (isAllDptSelected.value) {
    selectedDptIds.value = []
  } else {
    selectedDptIds.value = filteredElectionVoters.value.map(v => v.dptId)
  }
}

// ─── Modal State: Tambah Pemilih ke DPT ────────────────────────────────
const showAddVotersModal = ref(false)
const addVoterSearch = ref('')
const addVoterFaculty = ref('Semua')
const selectedStudentIdsToAdd = ref<string[]>([])

const availableMasterStudents = computed(() => {
  return masterStudents.value.filter(s => {
    const matchSearch = !addVoterSearch.value.trim() ||
      s.name.toLowerCase().includes(addVoterSearch.value.toLowerCase().trim()) ||
      s.nim.includes(addVoterSearch.value.trim()) ||
      s.email.toLowerCase().includes(addVoterSearch.value.toLowerCase().trim())
    const matchFaculty = addVoterFaculty.value === 'Semua' ||
      s.faculty === addVoterFaculty.value ||
      s.facultyCode === addVoterFaculty.value
    return matchSearch && matchFaculty
  }).map(s => {
    const isRegistered = currentElection.value ? isStudentInElectionDpt(currentElection.value.id, s.id) : false
    const eligibility = checkStudentDptEligibility(s)
    return {
      ...s,
      isRegistered,
      isEligible: eligibility.isEligible,
      eligibilityCode: eligibility.code,
      eligibilityReason: eligibility.reason
    }
  })
})

const unassignedMasterStudents = computed(() => {
  return availableMasterStudents.value.filter(s => !s.isRegistered && s.isEligible)
})

const isAllUnassignedSelected = computed(() => {
  return unassignedMasterStudents.value.length > 0 &&
    unassignedMasterStudents.value.every(s => selectedStudentIdsToAdd.value.includes(s.id))
})

function toggleSelectAllUnassigned() {
  if (isAllUnassignedSelected.value) {
    const unassignedIds = new Set(unassignedMasterStudents.value.map(s => s.id))
    selectedStudentIdsToAdd.value = selectedStudentIdsToAdd.value.filter(id => !unassignedIds.has(id))
  } else {
    const unassignedIds = unassignedMasterStudents.value.map(s => s.id)
    selectedStudentIdsToAdd.value = Array.from(new Set([...selectedStudentIdsToAdd.value, ...unassignedIds]))
  }
}

const isAssigningDpt = ref(false)
const isRemovingDpt = ref(false)

async function openAddVotersModal() {
  addVoterSearch.value = ''
  addVoterFaculty.value = 'Semua'
  selectedStudentIdsToAdd.value = []
  if (masterStudents.value.length === 0) {
    await masterStudents.fetchMasterStudents()
  }
  showAddVotersModal.value = true
}

async function submitAssignVoters() {
  if (!currentElection.value || selectedStudentIdsToAdd.value.length === 0 || isAssigningDpt.value) return

  // Saring hanya mahasiswa yang memenuhi syarat kelayakan DPT (Aktif & Terverifikasi)
  const eligibleSelectedIds = selectedStudentIdsToAdd.value.filter(id => {
    const s = masterStudents.value.find(m => m.id === id || m.nim === id)
    return s ? checkStudentDptEligibility(s).isEligible : false
  })

  if (eligibleSelectedIds.length === 0) {
    triggerToast('Peringatan: Tidak ada mahasiswa terpilih yang memenuhi syarat kelayakan DPT (Aktif & Terverifikasi).')
    return
  }

  isAssigningDpt.value = true
  try {
    const result = await assignStudentsToElection(currentElection.value.id, eligibleSelectedIds)
    if (result.added > 0) {
      triggerToast(`Berhasil menetapkan ${result.added} mahasiswa ke DPT pemilihan ${currentElection.value.id}.`)
    } else {
      triggerToast('Tidak ada mahasiswa baru yang ditambahkan (seluruh mahasiswa terpilih sudah terdaftar).')
    }
    selectedStudentIdsToAdd.value = []
    showAddVotersModal.value = false
  } catch (err: any) {
    triggerToast(err.message || 'Gagal menyimpan penetapan DPT ke Cloud Firestore.')
  } finally {
    isAssigningDpt.value = false
  }
}

// ─── Modal State: Konfirmasi Cabut Hak Suara ───────────────────────────
const showRemoveVoterModal = ref(false)
const voterToRemove = ref<ElectionVoterDetail | null>(null)

function promptRemoveVoter(voter: ElectionVoterDetail) {
  if (voter.hasVoted) {
    triggerToast('Peringatan: Mahasiswa ini telah menggunakan hak suaranya di bilik suara. Data tidak dapat dicabut.')
    return
  }
  voterToRemove.value = voter
  showRemoveVoterModal.value = true
}

async function confirmRemoveVoter() {
  if (!currentElection.value || !voterToRemove.value || isRemovingDpt.value) return
  if (voterToRemove.value.hasVoted) {
    triggerToast('Peringatan: Mahasiswa ini telah menggunakan hak suaranya di bilik suara. Data tidak dapat dicabut.')
    showRemoveVoterModal.value = false
    voterToRemove.value = null
    return
  }
  isRemovingDpt.value = true
  try {
    const result = await removeStudentFromElection(
      currentElection.value.id,
      voterToRemove.value.nim || voterToRemove.value.studentId
    )
    if (result.success) {
      triggerToast(`Hak suara mahasiswa ${voterToRemove.value.name} (NIM: ${voterToRemove.value.nim}) berhasil dicabut dari DPT.`)
    } else {
      triggerToast(result.message)
    }
    showRemoveVoterModal.value = false
    voterToRemove.value = null
  } catch (err: any) {
    triggerToast(err.message || 'Gagal mencabut hak suara dari Cloud Firestore.')
  } finally {
    isRemovingDpt.value = false
  }
}

// ─── WhatsApp & Email Reminder Helpers ──────────────────────────────
function getNormalizedVoterPhone(phone?: string | null): string {
  if (!phone || typeof phone !== 'string') return ''
  let cleaned = phone.trim().replace(/[^\d+]/g, '')
  if (cleaned.startsWith('+')) {
    cleaned = cleaned.substring(1)
  }
  if (cleaned.startsWith('0')) {
    cleaned = '62' + cleaned.substring(1)
  } else if (cleaned.startsWith('8')) {
    cleaned = '62' + cleaned
  }
  return cleaned
}

function getWhatsAppReminderUrl(voter: ElectionVoterDetail): string {
  const normalizedPhone = getNormalizedVoterPhone(voter.phone)
  const electionTitle = currentElection.value?.name || currentElection.value?.title || 'PEMIRA Universitas Amikom Purwokerto'
  const message =
`Yth. Sdr/i ${voter.name},

Kami dari Panitia PEMIRA Universitas Amikom Purwokerto ingin menginformasikan dan mengingatkan bahwa Anda telah terdaftar sebagai Pemilih Tetap (DPT) pada agenda "${electionTitle}".

Berdasarkan pencatatan sistem, Anda tercatat belum menggunakan hak suara Anda. Mohon untuk segera menggunakan hak pilih Anda di bilik suara sebelum periode pemilihan resmi ditutup.

Gunakan hak pilih Anda untuk menentukan masa depan kampus kita tercinta. Terima kasih atas perhatian dan partisipasi aktif Anda.

Salam hormat,
Panitia PEMIRA Universitas Amikom Purwokerto`

  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`
}

function getEmailReminderUrl(voter: ElectionVoterDetail): string {
  const electionTitle = currentElection.value?.name || currentElection.value?.title || 'PEMIRA Universitas Amikom Purwokerto'
  const subject = `[PENGINGAT PEMIRA] Hak Suara Anda pada ${electionTitle}`
  const body =
`Yth. Sdr/i ${voter.name},

Kami dari Panitia PEMIRA Universitas Amikom Purwokerto ingin menginformasikan dan mengingatkan bahwa Anda telah terdaftar sebagai Pemilih Tetap (DPT) pada agenda "${electionTitle}".

Berdasarkan pencatatan sistem, Anda tercatat belum menggunakan hak suara Anda. Mohon untuk segera menggunakan hak pilih Anda di bilik suara sebelum periode pemilihan resmi ditutup.

Gunakan hak pilih Anda untuk menentukan masa depan kampus kita tercinta. Terima kasih atas perhatian dan partisipasi aktif Anda.

Salam hormat,
Panitia PEMIRA Universitas Amikom Purwokerto`

  return `mailto:${voter.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

// ─── Toast System ────────────────────────────────────────────────────
const toastMessage = ref('')
const showToast = ref(false)
let toastTimer: any = null
function triggerToast(msg: string) {
  toastMessage.value = msg
  showToast.value = true
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    showToast.value = false
  }, 3500)
}

// ─── Candidate Management per Election (Composable) ───────────────────
const {
  masterCandidatesDatabase,
  masterCandidatesLoading,
  masterCandidatesError,
  fetchMasterCandidates,
  fetchCandidateParticipations,
  participationsLoading,
  participationsError,
  electionCandidateParticipationsDatabase,
  candidatesDatabase,
  getAllMasterCandidates,
  getMasterCandidateById,
  addMasterCandidate,
  updateMasterCandidate,
  deleteMasterCandidate,
  canDeleteMasterCandidate,
  getMasterCandidateParticipations,
  getCandidatesByElection,
  getCandidateById,
  getCandidateStats,
  isBallotNumberAvailable,
  updateCandidateParticipation,
  isCandidateInElection,
  getUnassignedMasterCandidates,
  assignCandidatesToElection,
  removeCandidateFromElection,
  addCandidate,
  updateCandidate,
  deleteCandidate,
  canDeleteCandidate
} = useElectionCandidates()

onMounted(async () => {
  await Promise.all([
    fetchMasterCandidates(),
    fetchCandidateParticipations(rawId.value)
  ])
})

// ─── Modal State: Pilih Kandidat Master ke Election ───────────────────
const showSelectCandidateModal = ref(false)
const candidateSearchQuery = ref('')
const candidateTypeFilter = ref<'Semua' | 'pair' | 'single'>('Semua')
const selectedCandidateIdsToAdd = ref<string[]>([])

const availableMasterCandidates = computed(() => {
  return masterCandidatesDatabase.value.map(m => {
    const isRegistered = currentElection.value ? isCandidateInElection(currentElection.value.id, m.id) : false
    return {
      ...m,
      isRegistered
    }
  }).filter(c => {
    // 1. Filter pencarian (Nama, NIM, Ketua/Wakil, Tagline, Koalisi)
    const q = candidateSearchQuery.value.trim().toLowerCase()
    let matchQuery = true
    if (q) {
      const matchName = c.name.toLowerCase().includes(q)
      const matchLeadName = c.leadCandidate.name.toLowerCase().includes(q)
      const matchLeadNim = c.leadCandidate.nim.toLowerCase().includes(q)
      const matchViceName = c.viceCandidate ? c.viceCandidate.name.toLowerCase().includes(q) : false
      const matchViceNim = c.viceCandidate ? c.viceCandidate.nim.toLowerCase().includes(q) : false
      const matchTagline = (c.tagline || '').toLowerCase().includes(q)
      const matchCoalition = (c.coalition || '').toLowerCase().includes(q)
      matchQuery = matchName || matchLeadName || matchLeadNim || matchViceName || matchViceNim || matchTagline || matchCoalition
    }

    // 2. Filter tipe pencalonan
    let matchType = true
    if (candidateTypeFilter.value !== 'Semua') {
      matchType = c.type === candidateTypeFilter.value
    }

    return matchQuery && matchType
  })
})

const unassignedMasterCandidates = computed(() => {
  return availableMasterCandidates.value.filter(c => !c.isRegistered)
})

const isAllUnassignedCandidatesSelected = computed(() => {
  return unassignedMasterCandidates.value.length > 0 &&
    unassignedMasterCandidates.value.every(c => selectedCandidateIdsToAdd.value.includes(c.id))
})

function toggleSelectAllUnassignedCandidates() {
  if (isAllUnassignedCandidatesSelected.value) {
    const unassignedIds = new Set(unassignedMasterCandidates.value.map(c => c.id))
    selectedCandidateIdsToAdd.value = selectedCandidateIdsToAdd.value.filter(id => !unassignedIds.has(id))
  } else {
    const unassignedIds = unassignedMasterCandidates.value.map(c => c.id)
    selectedCandidateIdsToAdd.value = Array.from(new Set([...selectedCandidateIdsToAdd.value, ...unassignedIds]))
  }
}

function openSelectCandidateModal() {
  candidateSearchQuery.value = ''
  candidateTypeFilter.value = 'Semua'
  selectedCandidateIdsToAdd.value = []
  showSelectCandidateModal.value = true
}

async function submitAssignCandidates() {
  if (!currentElection.value || selectedCandidateIdsToAdd.value.length === 0) return
  const result = await assignCandidatesToElection(currentElection.value.id, selectedCandidateIdsToAdd.value)
  if (result.success) {
    if (result.added > 0) {
      triggerToast(result.message)
    } else {
      triggerToast('Tidak ada kandidat baru yang ditambahkan.')
    }
  } else {
    triggerToast(`Gagal: ${result.message}`)
  }
  selectedCandidateIdsToAdd.value = []
  showSelectCandidateModal.value = false
}

const currentElectionCandidates = computed(() => currentElection.value ? getCandidatesByElection(currentElection.value.id) : [])
const candidateStats = computed(() => currentElection.value ? getCandidateStats(currentElection.value.id) : { total: 0, verified: 0, pending: 0, rejected: 0, totalVotes: 0 })

// Sync election stats with DPT database and Candidates database (only update if values actually changed)
watch(
  [dptStats, candidateStats],
  async ([newDpt, newCand]) => {
    const c = currentElection.value
    if (!c) return

    const hasCandidateChange = (c.candidates !== newCand.total) || (c.candidatesCount !== newCand.total)
    const hasDptChange = newDpt.total > 0 && (
      c.dptCount !== newDpt.total ||
      c.dptVoted !== newDpt.voted ||
      c.turnout !== newDpt.turnout
    )

    if (!hasCandidateChange && !hasDptChange) {
      return
    }

    const updates: Partial<Election> = {
      candidatesCount: newCand.total,
      candidates: newCand.total
    }
    if (newDpt.total > 0) {
      updates.dptCount = newDpt.total // PERBAIKAN: Gunakan dptCount untuk jumlah aktual, jangan menimpa dptTarget administratif
      updates.dptVoted = newDpt.voted
      updates.turnout = newDpt.turnout
    }
    await updateElection(c.id, updates)
  },
  { immediate: true }
)

// ─── Candidate Form & Modal State ─────────────────────────────────────
const showCandidateModal = ref(false)
const candidateModalMode = ref<'create' | 'edit'>('create')
const editingCandidateId = ref<string | null>(null)
const candidateFormError = ref('')

interface CandidateFormState {
  type: CandidateType
  ballotNumber: string
  name: string
  tagline: string
  coalition: string
  color: string
  photo: string
  status: CandidateVerificationStatus
  leadName: string
  leadNim: string
  leadFaculty: string
  leadMajor: string
  leadSemester: number
  leadGpa: number
  viceName: string
  viceNim: string
  viceFaculty: string
  viceMajor: string
  viceSemester: number
  viceGpa: number
  visi: string
  misiText: string
  pillarsText: string
}

const defaultCandidateForm = (): CandidateFormState => ({
  type: 'pair',
  ballotNumber: '',
  name: '',
  tagline: '',
  coalition: '',
  color: '#582be8',
  photo: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=400&q=80',
  status: 'Menunggu Berkas',
  leadName: '',
  leadNim: '',
  leadFaculty: '',
  leadMajor: '',
  leadSemester: 6,
  leadGpa: 3.5,
  viceName: '',
  viceNim: '',
  viceFaculty: '',
  viceMajor: '',
  viceSemester: 6,
  viceGpa: 3.5,
  visi: '',
  misiText: '',
  pillarsText: ''
})

const candidateForm = ref<CandidateFormState>(defaultCandidateForm())

function openCreateCandidateModal() {
  candidateModalMode.value = 'create'
  editingCandidateId.value = null
  candidateFormError.value = ''

  // Suggest next ballot number automatically
  const existingNums = currentElectionCandidates.value.map(c => parseInt(c.ballotNumber, 10)).filter(n => !isNaN(n))
  const nextNum = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1
  const suggestedBallot = String(nextNum).padStart(2, '0')

  candidateForm.value = {
    ...defaultCandidateForm(),
    type: currentElection.value?.level?.includes('DPM') || currentElection.value?.name?.includes('DPM') ? 'single' : 'pair',
    ballotNumber: suggestedBallot
  }
  showCandidateModal.value = true
}

function openEditCandidateModal(c: ElectionCandidate) {
  candidateModalMode.value = 'edit'
  editingCandidateId.value = c.id
  candidateFormError.value = ''
  candidateForm.value = {
    type: c.type,
    ballotNumber: c.ballotNumber,
    name: c.name,
    tagline: c.tagline || '',
    coalition: c.coalition || '',
    color: c.color || '#582be8',
    photo: c.photo || '',
    status: c.status,
    leadName: c.leadCandidate.name,
    leadNim: c.leadCandidate.nim,
    leadFaculty: c.leadCandidate.faculty,
    leadMajor: c.leadCandidate.major,
    leadSemester: c.leadCandidate.semester || 6,
    leadGpa: c.leadCandidate.gpa || 3.5,
    viceName: c.viceCandidate?.name || '',
    viceNim: c.viceCandidate?.nim || '',
    viceFaculty: c.viceCandidate?.faculty || '',
    viceMajor: c.viceCandidate?.major || '',
    viceSemester: c.viceCandidate?.semester || 6,
    viceGpa: c.viceCandidate?.gpa || 3.5,
    visi: c.visi || '',
    misiText: (c.misi || []).join('\n'),
    pillarsText: (c.pillars || []).join('\n')
  }
  showCandidateModal.value = true
}

async function saveCandidateForm() {
  candidateFormError.value = ''
  const f = candidateForm.value

  if (!f.ballotNumber.trim()) {
    candidateFormError.value = 'Nomor urut resmi wajib diisi.'
    return
  }
  if (!f.name.trim()) {
    candidateFormError.value = 'Nama paslon atau kandidat wajib diisi.'
    return
  }
  if (!f.leadName.trim() || !f.leadNim.trim()) {
    candidateFormError.value = 'Nama dan NIM calon utama/ketua wajib diisi.'
    return
  }
  if (f.type === 'pair') {
    if (!f.viceName.trim() || !f.viceNim.trim()) {
      candidateFormError.value = 'Untuk pasangan calon, nama dan NIM wakil ketua wajib diisi.'
      return
    }
  }

  const misi = f.misiText.split('\n').map(s => s.trim()).filter(Boolean)
  const pillars = f.pillarsText.split('\n').map(s => s.trim()).filter(Boolean)

  if (candidateModalMode.value === 'create') {
    const res = await addCandidate({
      electionId: currentElection.value ? currentElection.value.id : '',
      type: f.type,
      ballotNumber: f.ballotNumber,
      name: f.name.trim(),
      tagline: f.tagline.trim(),
      coalition: f.coalition.trim() || (f.type === 'pair' ? 'Koalisi Paslon' : 'Independen'),
      color: f.color || '#582be8',
      photo: f.photo.trim() || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=400&q=80',
      status: f.status,
      leadCandidate: {
        name: f.leadName.trim(),
        nim: f.leadNim.trim(),
        faculty: f.leadFaculty.trim() || 'Fakultas Teknik',
        major: f.leadMajor.trim() || 'Teknik Informatika',
        semester: Number(f.leadSemester) || 6,
        gpa: Number(f.leadGpa) || 3.5
      },
      viceCandidate: f.type === 'pair' ? {
        name: f.viceName.trim(),
        nim: f.viceNim.trim(),
        faculty: f.viceFaculty.trim() || 'Fakultas Teknik',
        major: f.viceMajor.trim() || 'Teknik Informatika',
        semester: Number(f.viceSemester) || 6,
        gpa: Number(f.viceGpa) || 3.5
      } : undefined,
      visi: f.visi.trim() || 'Mewujudkan kepemimpinan mahasiswa yang berintegritas dan berdampak.',
      misi: misi.length > 0 ? misi : ['Digitalisasi layanan administrasi kemahasiswaan.'],
      pillars: pillars.length > 0 ? pillars : ['Tata Kelola Organisasi Transparan', 'Advokasi Mahasiswa'],
      documents: [
        { name: 'KRS & Transkrip IPK (≥ 3.25)', status: f.leadGpa >= 3.25 ? 'valid' : 'pending' },
        { name: 'Surat Bebas Sanksi Akademik & SKCK', status: f.status === 'Terverifikasi KPU' ? 'valid' : 'pending' },
        { name: 'Bukti Dukungan Mahasiswa Sah', status: f.status === 'Terverifikasi KPU' ? 'valid' : 'pending' }
      ],
      votesCount: 0
    })

    if (!res.success) {
      candidateFormError.value = res.message
      return
    }

    triggerToast(res.message)
    showCandidateModal.value = false
  } else if (candidateModalMode.value === 'edit' && editingCandidateId.value) {
    const res = await updateCandidate(editingCandidateId.value, {
      type: f.type,
      ballotNumber: f.ballotNumber,
      name: f.name.trim(),
      tagline: f.tagline.trim(),
      coalition: f.coalition.trim(),
      color: f.color || '#582be8',
      photo: f.photo.trim() || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=400&q=80',
      status: f.status,
      leadCandidate: {
        name: f.leadName.trim(),
        nim: f.leadNim.trim(),
        faculty: f.leadFaculty.trim(),
        major: f.leadMajor.trim(),
        semester: Number(f.leadSemester) || 6,
        gpa: Number(f.leadGpa) || 3.5
      },
      viceCandidate: f.type === 'pair' ? {
        name: f.viceName.trim(),
        nim: f.viceNim.trim(),
        faculty: f.viceFaculty.trim(),
        major: f.viceMajor.trim(),
        semester: Number(f.viceSemester) || 6,
        gpa: Number(f.viceGpa) || 3.5
      } : undefined,
      visi: f.visi.trim(),
      misi,
      pillars
    })

    if (!res.success) {
      candidateFormError.value = res.message
      return
    }

    triggerToast(res.message)
    showCandidateModal.value = false
  }
}

// ─── Modal Detail State ───────────────────────────────────────────────
const showDetailCandidateModal = ref(false)
const selectedDetailCandidate = ref<ElectionCandidate | null>(null)

function openDetailCandidateModal(c: ElectionCandidate) {
  selectedDetailCandidate.value = c
  showDetailCandidateModal.value = true
}

// ─── Modal Konfirmasi Hapus State & Business Rule Check ───────────────
const showDeleteCandidateModal = ref(false)
const candidateToDelete = ref<ElectionCandidate | null>(null)
const deleteValidation = ref<{ allowed: boolean; reason?: string }>({ allowed: true })

function promptDeleteCandidate(c: ElectionCandidate) {
  candidateToDelete.value = c
  deleteValidation.value = currentElection.value ? canDeleteCandidate(c.id, currentElection.value.status) : { allowed: false, reason: 'Pemilihan tidak aktif' }
  showDeleteCandidateModal.value = true
}

async function confirmDeleteCandidate() {
  if (!candidateToDelete.value || !currentElection.value) return
  const res = await removeCandidateFromElection(
    currentElection.value.id,
    candidateToDelete.value.id,
    currentElection.value.status
  )
  if (res.success) {
    triggerToast(res.message)
  } else {
    triggerToast(`Gagal: ${res.message}`)
  }
  showDeleteCandidateModal.value = false
  candidateToDelete.value = null
}

// ─── Operational Logs ────────────────────────────────────────────────
const auditLogs = ref([
  { id: 1, time: '14:28:10 WIB', title: 'Pencatatan Suara Terverifikasi', desc: 'Sistem sinkron dengan basis data suara (2,150 suara tercatat aman).', type: 'success' },
  { id: 2, time: '13:50:00 WIB', title: 'Lonjakan Suara Masuk TPS 03', desc: 'Sebanyak 128 mahasiswa FT menggunakan hak suaranya dalam 30 menit.', type: 'info' },
  { id: 3, time: '10:15:22 WIB', title: 'Verifikasi NIM & Password 6 Digit Sukses', desc: 'Data verifikasi NIM dan password 6 digit pemilih aktif tersinkronisasi dari daftar DPT.', type: 'info' },
  { id: 4, time: '08:00:00 WIB', title: 'Bilik Suara Digital Resmi Dibuka', desc: 'Bilik suara dibuka serentak oleh Panitia Pemilihan Raya KPU.', type: 'start' }
])

// ─── Danger Zone Actions & Modals ────────────────────────────────────
const showDeleteDraftModal = ref(false)
const deleteDraftError = ref('')

function promptDeleteDraft() {
  deleteDraftError.value = ''
  showDeleteDraftModal.value = true
}

async function handleElectionDeleted(payload: { electionId: string; message: string; clearedActivePortal: boolean }) {
  showDeleteDraftModal.value = false
  triggerToast(payload.message || 'Agenda pemilihan berhasil dihapus.')
  await router.push('/admin/elections')
}

async function confirmDeleteDraft() {
  if (!currentElection.value) return
  const idToDelete = currentElection.value.id
  const nameToDelete = currentElection.value.name
  const res = await deleteElection(idToDelete)
  if (!res.success) {
    deleteDraftError.value = res.message
    triggerToast(`Gagal: ${res.message}`)
    return
  }
  showDeleteDraftModal.value = false
  triggerToast(res.message || `Draft pemilihan "${nameToDelete}" berhasil dihapus.`)
  await router.push('/admin/elections')
}

const showCloseElectionModal = ref(false)
const closeElectionError = ref('')

function promptCloseElection() {
  closeElectionError.value = ''
  showCloseElectionModal.value = true
}

async function confirmCloseElection() {
  if (!currentElection.value) return
  const res = await updateElection(currentElection.value.id, {
    status: 'Selesai'
  })
  if (!res.success) {
    closeElectionError.value = res.message
    triggerToast(`Gagal: ${res.message}`)
    return
  }
  showCloseElectionModal.value = false
  triggerToast(res.message || 'Pemilihan berhasil ditutup dan berstatus Selesai.')
}
</script>

<template>
  <div class="w-full flex flex-col gap-6 antialiased">
    <!-- ══════════════════════════════════════════════════════════════════
         STATE: MEMUAT DATA (LOADING)
    ═══════════════════════════════════════════════════════════════════ -->
    <div v-if="electionsLoading && !currentElection" class="bg-white p-12 rounded-2xl border border-slate-200 text-center space-y-4 max-w-lg mx-auto my-12 shadow-sm animate-pulse">
      <div class="w-16 h-16 rounded-2xl bg-purple-50 text-[#582be8] flex items-center justify-center mx-auto">
        <i class="fa-solid fa-spinner text-[32px] animate-spin" aria-hidden="true"></i>
      </div>
      <div>
        <h3 class="text-lg font-bold text-slate-900">Memuat Data Pemilihan...</h3>
        <p class="text-xs text-slate-500 mt-1">
          Mengambil data agenda pemilihan dari Cloud Firestore.
        </p>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════
         STATE: TIDAK DITEMUKAN (NOT FOUND)
    ═══════════════════════════════════════════════════════════════════ -->
    <div v-else-if="!currentElection" class="bg-white p-12 rounded-2xl border border-slate-200 text-center space-y-4 max-w-lg mx-auto my-12 shadow-sm">
      <div :class="['w-16 h-16 rounded-2xl flex items-center justify-center mx-auto', isActiveRoute ? 'bg-purple-50 text-[#582be8]' : 'bg-amber-50 text-amber-600']">
        <i :class="[isActiveRoute ? 'fa-solid fa-check-to-slot' : 'fa-regular fa-calendar-xmark', 'text-[30px]']" aria-hidden="true"></i>
      </div>
      <div>
        <h3 class="text-lg font-bold text-slate-900">
          {{ isActiveRoute ? 'Belum Ada Pemilihan Aktif' : 'Pemilihan Tidak Ditemukan' }}
        </h3>
        <p class="text-xs text-slate-500 mt-1 leading-relaxed">
          <template v-if="isActiveRoute">
            Saat ini belum ada agenda pemilihan yang berstatus <strong class="text-emerald-700">Berlangsung</strong> dan ditetapkan sebagai pemilihan aktif di portal pemilih.
          </template>
          <template v-else>
            Agenda pemilihan dengan ID <strong class="font-mono text-slate-700">#{{ rawId }}</strong> tidak ditemukan dalam sistem atau telah dihapus.
          </template>
        </p>
      </div>
      <div class="pt-2">
        <NuxtLink
          to="/admin/elections"
          class="inline-flex items-center gap-2 px-4 py-2.5 bg-[#582be8] text-white text-xs font-semibold rounded-xl hover:bg-[#471ec7] shadow-sm shadow-purple-600/20 transition"
        >
          <i class="fa-solid fa-arrow-left text-[15px]" aria-hidden="true"></i>
          Kembali ke Daftar Pemilihan
        </NuxtLink>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════
         STATE: DATA DITEMUKAN (NORMAL VIEW)
    ═══════════════════════════════════════════════════════════════════ -->
    <template v-else>
    <!-- ══════════════════════════════════════════════════════════════════
         TOP BREADCRUMB & BACK ACTION BAR
    ═══════════════════════════════════════════════════════════════════ -->
    <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-2 border-b border-slate-200/80">
      <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500 min-w-0">
        <NuxtLink
          to="/admin/elections"
          class="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-[#582be8] transition whitespace-nowrap"
        >
          <i class="fa-solid fa-arrow-left text-[14px]" aria-hidden="true"></i>
          <span>Daftar Pemilihan</span>
        </NuxtLink>
        <span>/</span>
        <span class="font-mono text-slate-400 whitespace-nowrap">#{{ currentElection.id }}</span>
        <span>/</span>
        <span class="font-semibold text-[#582be8] whitespace-nowrap">Kelola &amp; Monitoring</span>
      </div>

      <div class="flex flex-wrap lg:justify-end xl:flex-nowrap items-center gap-2 shrink-0">
        <button
          @click="copyElectionId"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 shadow-sm transition whitespace-nowrap shrink-0 cursor-pointer"
          title="Salin ID Pemilihan"
        >
          <i :class="[copiedToast ? 'fa-solid fa-check text-emerald-600' : 'fa-regular fa-copy text-slate-500', 'text-[14px]']" aria-hidden="true"></i>
          <span>{{ copiedToast ? 'ID Tersalin!' : 'Salin ID' }}</span>
        </button>

        <!-- Active Election Badge & Controls in Top Bar -->
        <span
          v-if="isActiveElection(currentElection.id)"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#582be8] bg-purple-50 border border-purple-200 rounded-xl shadow-xs whitespace-nowrap shrink-0"
          title="Pemilihan ini aktif ditampilkan pada portal pemilih"
        >
          <i class="fa-solid fa-check-to-slot text-[14px]" aria-hidden="true"></i>
          <span>Pemilihan Aktif di Portal</span>
        </span>
        <button
          v-if="isActiveElection(currentElection.id)"
          @click="handleSetActiveElection(null)"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 hover:text-red-600 shadow-sm transition whitespace-nowrap shrink-0 cursor-pointer"
          title="Lepas penetapan pemilihan aktif"
        >
          <i class="fa-solid fa-circle-xmark text-[14px]" aria-hidden="true"></i>
          <span>Lepas Aktif</span>
        </button>
        <button
          v-else-if="currentElection.status !== 'Selesai'"
          @click="handleSetActiveElection(currentElection.id)"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#582be8] bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-xl shadow-sm transition whitespace-nowrap shrink-0 cursor-pointer"
          title="Tetapkan pemilihan ini sebagai pemilihan aktif untuk pemilih"
        >
          <i class="fa-solid fa-check-to-slot text-[14px]" aria-hidden="true"></i>
          <span>Set Pemilihan Aktif</span>
        </button>

        <button
          @click="openEditModal"
          class="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 shadow-sm transition whitespace-nowrap shrink-0 cursor-pointer"
        >
          <i class="fa-solid fa-pen-to-square text-[14px] text-slate-500" aria-hidden="true"></i>
          <span>Edit Agenda</span>
        </button>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════
         HERO CARD: ELECTION IDENTITY & OPERATIONAL META
    ═══════════════════════════════════════════════════════════════════ -->
    <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden p-6 sm:p-7 relative">
      <!-- Glow Accent -->
      <div class="absolute -top-16 -right-16 w-52 h-52 rounded-full bg-purple-100/50 blur-3xl pointer-events-none"></div>

      <div class="relative flex flex-col lg:flex-row lg:items-start justify-between gap-6">
        <!-- Main Identity Left -->
        <div class="flex items-start gap-4 flex-1">
          <div class="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-[#582be8] to-[#4319c9] text-white flex items-center justify-center shadow-md shadow-purple-600/25 shrink-0">
            <i :class="[mapMaterialIconToFa(currentElection.icon), 'text-[26px] sm:text-[30px]']" aria-hidden="true"></i>
          </div>

          <div class="space-y-2 flex-1 min-w-0">
            <!-- Badges Row -->
            <div class="flex flex-wrap items-center gap-2">
              <!-- ID Pill -->
              <span class="px-2.5 py-0.5 rounded-md font-mono text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                #{{ currentElection.id }}
              </span>

              <!-- Status Badge -->
              <span :class="['inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-xs font-semibold border', statusTheme.badgeBg]">
                <span class="relative flex h-2 w-2">
                  <span v-if="statusTheme.ping" class="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 bg-emerald-400"></span>
                  <span :class="['relative inline-flex rounded-full h-2 w-2', statusTheme.dot]"></span>
                </span>
                {{ statusTheme.label }}
              </span>

              <!-- Active Status Badge in Hero -->
              <span
                v-if="isActiveElection(currentElection.id)"
                class="inline-flex items-center gap-1 px-3 py-0.5 rounded-full text-xs font-bold bg-purple-100 text-[#582be8] border border-purple-200"
              >
                <i class="fa-solid fa-check-to-slot text-[12px]" aria-hidden="true"></i>
                Pemilihan Aktif di Portal
              </span>

              <!-- Period Pill -->
              <span class="px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-purple-50 text-[#582be8] border border-purple-100">
                Periode {{ currentElection.period }}
              </span>
            </div>

            <!-- Title -->
            <h1 class="text-xl sm:text-2xl lg:text-3xl font-extrabold text-slate-900 tracking-tight leading-snug">
              {{ currentElection.name }}
            </h1>

            <!-- Meta details row: Organisasi, Jabatan, Ruang Lingkup -->
            <div class="flex flex-wrap items-center gap-y-1.5 gap-x-4 text-xs text-slate-500 pt-1">
              <span class="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <i class="fa-solid fa-building text-[14px] text-[#582be8]" aria-hidden="true"></i>
                <strong>Organisasi:</strong> {{ currentElection.organization }}
              </span>

              <span class="text-slate-300">•</span>

              <span class="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <i class="fa-solid fa-id-badge text-[14px] text-[#582be8]" aria-hidden="true"></i>
                <strong>Jabatan:</strong> {{ currentElection.position }}
              </span>

              <span class="text-slate-300">•</span>

              <span class="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <i class="fa-solid fa-layer-group text-[14px] text-[#582be8]" aria-hidden="true"></i>
                <strong>Tingkat:</strong> {{ currentElection.level }}
              </span>
            </div>
          </div>
        </div>

        <!-- Schedule & Operational Timer Box -->
        <div class="lg:w-80 shrink-0 bg-slate-50/90 rounded-xl border border-slate-200/90 p-4 space-y-2.5">
          <div class="flex items-center justify-between">
            <span class="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <i class="fa-regular fa-clock text-[13px] text-[#582be8]" aria-hidden="true"></i>
              Jadwal Pemilihan
            </span>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800" v-if="currentElection.status === 'Berlangsung'">
              WIB Online
            </span>
          </div>

          <div class="space-y-1 text-xs">
            <div class="flex justify-between items-center text-slate-600">
              <span class="text-slate-400">Mulai:</span>
              <span class="font-semibold text-slate-800">{{ currentElection.startDate ? formatDate(currentElection.startDate) + ' WIB' : 'Belum diatur' }}</span>
            </div>
            <div class="flex justify-between items-center text-slate-600">
              <span class="text-slate-400">Selesai:</span>
              <span class="font-semibold text-slate-800">{{ currentElection.endDate ? formatDate(currentElection.endDate) + ' WIB' : 'Belum diatur' }}</span>
            </div>
          </div>

          <div v-if="currentElection.status === 'Berlangsung'" class="pt-2 border-t border-slate-200/70 flex items-center justify-between text-xs">
            <span class="text-slate-500 font-medium">Mode Bilik Suara:</span>
            <span class="font-bold text-emerald-700 flex items-center gap-1">
              <span class="w-2 h-2 rounded-full bg-emerald-500"></span>
              Aktif &amp; Terbuka
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════
         KEY METRICS STRIP (4 METRIC CARDS)
    ═══════════════════════════════════════════════════════════════════ -->
    <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      <!-- 1. DPT Terdaftar -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-purple-200 transition">
        <div class="flex items-center justify-between">
          <span class="font-mono text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Pemilih Terdaftar (DPT)</span>
          <div class="w-10 h-10 rounded-xl bg-purple-50 text-[#582be8] flex items-center justify-center">
            <i class="fa-solid fa-user-check text-[19px]" aria-hidden="true"></i>
          </div>
        </div>
        <div class="mt-3">
          <p class="text-2xl sm:text-3xl font-extrabold text-slate-900">
            {{ participationSummary.total > 0 ? participationSummary.total.toLocaleString() : '0' }}
          </p>
          <p class="text-xs text-slate-400 mt-1 flex items-center gap-1.5">
            <i class="fa-solid fa-circle-check text-[13px] text-emerald-600" aria-hidden="true"></i>
            Basis data mahasiswa aktif terverifikasi
            <span v-if="currentElection.dptTarget > 0" class="text-slate-500 font-mono text-[11px] block mt-0.5">
              (Target SK: {{ currentElection.dptTarget.toLocaleString() }})
            </span>
          </p>
        </div>
      </div>

      <!-- 2. Suara Masuk & Turnout -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-emerald-200 transition">
        <div class="flex items-center justify-between">
          <span class="font-mono text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Suara Masuk (Partisipasi)</span>
          <div class="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <i class="fa-solid fa-check-to-slot text-[19px]" aria-hidden="true"></i>
          </div>
        </div>
        <div class="mt-3">
          <div class="flex items-baseline justify-between">
            <p class="text-2xl sm:text-3xl font-extrabold text-emerald-600">
              {{ participationSummary.voted.toLocaleString() }}
            </p>
            <span class="font-mono text-xs font-bold text-emerald-700 bg-emerald-100/70 px-2 py-0.5 rounded">
              {{ participationSummary.turnout }}%
            </span>
          </div>
          <!-- Progress bar -->
          <div class="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-2.5">
            <div
              class="h-full bg-emerald-500 rounded-full transition-all duration-700"
              :style="{ width: Math.min(participationSummary.turnout, 100) + '%' }"
            ></div>
          </div>
          <p class="text-[11px] text-slate-400 mt-1.5">
            {{ participationSummary.unvoted.toLocaleString() }} pemilih belum memberikan suara
          </p>
        </div>
      </div>

      <!-- 3. Paslon / Kandidat -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-purple-200 transition">
        <div class="flex items-center justify-between">
          <span class="font-mono text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Kandidat / Paslon</span>
          <div class="w-10 h-10 rounded-xl bg-purple-50 text-[#582be8] flex items-center justify-center">
            <i class="fa-solid fa-users text-[19px]" aria-hidden="true"></i>
          </div>
        </div>
        <div class="mt-3">
          <p class="text-2xl sm:text-3xl font-extrabold text-[#582be8]">
            {{ candidateStats.total }} <span class="text-xs font-normal text-slate-500">Kandidat Terdaftar</span>
          </p>
          <p class="text-xs text-slate-400 mt-1 flex items-center gap-1.5">
            <i class="fa-solid fa-circle-check text-[13px] text-[#582be8]" aria-hidden="true"></i>
            {{ candidateStats.verified }} Lolos Verifikasi KPU
          </p>
        </div>
      </div>

      <!-- 4. Kuorum & Integritas -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-purple-200 transition">
        <div class="flex items-center justify-between">
          <span class="font-mono text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Batas Kuorum &amp; Keamanan</span>
          <div class="w-10 h-10 rounded-xl bg-purple-50 text-[#582be8] flex items-center justify-center">
            <i class="fa-solid fa-shield-halved text-[19px]" aria-hidden="true"></i>
          </div>
        </div>
        <div class="mt-3">
          <div class="flex items-baseline justify-between">
            <p class="text-base font-extrabold text-slate-800">
              {{ currentElection.turnout >= currentElection.quorumPercentage ? 'Kuorum Tercapai' : 'Menuju Kuorum' }}
            </p>
            <span class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-purple-50 text-[#582be8]">
              Min. {{ currentElection.quorumPercentage }}%
            </span>
          </div>
          <p class="text-xs text-slate-400 mt-1 flex items-center gap-1.5">
            <i class="fa-solid fa-lock text-[13px] text-emerald-600" aria-hidden="true"></i>
            Koneksi Aman &amp; Tersegel
          </p>
        </div>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════
         SECTION NAVIGATION TABS
    ═══════════════════════════════════════════════════════════════════ -->
    <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-2">
      <nav class="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0" aria-label="Navigasi Pengelolaan Pemilihan">
        <button
          v-for="t in tabs"
          :key="t.key"
          @click="switchTab(t.key)"
          :class="[
            'inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition shrink-0 cursor-pointer',
            activeTab === t.key
              ? 'bg-[#582be8] text-white shadow-sm shadow-purple-600/20'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          ]"
        >
          <i :class="[t.icon, 'text-[15px]']" aria-hidden="true"></i>
          <span>{{ t.label }}</span>
          <span
            v-if="t.count !== undefined"
            :class="[
              'px-2 py-0.5 rounded-full text-[10px] font-bold font-mono',
              activeTab === t.key ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
            ]"
          >
            {{ t.count }}
          </span>
        </button>
      </nav>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════
         TAB 1: RINGKASAN (SUMMARY / OVERVIEW)
    ═══════════════════════════════════════════════════════════════════ -->
    <div v-if="activeTab === 'ringkasan'" class="grid grid-cols-1 xl:grid-cols-12 gap-6">
      <!-- Left Column (8 cols): Mandat, Quick Candidates, Timeline, Actions -->
      <div class="xl:col-span-8 flex flex-col gap-6">
        <!-- Mandat & Deskripsi Card -->
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div class="flex items-center justify-between pb-3 border-b border-slate-100">
            <div class="flex items-center gap-2">
              <i class="fa-regular fa-file-lines text-[#582be8] text-[17px]" aria-hidden="true"></i>
              <h3 class="text-base font-bold text-slate-900">Deskripsi &amp; Mandat Pemilihan</h3>
            </div>
            <span class="text-xs text-slate-400">SK KPU No. 04/SK-PMR/2025</span>
          </div>

          <p class="text-sm text-slate-600 leading-relaxed">
            {{ currentElection.description }}
          </p>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span class="text-[10px] font-mono uppercase text-slate-400 font-semibold">Struktur Organisasi</span>
              <p class="text-xs font-bold text-slate-800 mt-0.5">{{ currentElection.organization }}</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span class="text-[10px] font-mono uppercase text-slate-400 font-semibold">Tingkat Penyelenggaraan</span>
              <p class="text-xs font-bold text-slate-800 mt-0.5">{{ currentElection.level }}</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span class="text-[10px] font-mono uppercase text-slate-400 font-semibold">Periode Kepengurusan</span>
              <p class="text-xs font-bold text-slate-800 mt-0.5">Tahun Ajaran {{ currentElection.period }}</p>
            </div>
          </div>
        </div>

        <!-- Quick Candidates Overview -->
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div class="flex items-center justify-between pb-3 border-b border-slate-100">
            <div class="flex items-center gap-2">
              <i class="fa-solid fa-check-to-slot text-[#582be8] text-[17px]" aria-hidden="true"></i>
              <h3 class="text-base font-bold text-slate-900">Kandidat Terdaftar di Bilik Suara</h3>
            </div>
            <button
              @click="switchTab('kandidat')"
              class="text-xs font-semibold text-[#582be8] hover:underline inline-flex items-center gap-1"
            >
              Kelola &amp; Detail Paslon
              <i class="fa-solid fa-chevron-right text-[11px]" aria-hidden="true"></i>
            </button>
          </div>

          <div v-if="currentElectionCandidates.length > 0" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div
              v-for="c in currentElectionCandidates"
              :key="c.id"
              class="rounded-xl border border-slate-200 p-4 bg-slate-50/60 hover:bg-white hover:border-purple-200 hover:shadow-sm transition flex flex-col justify-between gap-3"
            >
              <div>
                <div class="flex items-center justify-between mb-2">
                  <span
                    class="w-8 h-8 rounded-lg text-white font-extrabold text-sm flex items-center justify-center shadow-sm"
                    :style="{ backgroundColor: c.color || '#582be8' }"
                  >
                    {{ c.ballotNumber }}
                  </span>
                  <span
                    :class="[
                      'text-[10px] font-semibold px-2 py-0.5 rounded-full',
                      c.status === 'Terverifikasi KPU' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                    ]"
                  >
                    {{ c.status }}
                  </span>
                </div>
                <h4 class="text-sm font-bold text-slate-900">{{ c.name }}</h4>
                <p class="text-xs text-slate-500 mt-1 line-clamp-1">{{ c.leadCandidate.name }}</p>
                <p v-if="c.viceCandidate" class="text-xs text-slate-500 line-clamp-1">&amp; {{ c.viceCandidate.name }}</p>
              </div>

              <div class="pt-2 border-t border-slate-200/70 text-[11px] italic text-[#582be8]">
                {{ c.tagline }}
              </div>
            </div>
          </div>

          <div v-else class="text-center py-8 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            <i class="fa-solid fa-users-slash text-slate-300 text-[30px]" aria-hidden="true"></i>
            <p class="text-xs font-semibold text-slate-600 mt-1">Belum ada paslon terdaftar dalam bilik</p>
            <p class="text-[11px] text-slate-400 max-w-sm mx-auto mt-0.5">
              Kelola paslon untuk menambahkan berkas calon pada pemilihan ini.
            </p>
          </div>
        </div>

        <!-- Tahapan Siklus Pemilihan Timeline -->
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div class="flex items-center justify-between pb-3 border-b border-slate-100">
            <div class="flex items-center gap-2">
              <i class="fa-solid fa-timeline text-[#582be8] text-[17px]" aria-hidden="true"></i>
              <h3 class="text-base font-bold text-slate-900">Tahapan &amp; Jadwal Pelaksanaan</h3>
            </div>
            <span class="font-mono text-[11px] text-purple-700 bg-purple-50 px-2 py-0.5 rounded">SOP KPU Kampus</span>
          </div>

          <div class="space-y-4 pt-2">
            <!-- Step 1 -->
            <div class="flex items-start gap-3">
              <div class="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5">
                <i class="fa-solid fa-check text-[11px]" aria-hidden="true"></i>
              </div>
              <div class="flex-1">
                <div class="flex items-center justify-between text-xs">
                  <strong class="text-slate-800">1. Pendaftaran &amp; Verifikasi Berkas Paslon</strong>
                  <span class="text-emerald-700 font-semibold">Selesai (100%)</span>
                </div>
                <p class="text-[11px] text-slate-400 mt-0.5">Pemeriksaan IPK, SKCK, dan kelengkapan visi misi.</p>
              </div>
            </div>

            <!-- Step 2 -->
            <div class="flex items-start gap-3">
              <div class="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5">
                <i class="fa-solid fa-check text-[11px]" aria-hidden="true"></i>
              </div>
              <div class="flex-1">
                <div class="flex items-center justify-between text-xs">
                  <strong class="text-slate-800">2. Pengundian Nomor Urut &amp; Masa Kampanye</strong>
                  <span class="text-emerald-700 font-semibold">Selesai</span>
                </div>
                <p class="text-[11px] text-slate-400 mt-0.5">Debat kandidat terbuka di Auditorium Utama Kampus.</p>
              </div>
            </div>

            <!-- Step 3 (Active) -->
            <div class="flex items-start gap-3">
              <div class="w-6 h-6 rounded-full bg-[#582be8] text-white flex items-center justify-center shrink-0 mt-0.5 shadow-sm shadow-purple-600/30">
                <i class="fa-solid fa-circle-dot text-[11px]" aria-hidden="true"></i>
              </div>
              <div class="flex-1">
                <div class="flex items-center justify-between text-xs">
                  <strong class="text-[#582be8]">3. Pemungutan Suara Digital (E-Voting)</strong>
                  <span class="text-[#582be8] font-bold">Sedang Berlangsung</span>
                </div>
                <p class="text-[11px] text-slate-500 mt-0.5">26 - 28 Februari 2025. Bilik digital aktif 24 jam dengan sistem autentikasi NIM.</p>
              </div>
            </div>

            <!-- Step 4 -->
            <div class="flex items-start gap-3">
              <div class="w-6 h-6 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center shrink-0 mt-0.5">
                <i class="fa-solid fa-lock text-[11px]" aria-hidden="true"></i>
              </div>
              <div class="flex-1">
                <div class="flex items-center justify-between text-xs">
                  <strong class="text-slate-500">4. Pleno Rekapitulasi &amp; Berita Acara Resmi</strong>
                  <span class="text-slate-400 font-normal">Mendatang (1 Maret 2025)</span>
                </div>
                <p class="text-[11px] text-slate-400 mt-0.5">Penghitungan suara kriptografis &amp; penandatanganan saksi.</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Right Column (4 cols): Live Participation Meter, Activity Logs, Actions -->
      <div class="xl:col-span-4 flex flex-col gap-6">
        <!-- Live Turnout & Breakdown Card -->
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
          <div class="flex items-center justify-between pb-3 border-b border-slate-100">
            <div class="flex items-center gap-2">
              <i class="fa-solid fa-chart-pie text-[#582be8] text-[17px]" aria-hidden="true"></i>
              <h4 class="text-base font-bold text-slate-900">Statistik Partisipasi</h4>
            </div>
            <span class="text-[10px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded font-bold">LIVE</span>
          </div>

          <!-- Circular / Linear Meter Showcase -->
          <div class="space-y-3">
            <div class="flex justify-between items-baseline">
              <span class="text-xs text-slate-500">Persentase Masuk:</span>
              <span class="text-2xl font-black text-[#582be8] font-mono">{{ participationSummary.turnout }}%</span>
            </div>

            <div class="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
              <div
                class="h-full bg-gradient-to-r from-[#582be8] to-[#4319c9] rounded-full transition-all duration-700"
                :style="{ width: Math.min(participationSummary.turnout, 100) + '%' }"
              ></div>
            </div>

            <div class="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-2 text-xs">
              <div class="flex justify-between">
                <span class="text-slate-500">Total DPT Kuota:</span>
                <span class="font-bold text-slate-900">{{ participationSummary.total.toLocaleString() }}</span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-500">Suara Terverifikasi:</span>
                <span class="font-bold text-emerald-600">{{ participationSummary.voted.toLocaleString() }}</span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-500">Belum Menggunakan Hak:</span>
                <span class="font-bold text-amber-600">{{ participationSummary.unvoted.toLocaleString() }}</span>
              </div>
            </div>
          </div>

          <!-- Quick Navigation Actions -->
          <div class="pt-3 border-t border-slate-100 flex flex-col gap-2">
            <button
              @click="switchTab('monitoring')"
              class="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-sm transition"
            >
              <i class="fa-solid fa-chart-column text-[14px]" aria-hidden="true"></i>
              Pantau Grafik &amp; Quorum Suara
            </button>
            <button
              @click="switchTab('pemilih')"
              class="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition"
            >
              <i class="fa-solid fa-user-check text-[14px]" aria-hidden="true"></i>
              Lihat Daftar Pemilih Terdaftar
            </button>
          </div>
        </div>

        <!-- Log Aktivitas Operasional -->
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div class="flex items-center justify-between pb-3 border-b border-slate-100">
            <div class="flex items-center gap-2">
              <i class="fa-solid fa-clock-rotate-left text-[#582be8] text-[17px]" aria-hidden="true"></i>
              <h4 class="text-base font-bold text-slate-900">Aktivitas Sistem Terbaru</h4>
            </div>
            <span class="text-[10px] text-slate-400">Pemantauan Realtime</span>
          </div>

          <div class="space-y-3.5">
            <div v-for="log in auditLogs" :key="log.id" class="text-xs space-y-1">
              <div class="flex items-center justify-between">
                <span class="font-bold text-slate-800">{{ log.title }}</span>
                <span class="font-mono text-[10px] text-slate-400">{{ log.time }}</span>
              </div>
              <p class="text-slate-500 text-[11px] leading-relaxed">{{ log.desc }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════
         TAB 2: KANDIDAT (CANDIDATES & PASLON)
    ═══════════════════════════════════════════════════════════════════ -->
    <div v-else-if="activeTab === 'kandidat'" class="space-y-6">
      <!-- Notice & Action Header -->
      <div class="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div class="flex items-center gap-2">
            <span class="rounded-full bg-purple-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#582be8]">
              AGENDA: #{{ currentElection.id }}
            </span>
            <span class="text-xs text-slate-400">•</span>
            <span class="text-xs text-slate-500 font-medium">{{ currentElection.position }}</span>
          </div>
          <h3 class="text-lg font-bold text-slate-900 mt-1">Kandidat &amp; Pasangan Calon Resmi</h3>
          <p class="text-xs text-slate-500 mt-0.5">
            Kelola data calon, penetapan nomor urut unik, verifikasi berkas, dan penetapan status kelayakan masuk ke bilik suara digital.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2.5 shrink-0">
          <NuxtLink
            to="/admin/candidates"
            class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 shadow-sm transition"
          >
            <i class="fa-solid fa-arrow-up-right-from-square text-[13px] text-slate-500" aria-hidden="true"></i>
            Rekap Berkas Panitia
          </NuxtLink>

          <button
            type="button"
            @click="openSelectCandidateModal"
            class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-md shadow-purple-600/25 transition cursor-pointer"
          >
            <i class="fa-solid fa-user-check text-[14px]" aria-hidden="true"></i>
            + Pilih Kandidat dari Master
          </button>
        </div>
      </div>

      <!-- Quick Metrics Strip Tab Kandidat -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div class="flex items-center justify-between text-slate-400">
            <span class="text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-500">Total Terdaftar</span>
            <i class="fa-solid fa-users text-[16px] text-[#582be8]" aria-hidden="true"></i>
          </div>
          <p class="text-2xl font-extrabold text-slate-900 mt-2">{{ candidateStats.total }}</p>
          <p class="text-[11px] text-slate-400 mt-0.5">Calon / Paslon di pemilihan ini</p>
        </div>

        <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div class="flex items-center justify-between text-slate-400">
            <span class="text-[10px] font-mono font-semibold uppercase tracking-wider text-emerald-600">Siap di Bilik Suara</span>
            <i class="fa-solid fa-check-to-slot text-[16px] text-emerald-600" aria-hidden="true"></i>
          </div>
          <p class="text-2xl font-extrabold text-emerald-600 mt-2">{{ candidateStats.inBallot }}</p>
          <p class="text-[11px] text-slate-400 mt-0.5">Lolos verifikasi Panitia (Sah)</p>
        </div>

        <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div class="flex items-center justify-between text-slate-400">
            <span class="text-[10px] font-mono font-semibold uppercase tracking-wider text-amber-600">Menunggu / Revisi</span>
            <i class="fa-solid fa-hourglass-half text-[16px] text-amber-600" aria-hidden="true"></i>
          </div>
          <p class="text-2xl font-extrabold text-amber-600 mt-2">{{ candidateStats.pending }}</p>
          <p class="text-[11px] text-slate-400 mt-0.5">Perlu tindak lanjut berkas</p>
        </div>

        <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div class="flex items-center justify-between text-slate-400">
            <span class="text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-500">Ditolak</span>
            <i class="fa-solid fa-ban text-[16px] text-slate-400" aria-hidden="true"></i>
          </div>
          <p class="text-2xl font-extrabold text-slate-500 mt-2">{{ candidateStats.rejected }}</p>
          <p class="text-[11px] text-slate-400 mt-0.5">Tidak memenuhi syarat Panitia</p>
        </div>
      </div>

      <!-- Loading State -->
      <div v-if="participationsLoading" class="p-10 rounded-2xl border border-purple-100 bg-white text-center space-y-3 shadow-sm">
        <div class="w-12 h-12 rounded-2xl bg-purple-50 text-[#582be8] flex items-center justify-center mx-auto">
          <i class="fa-solid fa-arrows-rotate text-[22px] animate-spin" aria-hidden="true"></i>
        </div>
        <h4 class="text-sm font-bold text-slate-800">Menghubungkan ke Cloud Firestore...</h4>
        <p class="text-xs text-slate-400">Memuat daftar partisipasi kandidat untuk agenda pemilihan ini.</p>
      </div>

      <!-- Error State -->
      <div v-else-if="participationsError" class="p-6 rounded-2xl border border-red-200 bg-red-50 text-center space-y-2 shadow-sm">
        <div class="w-10 h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
          <i class="fa-solid fa-circle-exclamation text-[18px]" aria-hidden="true"></i>
        </div>
        <h4 class="text-sm font-bold text-red-900">Gagal Memuat Partisipasi Kandidat</h4>
        <p class="text-xs text-red-700">{{ participationsError }}</p>
      </div>

      <!-- Candidate Cards Grid -->
      <div v-else-if="currentElectionCandidates.length > 0" class="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
        <div
          v-for="c in currentElectionCandidates"
          :key="c.id"
          class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col justify-between hover:border-purple-200 hover:shadow-md transition"
        >
          <div class="p-4 sm:p-5 space-y-3.5">
            <!-- Header: Number, Type, Name & Status Badges -->
            <div class="space-y-2.5">
              <div class="flex items-start gap-3">
                <span
                  class="w-11 h-11 rounded-2xl text-white text-lg font-extrabold flex items-center justify-center shadow-md shrink-0"
                  :style="{ backgroundColor: c.color || '#582be8' }"
                >
                  {{ c.ballotNumber }}
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span class="font-mono text-[10px] uppercase font-bold text-slate-400 shrink-0">Nomor Urut</span>
                    <span class="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-slate-100 text-slate-600 whitespace-nowrap shrink-0">
                      {{ c.type === 'pair' ? 'Pasangan Calon' : 'Kandidat Tunggal' }}
                    </span>
                  </div>
                  <h4 class="text-base font-bold text-slate-900 mt-1 break-words leading-snug">{{ c.name }}</h4>
                </div>
              </div>

              <!-- Status Badges -->
              <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                <span
                  :class="[
                    'px-2 py-0.5 text-[11px] font-semibold rounded-full whitespace-nowrap shrink-0',
                    c.status === 'Terverifikasi KPU' ? 'bg-emerald-100 text-emerald-800' :
                    c.status === 'Ditolak' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'
                  ]"
                >
                  {{ c.status === 'Terverifikasi KPU' ? 'Terverifikasi Panitia' : c.status }}
                </span>
                <span
                  :class="[
                    'px-2 py-0.5 text-[11px] font-semibold rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0',
                    c.isInBallot ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500'
                  ]"
                >
                  <i :class="[c.isInBallot ? 'fa-solid fa-check' : 'fa-solid fa-xmark', 'text-[11px]']" aria-hidden="true"></i>
                  {{ c.isInBallot ? 'Siap di Bilik' : 'Belum di Bilik' }}
                </span>
              </div>
            </div>

            <!-- Tagline -->
            <div class="p-3 rounded-xl bg-purple-50 text-xs text-[#582be8] font-semibold italic text-center border border-purple-100">
              {{ c.tagline || '“Maju Bersama, Berintegritas Nyata”' }}
            </div>

            <!-- Members Information -->
            <div class="space-y-2 text-xs">
              <!-- Calon Ketua / Calon Utama -->
              <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <div class="flex items-center justify-between">
                  <span class="font-mono text-[10px] text-[#582be8] font-bold uppercase">
                    {{ c.type === 'pair' ? 'Calon Ketua' : 'Kandidat Utama' }}
                  </span>
                  <span v-if="c.leadCandidate.gpa" class="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                    IPK {{ c.leadCandidate.gpa.toFixed(2) }}
                  </span>
                </div>
                <p class="font-bold text-slate-900 mt-1">{{ c.leadCandidate.name }}</p>
                <p class="text-slate-500 text-[11px] mt-0.5">
                  NIM {{ c.leadCandidate.nim }} • {{ c.leadCandidate.major }} ({{ c.leadCandidate.faculty }})
                </p>
              </div>

              <!-- Calon Wakil (hanya jika pair) -->
              <div v-if="c.type === 'pair' && c.viceCandidate" class="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <div class="flex items-center justify-between">
                  <span class="font-mono text-[10px] text-[#582be8] font-bold uppercase">Calon Wakil Ketua</span>
                  <span v-if="c.viceCandidate.gpa" class="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                    IPK {{ c.viceCandidate.gpa.toFixed(2) }}
                  </span>
                </div>
                <p class="font-bold text-slate-900 mt-1">{{ c.viceCandidate.name }}</p>
                <p class="text-slate-500 text-[11px] mt-0.5">
                  NIM {{ c.viceCandidate.nim }} • {{ c.viceCandidate.major }} ({{ c.viceCandidate.faculty }})
                </p>
              </div>
            </div>

            <!-- Pillars Snippet -->
            <div v-if="c.pillars && c.pillars.length > 0" class="space-y-1.5 pt-1">
              <span class="font-mono text-[10px] uppercase text-slate-400 font-bold">Pilar Program Kerja:</span>
              <ul class="space-y-1.5 text-xs text-slate-600">
                <li v-for="(p, idx) in c.pillars.slice(0, 3)" :key="idx" class="flex items-start gap-1.5">
                  <i class="fa-solid fa-circle-check text-emerald-600 text-[13px] shrink-0 mt-0.5" aria-hidden="true"></i>
                  <span class="break-words leading-relaxed min-w-0">{{ p }}</span>
                </li>
              </ul>
            </div>
          </div>

          <!-- Card Actions Footer -->
          <div class="p-3.5 sm:p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
            <span class="text-slate-500 font-mono text-[11px] truncate min-w-0 flex-1" :title="c.coalition">
              {{ c.coalition || 'Independen' }}
            </span>

            <div class="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                @click="openDetailCandidateModal(c)"
                class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition cursor-pointer"
                title="Lihat Detail Profil & Berkas"
              >
                <i class="fa-regular fa-eye text-[13px]" aria-hidden="true"></i>
                <span>Detail</span>
              </button>

              <button
                type="button"
                @click="openEditCandidateModal(c)"
                class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition cursor-pointer"
                title="Edit Data Calon"
              >
                <i class="fa-solid fa-pen-to-square text-[13px]" aria-hidden="true"></i>
                <span>Edit</span>
              </button>

              <button
                type="button"
                @click="promptDeleteCandidate(c)"
                class="inline-flex items-center justify-center p-1.5 rounded-lg text-red-600 hover:bg-red-50 hover:text-red-700 border border-transparent hover:border-red-200 transition cursor-pointer"
                title="Hapus Kandidat"
              >
                <i class="fa-solid fa-trash text-[14px]" aria-hidden="true"></i>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Empty State -->
      <div v-else class="p-10 rounded-2xl border border-dashed border-slate-300 bg-white text-center space-y-3">
        <div class="w-16 h-16 rounded-2xl bg-purple-50 text-[#582be8] flex items-center justify-center mx-auto">
          <i class="fa-solid fa-users-slash text-[30px]" aria-hidden="true"></i>
        </div>
        <h4 class="text-base font-bold text-slate-800">Belum Ada Calon Terdaftar</h4>
        <p class="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
          Belum ada pasangan calon atau kandidat independen yang ditetapkan pada agenda pemilihan <strong>#{{ currentElection.id }}</strong>. Daftarkan calon baru untuk memulai pengisian bilik suara.
        </p>
        <div class="flex items-center justify-center gap-3 mt-2">
          <button
            type="button"
            @click="openSelectCandidateModal"
            class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-md shadow-purple-600/25 transition cursor-pointer"
          >
            <i class="fa-solid fa-user-check text-[14px]" aria-hidden="true"></i>
            Pilih Kandidat dari Master
          </button>
          <NuxtLink
            to="/admin/candidates"
            class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition cursor-pointer"
          >
            <i class="fa-solid fa-arrow-up-right-from-square text-[14px]" aria-hidden="true"></i>
            Kelola Master Kandidat
          </NuxtLink>
        </div>
      </div>

      <!-- SOP & Regulasi Panitia Card -->
      <div class="p-6 rounded-2xl border border-purple-100 bg-purple-50/50 flex flex-col sm:flex-row items-start gap-4">
        <div class="w-10 h-10 rounded-xl bg-purple-100 text-[#582be8] flex items-center justify-center shrink-0">
          <i class="fa-solid fa-gavel text-[20px]" aria-hidden="true"></i>
        </div>
        <div class="space-y-1 text-xs flex-1">
          <h4 class="font-bold text-slate-900">Aturan Bisnis &amp; Regulasi Pengelolaan Paslon</h4>
          <p class="text-slate-600 leading-relaxed">
            Nomor urut bersifat unik khusus pada agenda pemilihan ini. Kandidat hanya berhak tampil di bilik suara digital pemilih jika telah berstatus <strong>Terverifikasi Panitia</strong>. Penghapusan calon dilarang keras apabila pemilihan sedang/telah berjalan atau telah mengantongi suara tercatat demi menjaga integritas data audit.
          </p>
        </div>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════
         TAB 3: PEMILIH (VOTERS & DPT)
    ═══════════════════════════════════════════════════════════════════ -->
    <div v-else-if="activeTab === 'pemilih'" class="space-y-6">
      <!-- Subheader & Quick Action Bar -->
      <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div class="space-y-1">
          <div class="flex items-center gap-2">
            <span class="rounded-full bg-purple-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide text-[#582be8]">
              PENETAPAN DPT ELEKSI: #{{ currentElection.id }}
            </span>
            <span class="text-xs text-slate-400">•</span>
            <span class="text-xs text-slate-500 font-medium">Bilik Suara Independen</span>
          </div>
          <h3 class="text-lg font-bold text-slate-900">
            Daftar Pemilih Tetap (DPT) Pemilihan
          </h3>
          <p class="text-xs text-slate-500 leading-relaxed max-w-2xl">
            Kelola daftar mahasiswa yang secara sah memiliki hak suara pada <strong>{{ currentElection.name }}</strong>. Satu mahasiswa dapat memiliki hak suara di beberapa pemilihan secara independen.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            @click="loadElectionDptData(currentElection.id, true)"
            :disabled="dptLoading"
            title="Muat ulang data DPT dari Cloud Firestore"
            class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 shadow-sm transition disabled:opacity-50 cursor-pointer"
          >
            <i :class="['fa-solid fa-arrows-rotate text-[14px] text-slate-500', { 'animate-spin': dptLoading }]" aria-hidden="true"></i>
            Segarkan Data
          </button>

          <NuxtLink
            to="/admin/voter-list"
            class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 shadow-sm transition"
          >
            <i class="fa-solid fa-database text-[14px] text-slate-500" aria-hidden="true"></i>
            Master Data Mahasiswa
          </NuxtLink>

          <button
            type="button"
            @click="openAddVotersModal"
            class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-md shadow-purple-600/25 transition cursor-pointer"
          >
            <i class="fa-solid fa-user-plus text-[14px]" aria-hidden="true"></i>
            + Tambah Pemilih ke DPT
          </button>
        </div>
      </div>

      <!-- DPT Error Alert -->
      <div v-if="dptError" class="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-3">
        <i class="fa-solid fa-circle-exclamation text-rose-600 text-[18px] shrink-0 mt-0.5" aria-hidden="true"></i>
        <div class="flex-1">
          <p class="text-xs font-bold text-rose-800">Gagal Memuat DPT dari Cloud Firestore</p>
          <p class="text-[11px] text-rose-600 mt-0.5">{{ dptError }}</p>
        </div>
        <button
          type="button"
          @click="loadElectionDptData(currentElection.id, true)"
          class="px-3 py-1.5 bg-white border border-rose-200 text-rose-700 hover:bg-rose-100 rounded-xl text-xs font-semibold shrink-0 cursor-pointer transition shadow-sm"
        >
          Coba Lagi
        </button>
      </div>

      <!-- 4 Mini DPT Statistics Cards -->
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
          <div class="flex items-center justify-between">
            <span class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">Total DPT Terdaftar</span>
            <div class="w-8 h-8 rounded-lg bg-purple-50 text-[#582be8] flex items-center justify-center">
              <i class="fa-solid fa-user-check text-[15px]" aria-hidden="true"></i>
            </div>
          </div>
          <div class="mt-2 flex items-baseline gap-2">
            <span class="text-2xl font-extrabold text-slate-900">{{ dptStats.total }}</span>
            <span class="text-xs text-slate-500">Mahasiswa</span>
          </div>
          <p class="text-[11px] text-slate-400 mt-1">Ditetapkan sah masuk DPT</p>
        </div>

        <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
          <div class="flex items-center justify-between">
            <span class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">Sudah Memilih</span>
            <div class="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <i class="fa-solid fa-circle-check text-[15px]" aria-hidden="true"></i>
            </div>
          </div>
          <div class="mt-2 flex items-baseline gap-2">
            <span class="text-2xl font-extrabold text-emerald-600">{{ dptStats.voted }}</span>
            <span class="text-xs text-emerald-700">Suara Masuk</span>
          </div>
          <p class="text-[11px] text-slate-400 mt-1">Telah menggunakan hak suara</p>
        </div>

        <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
          <div class="flex items-center justify-between">
            <span class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">Belum Memilih</span>
            <div class="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <i class="fa-solid fa-hourglass-half text-[15px]" aria-hidden="true"></i>
            </div>
          </div>
          <div class="mt-2 flex items-baseline gap-2">
            <span class="text-2xl font-extrabold text-amber-600">{{ dptStats.unvoted }}</span>
            <span class="text-xs text-amber-700">Belum Memberikan Suara</span>
          </div>
          <p class="text-[11px] text-slate-400 mt-1">Menunggu akses bilik suara</p>
        </div>

        <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
          <div class="flex items-center justify-between">
            <span class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">Tingkat Turnout</span>
            <div class="w-8 h-8 rounded-lg bg-purple-50 text-[#582be8] flex items-center justify-center">
              <i class="fa-solid fa-chart-pie text-[15px]" aria-hidden="true"></i>
            </div>
          </div>
          <div class="mt-2 flex items-baseline gap-2">
            <span class="text-2xl font-extrabold text-[#582be8] font-mono">{{ dptStats.turnout }}%</span>
            <span class="text-xs text-slate-500">Partisipasi</span>
          </div>
          <div class="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1.5">
            <div class="h-full bg-[#582be8] rounded-full" :style="{ width: dptStats.turnout + '%' }"></div>
          </div>
        </div>
      </div>

      <!-- Search & Filters Strip -->
      <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div class="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div class="relative flex-1">
            <i class="fa-solid fa-magnifying-glass text-[14px] text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true"></i>
            <input
              v-model="dptSearchQuery"
              type="text"
              placeholder="Cari pemilih di DPT via NIM, nama, atau email..."
              class="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#582be8] focus:bg-white transition"
            />
          </div>

          <select
            v-model="dptStatusFilter"
            class="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 focus:outline-none focus:border-[#582be8] cursor-pointer"
          >
            <option value="Semua">Semua Status Voting</option>
            <option value="Sudah Memilih">Sudah Memilih</option>
            <option value="Belum Memilih">Belum Memilih</option>
          </select>

          <select
            v-model="dptFacultyFilter"
            class="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 focus:outline-none focus:border-[#582be8] cursor-pointer"
          >
            <option value="Semua">Semua Fakultas</option>
            <option value="FT">Teknik (FT)</option>
            <option value="FASILKOM">Ilmu Komputer (Fasilkom)</option>
            <option value="FEB">Ekonomi &amp; Bisnis (FEB)</option>
            <option value="FH">Hukum (FH)</option>
            <option value="FPSI">Psikologi (FPsi)</option>
            <option value="FK">Kedokteran (FK)</option>
          </select>
        </div>

        <button
          type="button"
          @click="dptSearchQuery = ''; dptFacultyFilter = 'Semua'; dptStatusFilter = 'Semua'"
          title="Reset Filter DPT"
          class="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-800 transition shadow-sm cursor-pointer self-start sm:self-auto"
        >
          <i class="fa-solid fa-filter-circle-xmark text-[15px]" aria-hidden="true"></i>
        </button>
      </div>

      <!-- Voters Table for this Election -->
      <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div class="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 class="text-sm font-bold text-slate-900">Mahasiswa Terdaftar di Bilik Pemilihan</h4>
            <p class="text-xs text-slate-400 mt-0.5">
              Menampilkan {{ filteredElectionVoters.length }} dari total {{ currentElectionVoters.length }} pemilih terdaftar
            </p>
          </div>
          <span class="font-mono text-xs font-bold text-[#582be8] bg-purple-50 px-2.5 py-1 rounded-lg self-start sm:self-auto">
            {{ dptStats.voted }} / {{ dptStats.total }} Suara Masuk
          </span>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead class="bg-slate-50/80 text-slate-500 font-mono text-[10px] uppercase border-b border-slate-200">
              <tr>
                <th class="w-10 px-4 py-3.5 text-center">
                  <input
                    type="checkbox"
                    :checked="isAllDptSelected"
                    @change="toggleSelectAllDpt"
                    class="h-4 w-4 rounded border-slate-300 text-[#582be8] focus:ring-[#582be8]/20 cursor-pointer"
                  />
                </th>
                <th class="px-5 py-3.5">Identitas Mahasiswa</th>
                <th class="px-5 py-3.5">Fakultas &amp; Program Studi</th>
                <th class="px-5 py-3.5">Angkatan / Sem</th>
                <th class="px-5 py-3.5">Status Hak Suara (Agenda Ini)</th>
                <th class="px-5 py-3.5">Kesiapan Akses</th>
                <th class="px-5 py-3.5 text-right">Waktu Memilih</th>
                <th class="px-5 py-3.5 text-center min-w-[170px]">Aksi</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr
                v-for="v in filteredElectionVoters"
                :key="v.dptId"
                class="hover:bg-slate-50/80 transition"
              >
                <!-- Checkbox -->
                <td class="px-4 py-3.5 text-center">
                  <input
                    type="checkbox"
                    :value="v.dptId"
                    v-model="selectedDptIds"
                    class="h-4 w-4 rounded border-slate-300 text-[#582be8] focus:ring-[#582be8]/20 cursor-pointer"
                  />
                </td>

                <!-- Identitas -->
                <td class="px-5 py-3.5">
                  <div class="flex items-center gap-3">
                    <div :class="['w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs', v.avatarColor]">
                      {{ v.initials }}
                    </div>
                    <div>
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <p class="font-bold text-slate-900">{{ v.name }}</p>
                        <span
                          v-if="v.isOrphaned"
                          class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800"
                          title="Data relasi mahasiswa belum ditemukan di koleksi master_students"
                        >
                          Perlu Sinkronisasi
                        </span>
                      </div>
                      <p class="font-mono text-[11px] text-[#582be8] font-semibold">NIM {{ v.nim }}</p>
                      <p class="text-[11px] text-slate-400 flex items-center gap-1.5 flex-wrap">
                        <span>{{ v.email }}</span>
                        <span v-if="v.phone" class="font-mono text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded text-[10px] font-medium" :title="`No. WA: ${v.phone}`">
                          {{ v.phone }}
                        </span>
                      </p>
                    </div>
                  </div>
                </td>

                <!-- Fakultas & Prodi -->
                <td class="px-5 py-3.5">
                  <p class="text-slate-800 font-medium">{{ v.faculty }}</p>
                  <p class="text-slate-400 text-[11px]">{{ v.major }}</p>
                </td>

                <!-- Angkatan / Sem -->
                <td class="px-5 py-3.5">
                  <span class="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600 font-medium">
                    {{ v.academicYear }} / Sem {{ v.semester }}
                  </span>
                </td>

                <!-- Status Hak Suara (Election Specific) -->
                <td class="px-5 py-3.5">
                  <span
                    :class="[
                      'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold',
                      v.hasVoted ? 'bg-purple-100 text-[#582be8]' : 'bg-amber-100 text-amber-800'
                    ]"
                  >
                    <i :class="[v.hasVoted ? 'fa-solid fa-check-to-slot' : 'fa-solid fa-hourglass-half', 'text-[12px]']" aria-hidden="true"></i>
                    {{ v.hasVoted ? 'Sudah Memilih' : 'Belum Memilih' }}
                  </span>
                </td>

                <!-- Status Akses Pemilih (NIM & Password 6 Digit) -->
                <td class="px-5 py-3.5">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span
                      :class="[
                        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold',
                        v.hasPassword ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      ]"
                    >
                      <span :class="['w-1.5 h-1.5 rounded-full', v.hasPassword ? 'bg-emerald-500' : 'bg-amber-500']"></span>
                      {{ v.hasPassword ? 'Password Siap' : 'Belum Diatur' }}
                    </span>
                    <button
                      v-if="!v.hasPassword && !v.isOrphaned"
                      type="button"
                      :disabled="generatingPasswordNim === v.nim"
                      @click="handleGenerateVoterPassword(v)"
                      title="Buat password 6 digit acak untuk mahasiswa ini"
                      class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-purple-50 text-[#582be8] hover:bg-purple-100 border border-purple-200 transition cursor-pointer disabled:opacity-50"
                    >
                      <i :class="[generatingPasswordNim === v.nim ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-shuffle', 'text-[10px]']" aria-hidden="true"></i>
                      Acak
                    </button>
                  </div>
                </td>

                <!-- Waktu Memilih -->
                <td class="px-5 py-3.5 text-right font-mono text-[11px] text-slate-500">
                  {{ v.votedAt || '-' }}
                </td>

                <!-- Aksi: Hubungi WA & Cabut Hak Suara -->
                <td class="px-5 py-3.5 text-center">
                  <div class="flex items-center justify-center gap-1.5">
                    <!-- Khusus Pemilih yang Belum Memilih (hasVoted === false) -->
                    <template v-if="!v.hasVoted">
                      <!-- 1. Jika No. WA Tersedia -->
                      <a
                        v-if="v.phone && getNormalizedVoterPhone(v.phone).length >= 8"
                        :href="getWhatsAppReminderUrl(v)"
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Kirim pesan pengingat ke WhatsApp pemilih"
                        class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold shadow-sm shadow-emerald-600/20 transition cursor-pointer"
                      >
                        <i class="fa-regular fa-comment-dots text-[12px]" aria-hidden="true"></i>
                        Hubungi WA
                      </a>

                      <!-- 2. Jika No. WA Kosong (Tampilkan Disabled + Fallback Email jika ada) -->
                      <template v-else>
                        <button
                          type="button"
                          disabled
                          title="Nomor WA belum diisi"
                          class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-400 border border-slate-200 text-[11px] font-semibold cursor-not-allowed opacity-60"
                        >
                          <i class="fa-regular fa-comment-dots text-[12px]" aria-hidden="true"></i>
                          Hubungi WA
                        </button>
                        <a
                          v-if="v.email"
                          :href="getEmailReminderUrl(v)"
                          title="Nomor WA belum diisi • Hubungi via Email"
                          class="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                        >
                          <i class="fa-regular fa-envelope text-[14px]" aria-hidden="true"></i>
                        </a>
                      </template>

                      <!-- Tombol Cabut Hak Suara -->
                      <button
                        type="button"
                        @click="promptRemoveVoter(v)"
                        title="Cabut Hak Suara dari Pemilihan Ini"
                        class="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                      >
                        <i class="fa-solid fa-user-minus text-[15px]" aria-hidden="true"></i>
                      </button>
                    </template>

                    <!-- Khusus Pemilih yang Sudah Memilih -->
                    <span
                      v-else
                      title="Hak suara telah digunakan di bilik (tidak dapat dicabut sesuai audit suara)"
                      class="p-1.5 text-slate-300 cursor-not-allowed inline-flex items-center gap-1 text-[11px]"
                    >
                      <i class="fa-solid fa-lock text-[13px]" aria-hidden="true"></i>
                      <span class="text-[10px] font-mono text-slate-400">Tercoblos</span>
                    </span>
                  </div>
                </td>
              </tr>

              <!-- Loading State -->
              <tr v-if="dptLoading && currentElectionVoters.length === 0">
                <td colspan="8" class="text-center py-12 text-slate-500">
                  <div class="inline-flex items-center gap-2.5 text-xs font-semibold text-[#582be8]">
                    <i class="fa-solid fa-spinner animate-spin text-[16px]" aria-hidden="true"></i>
                    Memuat data DPT dari Cloud Firestore...
                  </div>
                </td>
              </tr>

              <!-- Empty State -->
              <tr v-if="!dptLoading && filteredElectionVoters.length === 0">
                <td colspan="8" class="text-center py-12 text-slate-500">
                  <i class="fa-solid fa-users-slash text-[30px] text-slate-300" aria-hidden="true"></i>
                  <p class="text-xs font-semibold text-slate-700 mt-2">Tidak ada pemilih yang sesuai dengan kriteria filter.</p>
                  <p class="text-[11px] text-slate-400 mt-0.5">
                    Gunakan tombol <strong>+ Tambah Pemilih ke DPT</strong> di atas untuk menetapkan hak suara mahasiswa.
                  </p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Information & Policy Card -->
      <div class="p-5 rounded-2xl border border-dashed border-slate-300 bg-white space-y-2">
        <div class="flex items-center gap-2 text-xs font-bold text-slate-800">
          <i class="fa-solid fa-circle-info text-[#582be8] text-[15px]" aria-hidden="true"></i>
          Prinsip Penetapan DPT per Pemilihan
        </div>
        <p class="text-[11px] text-slate-500 leading-relaxed">
          Mahasiswa yang tercantum dalam tabel di atas hanya memiliki hak suara pada agenda <strong>#{{ currentElection.id }}</strong>. Penetapan atau pencabutan hak suara di pemilihan ini tidak mempengaruhi partisipasi mahasiswa pada pemilihan lain. Mahasiswa yang sudah menggunakan hak suaranya tidak dapat dihapus demi menjamin integritas audit bilik digital.
        </p>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════
         TAB 4: MONITORING SUARA (PIE PARTISIPASI, LIVE COUNT, & DPT VOTED)
    ═══════════════════════════════════════════════════════════════════ -->
    <div v-else-if="activeTab === 'monitoring'" class="space-y-6">
      <!-- Live Monitoring Banner -->
      <div class="bg-gradient-to-r from-slate-900 to-slate-800 rounded-2xl text-white p-6 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div class="space-y-1.5">
          <div class="flex flex-wrap items-center gap-2.5">
            <span class="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
            <span class="font-mono text-xs uppercase tracking-wider text-emerald-400 font-bold">Live Bilik Suara Aktif</span>
            <span class="font-mono text-[10px] px-2 py-0.5 rounded bg-white/10 text-slate-200 border border-white/10">
              Update: {{ monitoringLastUpdated }}
            </span>
          </div>
          <h3 class="text-xl font-bold">Monitoring Partisipasi &amp; Hitung Cepat Suara</h3>
          <p class="text-xs text-slate-300 max-w-2xl leading-relaxed">
            Pantau rasio partisipasi pemilih, perolehan suara paslon secara real-time, serta daftar kehadiran pemilih dari DPT tanpa mengaitkan identitas ke isi surat suara.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            :disabled="isMonitoringRefreshing"
            @click="refreshMonitoringData"
            class="inline-flex items-center gap-2 px-3.5 py-2.5 bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-semibold rounded-xl transition cursor-pointer disabled:opacity-60"
          >
            <i :class="['fa-solid fa-arrows-rotate text-[15px]', isMonitoringRefreshing ? 'animate-spin' : '']" aria-hidden="true"></i>
            <span>{{ isMonitoringRefreshing ? 'Menyinkronkan...' : 'Refresh' }}</span>
          </button>
          <NuxtLink
            to="/admin/audit"
            class="inline-flex items-center gap-2 px-4 py-2.5 bg-[#582be8] hover:bg-[#471ec7] text-white text-xs font-semibold rounded-xl shadow-md shadow-purple-600/30 transition"
          >
            <i class="fa-solid fa-circle-check text-[15px]" aria-hidden="true"></i>
            Buka Audit &amp; Rekapitulasi
          </NuxtLink>
        </div>
      </div>

      <!-- BLOK 1: Pie / Donut Chart Partisipasi Pemilih (SVG Inline) -->
      <section class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h4 class="text-base font-bold text-slate-900">Diagram Partisipasi Pemilih</h4>
            <p class="text-xs text-slate-500 mt-0.5">
              Rasio keikutsertaan pemilih berdasarkan Daftar Pemilih Tetap (DPT) agenda ini.
            </p>
          </div>
          <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-50 text-[#582be8] border border-purple-100 font-mono text-[11px] font-semibold self-start sm:self-auto">
            Total = Sudah Pilih + Belum Pilih
          </span>
        </div>

        <div class="mt-6 flex flex-col md:flex-row items-center gap-8">
          <!-- Donut Chart Inline SVG -->
          <div class="relative w-44 h-44 sm:w-48 sm:h-48 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 180 180" class="w-full h-full" role="img" aria-label="Diagram Pie Partisipasi Pemilih">
              <!-- Track / Belum Pilih / Kosong -->
              <circle
                cx="90"
                cy="90"
                :r="DONUT_RADIUS"
                fill="none"
                :stroke="participationSummary.total === 0 ? '#f1f5f9' : '#e2e8f0'"
                stroke-width="22"
              />
              <!-- Segmen Sudah Pilih -->
              <circle
                v-if="participationSummary.total > 0 && participationSummary.voted > 0"
                cx="90"
                cy="90"
                :r="DONUT_RADIUS"
                fill="none"
                stroke="#10b981"
                stroke-width="22"
                :stroke-dasharray="donutVotedStrokeDasharray"
                stroke-linecap="butt"
                transform="rotate(-90 90 90)"
                class="transition-all duration-700"
              />
            </svg>

            <!-- Label Tengah Donut -->
            <div class="absolute inset-0 flex flex-col items-center justify-center text-center px-5 pointer-events-none">
              <span class="text-2xl sm:text-3xl font-black text-slate-900 font-mono leading-none">
                {{ participationSummary.total > 0 ? `${participationSummary.turnoutText}%` : '0%' }}
              </span>
              <span class="text-[11px] font-semibold text-slate-500 mt-1.5">
                {{ participationSummary.total > 0 ? `${participationSummary.voted} / ${participationSummary.total} Pemilih` : 'Belum ada DPT' }}
              </span>
            </div>
          </div>

          <!-- Legenda & Rincian -->
          <div class="flex-1 w-full space-y-3">
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div class="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
                <div class="flex items-center gap-2 text-xs font-semibold text-emerald-900">
                  <span class="w-3 h-3 rounded-full bg-[#10b981] shrink-0"></span>
                  <span>Sudah Pilih</span>
                </div>
                <p class="mt-2 text-xl font-extrabold text-emerald-700 font-mono">
                  {{ participationSummary.voted.toLocaleString('id-ID') }}
                  <span class="text-xs font-semibold text-emerald-600">pemilih</span>
                </p>
                <p class="text-[11px] font-mono font-semibold text-emerald-700/80 mt-0.5">
                  ({{ participationSummary.turnoutText }}%)
                </p>
              </div>

              <div class="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div class="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <span class="w-3 h-3 rounded-full bg-[#e2e8f0] border border-slate-300 shrink-0"></span>
                  <span>Belum Pilih</span>
                </div>
                <p class="mt-2 text-xl font-extrabold text-slate-800 font-mono">
                  {{ participationSummary.unvoted.toLocaleString('id-ID') }}
                  <span class="text-xs font-semibold text-slate-500">pemilih</span>
                </p>
                <p class="text-[11px] font-mono font-semibold text-slate-500 mt-0.5">
                  ({{ participationSummary.unvotedPctText }}%)
                </p>
              </div>

              <div class="p-4 rounded-xl bg-purple-50/70 border border-purple-200/80">
                <div class="flex items-center gap-2 text-xs font-semibold text-[#582be8]">
                  <span class="w-3 h-3 rounded-full bg-[#582be8] shrink-0"></span>
                  <span>Total DPT</span>
                </div>
                <p class="mt-2 text-xl font-extrabold text-[#582be8] font-mono">
                  {{ participationSummary.total.toLocaleString('id-ID') }}
                  <span class="text-xs font-semibold text-purple-700">pemilih</span>
                </p>
                <p class="text-[11px] font-mono text-purple-700/80 mt-0.5">
                  (= Sudah + Belum)
                </p>
              </div>
            </div>

            <!-- Ringkasan Keamanan Kriptografi -->
            <div class="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
              <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium">
                <i class="fa-solid fa-lock text-[12px] text-[#582be8]" aria-hidden="true"></i>
                Koneksi Aman &amp; Terverifikasi
              </span>
              <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-medium">
                <i class="fa-solid fa-shield-halved text-[12px] text-emerald-600" aria-hidden="true"></i>
                Pilihan Kandidat Terpisah dari Identitas Pemilih
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- BLOK 2: Hitung Cepat (Live Count) Perolehan Suara Real-Time -->
      <section class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <div class="flex flex-wrap items-center gap-2.5">
              <span class="relative flex h-3 w-3 shrink-0">
                <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
                <span class="relative inline-flex h-3 w-3 rounded-full bg-emerald-500"></span>
              </span>
              <h4 class="text-base sm:text-lg font-bold text-slate-900">
                Hitung Cepat (Live Count) Perolehan Suara Real-Time
              </h4>
              <span class="font-mono text-[10px] uppercase bg-emerald-50 text-emerald-700 px-2.5 py-0.5 rounded-full font-bold border border-emerald-200">
                Live Stream Firestore
              </span>
            </div>
            <p class="text-xs text-slate-500 mt-1">
              Perolehan suara teragregasi per kandidat/paslon pada agenda <strong class="text-slate-700">{{ currentElection.name }}</strong>.
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2.5">
            <span class="text-xs font-mono text-slate-500 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
              Suara Masuk: <strong class="text-slate-900">{{ monitoringTotalCandidateVotes.toLocaleString('id-ID') }}</strong>
            </span>
            <button
              type="button"
              :disabled="isMonitoringRefreshing"
              @click="refreshMonitoringData"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
            >
              <i :class="['fa-solid fa-arrows-rotate text-[13px] text-slate-500', isMonitoringRefreshing ? 'animate-spin text-[#582be8]' : '']" aria-hidden="true"></i>
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <!-- Candidate Cards Grid -->
        <div v-if="monitoringCandidateResults.length > 0" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 mt-6">
          <div
            v-for="cand in monitoringCandidateResults"
            :key="cand.id"
            :class="[
              'rounded-2xl border p-5 transition hover:shadow-md flex flex-col justify-between',
              cand.isLeading
                ? 'border-purple-300 bg-purple-50/30 shadow-sm'
                : 'border-slate-200 bg-white'
            ]"
          >
            <div>
              <!-- Top Bar Tanpa Overlap: Nomor Urut & Badge Unggul Sementara -->
              <div class="flex items-center justify-between gap-2 flex-wrap mb-3.5">
                <span class="font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 shrink-0">
                  Paslon #{{ cand.ballotNumber }}
                </span>

                <span
                  v-if="cand.isLeading"
                  class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#582be8] text-white shadow-sm shrink-0"
                >
                  <i class="fa-solid fa-award text-[11px]" aria-hidden="true"></i>
                  Unggul Sementara
                </span>
              </div>

              <!-- Identitas Paslon -->
              <div class="flex items-start gap-3.5 mb-4 min-w-0">
                <div
                  class="w-12 h-12 rounded-xl text-white flex items-center justify-center font-extrabold text-lg shadow-sm shrink-0"
                  :style="{ backgroundColor: cand.color || '#582be8' }"
                >
                  {{ cand.ballotNumber }}
                </div>

                <div class="min-w-0 flex-1">
                  <h5 class="text-sm font-bold text-slate-900 break-words leading-snug">
                    {{ cand.name }}
                  </h5>
                  <p class="text-[11px] font-medium text-purple-700 truncate mt-0.5">
                    {{ cand.tagline || 'Kandidat Resmi PEMIRA' }}
                  </p>
                  <p class="text-[10px] text-slate-400 truncate mt-0.5">
                    {{ cand.leadCandidate?.faculty || cand.coalition || 'Kandidat Resmi' }}
                  </p>
                </div>
              </div>
            </div>

            <div>
              <!-- Angka Suara & Persentase -->
              <div class="mb-2 flex items-baseline justify-between gap-2">
                <div>
                  <span class="text-2xl lg:text-3xl font-extrabold text-slate-900 font-mono">
                    {{ cand.votes.toLocaleString('id-ID') }}
                  </span>
                  <span class="text-xs text-slate-500 ml-1">suara</span>
                </div>
                <span class="text-lg font-bold text-[#582be8] font-mono">
                  {{ cand.percentageText }}%
                </span>
              </div>

              <!-- Progress Bar -->
              <div class="my-3 h-2.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  class="h-full rounded-full transition-all duration-700"
                  :style="{ width: `${cand.percentage}%`, backgroundColor: cand.color || '#582be8' }"
                ></div>
              </div>

              <!-- Footer Card -->
              <div class="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 text-[11px] text-slate-500 flex-wrap">
                <span>Status Berkas</span>
                <span
                  :class="[
                    'font-mono font-semibold inline-flex items-center gap-1',
                    cand.status === 'Terverifikasi KPU' ? 'text-emerald-600' : 'text-amber-600'
                  ]"
                >
                  <i :class="[cand.status === 'Terverifikasi KPU' ? 'fa-solid fa-circle-check' : 'fa-solid fa-hourglass-half', 'text-[12px]']" aria-hidden="true"></i>
                  {{ cand.status === 'Terverifikasi KPU' ? 'Terverifikasi' : cand.status }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- Empty State Kandidat -->
        <div v-else class="text-center py-10 text-slate-500 mt-4 border border-dashed border-slate-200 rounded-xl">
          <i class="fa-solid fa-users text-[30px] text-slate-300" aria-hidden="true"></i>
          <p class="text-xs font-semibold text-slate-700 mt-2">
            Belum ada kandidat/paslon yang terdaftar pada agenda pemilihan ini.
          </p>
        </div>
      </section>

      <!-- BLOK 3: Daftar Partisipasi Pemilih ("Sudah Pilih" & "Belum Pilih") -->
      <section class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div class="p-6 border-b border-slate-100 space-y-4">
          <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h4 class="text-base font-bold text-slate-900">Daftar Partisipasi Pemilih (DPT)</h4>
              <p class="text-xs text-slate-500 mt-0.5">
                Rekapitulasi status kehadiran pemilih pada agenda <strong class="text-slate-700">{{ currentElection.name }}</strong>.
              </p>
            </div>

            <!-- Search NIM / Nama -->
            <div class="relative w-full md:w-72">
              <i class="fa-solid fa-magnifying-glass text-[14px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true"></i>
              <input
                v-model="monitoringVoterSearch"
                type="text"
                placeholder="Cari Nama atau NIM..."
                class="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#582be8] focus:bg-white transition"
              />
            </div>
          </div>

          <!-- Catatan Privasi LUBER -->
          <div class="px-3.5 py-2.5 rounded-xl bg-blue-50/70 border border-blue-100 text-[11px] text-blue-900 flex items-start gap-2">
            <i class="fa-solid fa-user-shield text-[14px] text-blue-600 shrink-0 mt-0.5" aria-hidden="true"></i>
            <p class="leading-relaxed">
              Daftar ini hanya menampilkan status keikutsertaan pemilih (DPT) untuk transparansi kehadiran. Pilihan kandidat tetap dirahasiakan dan terpisah dari identitas.
            </p>
          </div>

          <!-- Quick Filter Tabs -->
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              @click="monitoringVoterFilter = 'voted'"
              :class="[
                'px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer',
                monitoringVoterFilter === 'voted'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              ]"
            >
              Sudah Pilih ({{ participationSummary.voted }})
            </button>
            <button
              type="button"
              @click="monitoringVoterFilter = 'unvoted'"
              :class="[
                'px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer',
                monitoringVoterFilter === 'unvoted'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              ]"
            >
              Belum Pilih ({{ participationSummary.unvoted }})
            </button>
            <button
              type="button"
              @click="monitoringVoterFilter = 'all'"
              :class="[
                'px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer',
                monitoringVoterFilter === 'all'
                  ? 'bg-[#582be8] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              ]"
            >
              Semua ({{ participationSummary.total }})
            </button>
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full min-w-[720px] text-left text-xs text-slate-600">
            <thead class="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-400 border-b border-slate-100">
              <tr>
                <th class="px-5 py-3.5">Nama Lengkap</th>
                <th class="px-5 py-3.5">NIM</th>
                <th class="px-5 py-3.5">Fakultas / Program Studi</th>
                <th class="px-5 py-3.5">Status Partisipasi</th>
                <th class="px-5 py-3.5 text-right">Waktu Memilih</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr
                v-for="v in filteredMonitoringVoters"
                :key="v.dptId"
                class="hover:bg-slate-50/70 transition"
              >
                <td class="px-5 py-3.5">
                  <div class="flex items-center gap-3">
                    <div :class="['w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0', v.avatarColor]">
                      {{ v.initials }}
                    </div>
                    <span class="font-bold text-slate-900">{{ v.name }}</span>
                  </div>
                </td>
                <td class="px-5 py-3.5 font-mono font-semibold text-[#582be8]">
                  {{ v.nim }}
                </td>
                <td class="px-5 py-3.5">
                  <p class="font-medium text-slate-800">{{ v.faculty }}</p>
                  <p class="text-[11px] text-slate-400">{{ v.major }}</p>
                </td>
                <td class="px-5 py-3.5">
                  <span
                    :class="[
                      'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap',
                      v.hasVoted
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-100 text-slate-600'
                    ]"
                  >
                    <i :class="[v.hasVoted ? 'fa-solid fa-circle-check' : 'fa-solid fa-hourglass-half', 'text-[11px]']" aria-hidden="true"></i>
                    {{ v.hasVoted ? 'Sudah Memilih' : 'Belum Memilih' }}
                  </span>
                </td>
                <td class="px-5 py-3.5 text-right font-mono text-[11px] text-slate-500 whitespace-nowrap">
                  {{ v.hasVoted ? formatMonitoringVotedAt(v.votedAt) : '—' }}
                </td>
              </tr>
            </tbody>
          </table>

          <!-- Empty State Pemilih -->
          <div v-if="filteredMonitoringVoters.length === 0" class="py-10 px-6 text-center text-slate-500">
            <i class="fa-solid fa-user-check text-[30px] text-slate-300" aria-hidden="true"></i>
            <p class="text-xs font-semibold text-slate-700 mt-2">
              <template v-if="monitoringVoterFilter === 'voted' && !monitoringVoterSearch.trim()">
                Belum ada pemilih yang menggunakan hak suaranya pada agenda ini.
              </template>
              <template v-else>
                Tidak ada data pemilih yang sesuai dengan filter atau pencarian.
              </template>
            </p>
          </div>
        </div>
      </section>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════
         TAB 5: PENGATURAN (ELECTION RULES & CONFIG)
    ═══════════════════════════════════════════════════════════════════ -->
    <div v-else-if="activeTab === 'pengaturan'" class="space-y-6">
      <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
        <div class="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 class="text-base font-bold text-slate-900">Aturan &amp; Kebijakan Bilik Pemilihan</h3>
            <p class="text-xs text-slate-400 mt-0.5">Konfigurasi operasional pemungutan suara untuk agenda ini</p>
          </div>
          <button
            @click="openEditModal"
            class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-sm transition"
          >
            <i class="fa-solid fa-sliders text-[14px]" aria-hidden="true"></i>
            Ubah Pengaturan
          </button>
        </div>

        <div class="space-y-4 text-xs">
          <!-- Active Election Config -->
          <div class="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl bg-purple-50/50 border border-purple-100 gap-3">
            <div>
              <div class="flex items-center gap-2">
                <i class="fa-solid fa-check-to-slot text-[#582be8] text-[15px]" aria-hidden="true"></i>
                <p class="font-bold text-slate-900">Penetapan Pemilihan Aktif (Portal Pemilih)</p>
              </div>
              <p class="text-slate-500 text-xs mt-1">
                Menentukan apakah agenda pemilihan ini yang aktif dan ditampilkan untuk para mahasiswa di bilik suara portal pemilih. Maksimal satu pemilihan aktif dalam sistem.
              </p>
            </div>
            <div class="shrink-0 flex items-center gap-2">
              <template v-if="isActiveElection(currentElection.id)">
                <span class="font-semibold text-[#582be8] bg-purple-100 px-3 py-1 rounded-full text-[11px] inline-flex items-center gap-1">
                  <i class="fa-solid fa-circle-check text-[12px]" aria-hidden="true"></i>
                  Sedang Aktif
                </span>
                <button
                  type="button"
                  @click="handleSetActiveElection(null)"
                  class="px-3 py-1 text-xs font-semibold text-slate-600 hover:text-red-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition cursor-pointer"
                >
                  Lepas Aktif
                </button>
              </template>
              <template v-else-if="currentElection.status === 'Selesai'">
                <span class="font-semibold text-slate-500 bg-slate-100 px-3 py-1 rounded-full text-[11px]">
                  Selesai (Tidak Dapat Diaktifkan)
                </span>
              </template>
              <template v-else>
                <button
                  type="button"
                  @click="handleSetActiveElection(currentElection.id)"
                  class="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-sm shadow-purple-600/20 transition cursor-pointer inline-flex items-center gap-1"
                >
                  <i class="fa-solid fa-check-to-slot text-[12px]" aria-hidden="true"></i>
                  Tetapkan sebagai Aktif
                </button>
              </template>
            </div>
          </div>

          <!-- Config item 1 -->
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-4 rounded-xl bg-slate-50 border border-slate-100">
            <div>
              <p class="font-bold text-slate-900">Metode Verifikasi Pemilih</p>
              <p class="text-slate-500 mt-0.5">Autentikasi kombinasi NIM dan Password 6 digit mahasiswa terdaftar + Liveness Detection.</p>
            </div>
            <span class="font-semibold text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-full text-[11px] shrink-0 self-start sm:self-auto">NIM &amp; Password 6 Digit</span>
          </div>

          <!-- Config item 2 -->
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-4 rounded-xl bg-slate-50 border border-slate-100">
            <div>
              <p class="font-bold text-slate-900">Transparansi Hasil ke Pemilih</p>
              <p class="text-slate-500 mt-0.5">Grafik perolehan suara tidak ditampilkan di sisi pemilih dan hanya dapat dipantau khusus melalui akses panitia/admin.</p>
            </div>
            <span class="font-semibold text-purple-700 bg-purple-100 px-2.5 py-1 rounded-full text-[11px] shrink-0 self-start sm:self-auto">Terkunci untuk Pemilih</span>
          </div>

          <!-- Config item 3 -->
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-4 rounded-xl bg-slate-50 border border-slate-100">
            <div>
              <p class="font-bold text-slate-900">Batas Waktu Sesi Bilik Suara</p>
              <p class="text-slate-500 mt-0.5">Maksimal durasi voter berada di dalam bilik suara digital sebelum sesi otomatis kedaluwarsa.</p>
            </div>
            <span class="font-mono font-bold text-slate-800 bg-white border border-slate-200 px-2.5 py-1 rounded-lg text-[11px] shrink-0 self-start sm:self-auto">30 Menit</span>
          </div>

          <!-- Config item: Tanggal Pengumuman Hasil -->
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-4 rounded-xl bg-slate-50 border border-slate-100">
            <div>
              <p class="font-bold text-slate-900">Tanggal Pengumuman Hasil</p>
              <p class="text-slate-500 mt-0.5">Jadwal pengumuman resmi hasil rekapitulasi suara pemilihan kepada mahasiswa.</p>
            </div>
            <span
              v-if="currentElection.announcementDate && formatDate(currentElection.announcementDate) !== '-'"
              class="inline-flex items-center gap-1.5 font-mono font-semibold text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-full text-[11px] shrink-0 self-start sm:self-auto"
            >
              <i class="fa-regular fa-calendar text-[12px]" aria-hidden="true"></i>
              <span>{{ formatDate(currentElection.announcementDate) }} WIB</span>
            </span>
            <span
              v-else
              class="font-semibold text-amber-700 bg-amber-100 px-2.5 py-1 rounded-full text-[11px] shrink-0 self-start sm:self-auto"
            >
              Belum Ditetapkan
            </span>
          </div>

          <!-- Config item 4 -->
          <div class="flex items-center justify-between p-4 rounded-xl bg-slate-50 border border-slate-100">
            <div>
              <p class="font-bold text-slate-900">Target Kuorum Minimal</p>
              <p class="text-slate-500 mt-0.5">Persentase DPT minimum yang harus hadir agar hasil pemilihan dinyatakan sah sesuai AD/ART.</p>
            </div>
            <span class="font-mono font-bold text-[#582be8] bg-purple-50 border border-purple-100 px-2.5 py-1 rounded-lg text-[11px]">{{ currentElection.quorumPercentage }}% DPT</span>
          </div>
        </div>
      </div>

      <!-- Danger Zone -->
      <div class="bg-white rounded-2xl border border-red-200 shadow-sm p-6 space-y-4">
        <div class="flex items-center gap-2 text-red-600">
          <i class="fa-solid fa-triangle-exclamation text-[17px]" aria-hidden="true"></i>
          <h4 class="text-base font-bold">Zona Pengendalian Kritis</h4>
        </div>
        <p class="text-xs text-slate-500 leading-relaxed">
          Tindakan di bawah ini berdampak langsung pada siklus hidup pemilihan, bilik suara mahasiswa, dan catatan rekapitulasi audit.
        </p>

        <div class="flex flex-wrap items-center gap-3 pt-2">
          <!-- Tombol Hapus Pemilihan: Berlaku untuk seluruh status dengan modal rincian data -->
          <button
            type="button"
            @click="promptDeleteDraft"
            class="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-sm shadow-red-600/25 transition inline-flex items-center gap-1.5 cursor-pointer"
          >
            <i class="fa-solid fa-trash text-[13px]" aria-hidden="true"></i>
            {{ currentElection.status === 'Draft' ? 'Hapus Draft Pemilihan' : 'Hapus Pemilihan' }}
          </button>

          <!-- Tombol Tutup Pemilihan: Hanya tampil jika status Berlangsung -->
          <button
            v-if="currentElection.status === 'Berlangsung'"
            type="button"
            @click="promptCloseElection"
            class="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-sm shadow-red-600/25 transition inline-flex items-center gap-1.5 cursor-pointer"
          >
            <i class="fa-solid fa-lock text-[13px]" aria-hidden="true"></i>
            Tutup Pemilihan
          </button>

          <!-- Status Selesai info badge -->
          <span
            v-if="currentElection.status === 'Selesai'"
            class="px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-xl inline-flex items-center gap-1.5"
          >
            <i class="fa-solid fa-box-archive text-[13px]" aria-hidden="true"></i>
            Pemilihan telah ditutup &amp; diarsipkan
          </span>

          <!-- Status Terjadwal info badge -->
          <span
            v-if="currentElection.status === 'Terjadwal'"
            class="px-3 py-1.5 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl inline-flex items-center gap-1.5"
          >
            <i class="fa-regular fa-clock text-[13px]" aria-hidden="true"></i>
            Pemilihan telah terjadwal (Ubah status melalui Ubah Pengaturan)
          </span>

          <NuxtLink
            to="/admin/elections"
            class="px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition inline-flex items-center gap-1.5"
          >
            <i class="fa-solid fa-arrow-left text-[13px]" aria-hidden="true"></i>
            Kembali ke Daftar Pemilihan
          </NuxtLink>
        </div>
      </div>
    </div>

    </template>

    <!-- ══════════════════════════════════════════════════════════════════
         MODAL: EDIT PEMILIHAN (LOCAL STATE)
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div v-if="showEditModal" class="fixed inset-0 z-50 flex items-center justify-center p-4">
          <!-- Backdrop -->
          <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" @click="showEditModal = false"></div>

          <!-- Modal Body -->
          <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto border border-slate-200">
            <div class="sticky top-0 bg-white border-b border-slate-100 px-6 py-4 rounded-t-2xl flex items-center justify-between z-10">
              <div class="flex items-center gap-2.5">
                <div class="w-9 h-9 rounded-xl bg-purple-50 text-[#582be8] flex items-center justify-center">
                  <i class="fa-solid fa-pen-to-square text-[17px]" aria-hidden="true"></i>
                </div>
                <div>
                  <h3 class="text-base font-bold text-slate-900">Edit Pengaturan Pemilihan</h3>
                  <p class="font-mono text-[10px] text-slate-400">#{{ currentElection?.id }}</p>
                </div>
              </div>
              <button @click="showEditModal = false" class="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition">
                <i class="fa-solid fa-xmark text-[16px]" aria-hidden="true"></i>
              </button>
            </div>

            <div class="p-6 space-y-4">
              <!-- Nama -->
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1">Nama Pemilihan <span class="text-red-500">*</span></label>
                <input
                  v-model="editForm.name"
                  type="text"
                  class="w-full px-3.5 py-2.5 bg-slate-50 border rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#582be8] focus:bg-white transition"
                  :class="editErrors.name ? 'border-red-300' : 'border-slate-200'"
                >
                <p v-if="editErrors.name" class="text-[11px] text-red-500 mt-1">{{ editErrors.name }}</p>
              </div>

              <!-- Deskripsi -->
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1">Deskripsi &amp; Mandat</label>
                <textarea
                  v-model="editForm.description"
                  rows="3"
                  class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#582be8] focus:bg-white transition resize-none"
                ></textarea>
              </div>

              <!-- Organisasi & Jabatan -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label class="block text-xs font-semibold text-slate-700 mb-1">Organisasi</label>
                  <input
                    v-model="editForm.organization"
                    type="text"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#582be8] focus:bg-white transition"
                  >
                </div>
                <div>
                  <label class="block text-xs font-semibold text-slate-700 mb-1">Jabatan yang Diperebutkan</label>
                  <input
                    v-model="editForm.position"
                    type="text"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#582be8] focus:bg-white transition"
                  >
                </div>
              </div>

              <!-- Tingkat, Periode & Status -->
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label class="block text-xs font-semibold text-slate-700 mb-1">Tingkat <span class="text-red-500">*</span></label>
                  <input
                    v-model="editForm.level"
                    type="text"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#582be8] focus:bg-white transition"
                    :class="editErrors.level ? 'border-red-300' : 'border-slate-200'"
                  >
                  <p v-if="editErrors.level" class="text-[11px] text-red-500 mt-1">{{ editErrors.level }}</p>
                </div>
                <div>
                  <label class="block text-xs font-semibold text-slate-700 mb-1">Periode</label>
                  <input
                    v-model="editForm.period"
                    type="text"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#582be8] focus:bg-white transition"
                  >
                </div>
                <div>
                  <label class="block text-xs font-semibold text-slate-700 mb-1">Status Operasional</label>
                  <select
                    v-model="editForm.status"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#582be8] cursor-pointer"
                    :class="editErrors.status ? 'border-red-300' : 'border-slate-200'"
                  >
                    <option
                      v-for="s in getEditableStatuses(editForm.status)"
                      :key="s"
                      :value="s"
                    >
                      {{ s }}
                    </option>
                  </select>
                  <p v-if="editErrors.status" class="text-[11px] text-red-500 mt-1">{{ editErrors.status }}</p>
                  <p v-else class="text-[10px] text-slate-400 mt-0.5">Dibatasi aturan siklus pemilu.</p>
                </div>
              </div>

              <!-- Dates -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label class="block text-xs font-semibold text-slate-700 mb-1">Waktu Mulai</label>
                  <input
                    v-model="editForm.startDate"
                    type="datetime-local"
                    class="w-full px-3.5 py-2 bg-slate-50 border rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#582be8]"
                    :class="editErrors.startDate ? 'border-red-300' : 'border-slate-200'"
                  >
                  <p v-if="editErrors.startDate" class="text-[11px] text-red-500 mt-1">{{ editErrors.startDate }}</p>
                </div>
                <div>
                  <label class="block text-xs font-semibold text-slate-700 mb-1">Waktu Selesai</label>
                  <input
                    v-model="editForm.endDate"
                    type="datetime-local"
                    class="w-full px-3.5 py-2 bg-slate-50 border rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#582be8]"
                    :class="editErrors.endDate ? 'border-red-300' : 'border-slate-200'"
                  >
                  <p v-if="editErrors.endDate" class="text-[11px] text-red-500 mt-1">{{ editErrors.endDate }}</p>
                </div>
              </div>

              <!-- Announcement Date -->
              <div>
                <label for="edit-announcement-date" class="block text-xs font-semibold text-slate-700 mb-1">
                  Tanggal Pengumuman Hasil Pemilihan (WIB)
                </label>
                <div class="flex items-center gap-2">
                  <input
                    id="edit-announcement-date"
                    v-model="editForm.announcementDate"
                    type="datetime-local"
                    class="flex-1 px-3.5 py-2 bg-slate-50 border rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#582be8]"
                    :class="editErrors.announcementDate ? 'border-red-300' : 'border-slate-200'"
                  >
                  <button
                    v-if="editForm.announcementDate"
                    type="button"
                    @click="editForm.announcementDate = ''"
                    class="px-3 py-2 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer shrink-0"
                    title="Kosongkan tanggal pengumuman"
                  >
                    Reset
                  </button>
                </div>
                <p v-if="editErrors.announcementDate" class="text-[11px] text-red-500 mt-1">{{ editErrors.announcementDate }}</p>
                <p v-else class="text-[10px] text-slate-400 mt-1">
                  Opsional. Jadwal pengumuman hasil resmi pemilihan kepada mahasiswa (zona waktu WIB).
                </p>
              </div>
            </div>

            <!-- Footer -->
            <div class="sticky bottom-0 bg-white border-t border-slate-100 px-6 py-4 rounded-b-2xl flex items-center justify-end gap-3 z-10">
              <button
                @click="showEditModal = false"
                class="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition"
              >
                Batal
              </button>
              <button
                @click="saveEditForm"
                class="px-5 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-md shadow-purple-600/25 transition"
              >
                Simpan Perubahan
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ══════════════════════════════════════════════════════════════════
         MODAL: PILIH KANDIDAT / PASLON DARI MASTER
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div v-if="showSelectCandidateModal" class="fixed inset-0 z-50 flex items-center justify-center p-4">
          <!-- Backdrop -->
          <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" @click="showSelectCandidateModal = false"></div>

          <!-- Modal Body -->
          <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col border border-slate-200 overflow-hidden">
            <!-- Modal Header -->
            <div class="bg-white border-b border-slate-100 px-6 py-4 flex items-center justify-between z-10 shrink-0">
              <div class="flex items-center gap-3">
                <div class="w-10 h-10 rounded-xl bg-purple-50 text-[#582be8] flex items-center justify-center">
                  <i class="fa-solid fa-user-check text-[19px]" aria-hidden="true"></i>
                </div>
                <div>
                  <h3 class="text-base font-bold text-slate-900">Pilih Kandidat / Paslon dari Master</h3>
                  <p class="font-mono text-[11px] text-slate-400">
                    Agenda #{{ currentElection.id }} — {{ currentElection.name }}
                  </p>
                </div>
              </div>
              <button
                @click="showSelectCandidateModal = false"
                class="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                <i class="fa-solid fa-xmark text-[16px]" aria-hidden="true"></i>
              </button>
            </div>

            <!-- Search & Filter Controls -->
            <div class="p-4 bg-slate-50/80 border-b border-slate-100 flex flex-col sm:flex-row gap-3 shrink-0">
              <div class="relative flex-1">
                <i class="fa-solid fa-magnifying-glass text-[14px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true"></i>
                <input
                  v-model="candidateSearchQuery"
                  type="text"
                  placeholder="Cari kandidat master via nama, NIM, atau koalisi..."
                  class="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#582be8]"
                />
              </div>

              <select
                v-model="candidateTypeFilter"
                class="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-700 focus:outline-none focus:border-[#582be8] cursor-pointer"
              >
                <option value="Semua">Semua Tipe Pencalonan</option>
                <option value="pair">Pasangan Calon (Pair)</option>
                <option value="single">Kandidat Tunggal (Single)</option>
              </select>
            </div>

            <!-- Batch Selection Header Bar -->
            <div class="px-6 py-2.5 bg-purple-50/60 border-b border-purple-100/80 flex items-center justify-between text-xs shrink-0">
              <label class="flex items-center gap-2 cursor-pointer font-medium text-slate-700 select-none">
                <input
                  type="checkbox"
                  :checked="isAllUnassignedCandidatesSelected"
                  @change="toggleSelectAllUnassignedCandidates"
                  class="h-4 w-4 rounded border-slate-300 text-[#582be8] focus:ring-[#582be8]/20 cursor-pointer"
                />
                <span>Pilih Semua Kandidat yang Belum Terdaftar</span>
              </label>

              <span class="font-mono text-xs font-bold text-[#582be8]">
                {{ selectedCandidateIdsToAdd.length }} kandidat dipilih
              </span>
            </div>

            <!-- Scrollable Candidate List -->
            <div class="overflow-y-auto flex-1 p-0">
              <!-- Empty State: Master Database Kosong atau Tidak ada Hasil Cari -->
              <div v-if="availableMasterCandidates.length === 0" class="p-8 text-center space-y-3">
                <div class="w-12 h-12 rounded-xl bg-purple-50 text-[#582be8] flex items-center justify-center mx-auto">
                  <i class="fa-solid fa-magnifying-glass text-[24px]" aria-hidden="true"></i>
                </div>
                <h4 class="text-sm font-bold text-slate-800">Tidak Ada Kandidat Master Ditemukan</h4>
                <p class="text-xs text-slate-500 max-w-md mx-auto">
                  Tidak ada calon master yang sesuai dengan kata kunci atau belum ada data master kandidat yang didaftarkan.
                </p>
                <div class="pt-2">
                  <NuxtLink
                    to="/admin/candidates"
                    class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-md transition"
                  >
                    <i class="fa-solid fa-plus text-[13px]" aria-hidden="true"></i>
                    Daftarkan Master Kandidat Baru
                  </NuxtLink>
                </div>
              </div>

              <!-- List Kandidat Master -->
              <table v-else class="w-full text-left text-xs border-collapse">
                <thead class="bg-slate-50 text-slate-400 font-mono text-[10px] uppercase border-b border-slate-100 sticky top-0 z-10">
                  <tr>
                    <th class="w-12 px-4 py-3 text-center">Pilih</th>
                    <th class="px-4 py-3">Kandidat / Paslon (Master Data)</th>
                    <th class="px-4 py-3">Tipe / Koalisi</th>
                    <th class="px-4 py-3">Calon Ketua &amp; Wakil</th>
                    <th class="px-4 py-3 text-center">Status di Pemilihan Ini</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  <tr
                    v-for="c in availableMasterCandidates"
                    :key="c.id"
                    :class="[
                      'transition-colors',
                      c.isRegistered
                        ? 'bg-slate-50/50 opacity-60'
                        : selectedCandidateIdsToAdd.includes(c.id)
                        ? 'bg-purple-50/40'
                        : 'hover:bg-slate-50/80'
                    ]"
                  >
                    <!-- Checkbox -->
                    <td class="px-4 py-3.5 text-center">
                      <input
                        v-if="!c.isRegistered"
                        type="checkbox"
                        :value="c.id"
                        v-model="selectedCandidateIdsToAdd"
                        class="h-4 w-4 rounded border-slate-300 text-[#582be8] focus:ring-[#582be8]/20 cursor-pointer"
                      />
                      <i
                        v-else
                        class="fa-solid fa-circle-check text-[15px] text-emerald-600 inline-block"
                        title="Sudah terdaftar di agenda pemilihan ini"
                        aria-hidden="true"
                      ></i>
                    </td>

                    <!-- Profil Master -->
                    <td class="px-4 py-3.5">
                      <div class="flex items-center gap-2.5">
                        <div
                          class="w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs text-white shrink-0 shadow-sm"
                          :style="{ backgroundColor: c.color || '#582be8' }"
                        >
                          <i :class="[c.type === 'pair' ? 'fa-solid fa-users' : 'fa-solid fa-user', 'text-[14px]']" aria-hidden="true"></i>
                        </div>
                        <div class="min-w-0">
                          <p class="font-bold text-slate-900 truncate">{{ c.name }}</p>
                          <p class="text-[11px] text-slate-400 italic truncate">{{ c.tagline }}</p>
                        </div>
                      </div>
                    </td>

                    <!-- Tipe & Koalisi -->
                    <td class="px-4 py-3.5">
                      <span class="inline-block px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700">
                        {{ c.type === 'pair' ? 'Pasangan Calon' : 'Kandidat Tunggal' }}
                      </span>
                      <p class="text-[11px] text-slate-500 mt-0.5 truncate">{{ c.coalition || 'Independen' }}</p>
                    </td>

                    <!-- Personil Ketua & Wakil -->
                    <td class="px-4 py-3.5">
                      <p class="font-medium text-slate-800">{{ c.leadCandidate.name }} (NIM: {{ c.leadCandidate.nim }})</p>
                      <p v-if="c.viceCandidate" class="text-slate-500 text-[11px] mt-0.5">
                        Wakil: {{ c.viceCandidate.name }} (NIM: {{ c.viceCandidate.nim }})
                      </p>
                    </td>

                    <!-- Status Partisipasi -->
                    <td class="px-4 py-3.5 text-center">
                      <span
                        v-if="c.isRegistered"
                        class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 border border-emerald-200"
                      >
                        <i class="fa-solid fa-check text-[10px]" aria-hidden="true"></i>
                        Sudah Terdaftar
                      </span>
                      <span
                        v-else
                        class="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-500"
                      >
                        Belum Terdaftar
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- Modal Footer -->
            <div class="bg-slate-50 border-t border-slate-100 px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
              <div class="flex items-center gap-3">
                <NuxtLink
                  to="/admin/candidates"
                  class="text-xs text-[#582be8] hover:underline font-semibold flex items-center gap-1"
                >
                  <i class="fa-solid fa-arrow-up-right-from-square text-[13px]" aria-hidden="true"></i>
                  Kelola / Buat Master Kandidat
                </NuxtLink>
              </div>

              <div class="flex items-center gap-2.5 w-full sm:w-auto">
                <button
                  type="button"
                  @click="showSelectCandidateModal = false"
                  class="flex-1 sm:flex-none px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  @click="submitAssignCandidates"
                  :disabled="selectedCandidateIdsToAdd.length === 0"
                  class="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] disabled:opacity-50 disabled:cursor-not-allowed rounded-xl shadow-md shadow-purple-600/25 transition cursor-pointer"
                >
                  <i class="fa-solid fa-check text-[13px]" aria-hidden="true"></i>
                  Tetapkan Kandidat Terpilih ({{ selectedCandidateIdsToAdd.length }})
                </button>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ══════════════════════════════════════════════════════════════════
         MODAL: TAMBAH PEMILIH KE DPT
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div v-if="showAddVotersModal" class="fixed inset-0 z-50 flex items-center justify-center p-4">
          <!-- Backdrop -->
          <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" @click="showAddVotersModal = false"></div>

          <!-- Modal Body -->
          <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col border border-slate-200 overflow-hidden">
            <!-- Modal Header -->
            <div class="bg-white border-b border-slate-100 px-6 py-4 flex items-center justify-between z-10 shrink-0">
              <div class="flex items-center gap-3">
                <div class="w-10 h-10 rounded-xl bg-purple-50 text-[#582be8] flex items-center justify-center">
                  <i class="fa-solid fa-user-plus text-[19px]" aria-hidden="true"></i>
                </div>
                <div>
                  <h3 class="text-base font-bold text-slate-900">Tetapkan Mahasiswa ke DPT Pemilihan</h3>
                  <p class="font-mono text-[11px] text-slate-400">
                    Agenda #{{ currentElection.id }} — {{ currentElection.name }}
                  </p>
                </div>
              </div>
              <button
                @click="showAddVotersModal = false"
                class="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                <i class="fa-solid fa-xmark text-[16px]" aria-hidden="true"></i>
              </button>
            </div>

            <!-- Search & Filter Controls -->
            <div class="p-4 bg-slate-50/80 border-b border-slate-100 flex flex-col sm:flex-row gap-3 shrink-0">
              <div class="relative flex-1">
                <i class="fa-solid fa-magnifying-glass text-[14px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true"></i>
                <input
                  v-model="addVoterSearch"
                  type="text"
                  placeholder="Cari mahasiswa master via NIM, nama, atau email..."
                  class="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#582be8]"
                />
              </div>

              <select
                v-model="addVoterFaculty"
                class="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-700 focus:outline-none focus:border-[#582be8] cursor-pointer"
              >
                <option value="Semua">Semua Fakultas</option>
                <option value="FT">Teknik (FT)</option>
                <option value="FASILKOM">Ilmu Komputer (Fasilkom)</option>
                <option value="FEB">Ekonomi &amp; Bisnis (FEB)</option>
                <option value="FH">Hukum (FH)</option>
                <option value="FPSI">Psikologi (FPsi)</option>
                <option value="FK">Kedokteran (FK)</option>
              </select>
            </div>

            <!-- Batch Selection Header Bar -->
            <div class="px-6 py-2.5 bg-purple-50/60 border-b border-purple-100/80 flex items-center justify-between text-xs shrink-0">
              <label class="flex items-center gap-2 cursor-pointer font-medium text-slate-700 select-none">
                <input
                  type="checkbox"
                  :checked="isAllUnassignedSelected"
                  @change="toggleSelectAllUnassigned"
                  :disabled="unassignedMasterStudents.length === 0"
                  class="h-4 w-4 rounded border-slate-300 text-[#582be8] focus:ring-[#582be8]/20 cursor-pointer disabled:opacity-40"
                />
                <span>Pilih Semua Mahasiswa yang Memenuhi Syarat ({{ unassignedMasterStudents.length }})</span>
              </label>

              <span class="font-mono text-xs font-bold text-[#582be8]">
                {{ selectedStudentIdsToAdd.length }} mahasiswa dipilih
              </span>
            </div>

            <!-- Scrollable Student List Table -->
            <div class="overflow-y-auto flex-1 p-0">
              <table class="w-full text-left text-xs border-collapse">
                <thead class="bg-slate-50 text-slate-400 font-mono text-[10px] uppercase border-b border-slate-100 sticky top-0 z-10">
                  <tr>
                    <th class="w-12 px-4 py-3 text-center">Pilih</th>
                    <th class="px-4 py-3">Mahasiswa (Master Data)</th>
                    <th class="px-4 py-3">Fakultas / Prodi</th>
                    <th class="px-4 py-3">Angkatan</th>
                    <th class="px-4 py-3 text-center">Status di Pemilihan Ini</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  <tr
                    v-for="s in availableMasterStudents"
                    :key="s.id"
                    :class="[
                      'transition-colors',
                      s.isRegistered
                        ? 'bg-slate-50/50 opacity-60'
                        : !s.isEligible
                        ? 'bg-amber-50/30'
                        : selectedStudentIdsToAdd.includes(s.id)
                        ? 'bg-purple-50/40'
                        : 'hover:bg-slate-50/80'
                    ]"
                  >
                    <!-- Checkbox -->
                    <td class="px-4 py-3.5 text-center">
                      <input
                        v-if="!s.isRegistered && s.isEligible"
                        type="checkbox"
                        :value="s.id"
                        v-model="selectedStudentIdsToAdd"
                        class="h-4 w-4 rounded border-slate-300 text-[#582be8] focus:ring-[#582be8]/20 cursor-pointer"
                      />
                      <i
                        v-else-if="s.isRegistered"
                        class="fa-solid fa-circle-check text-[15px] text-emerald-600 inline-block"
                        title="Sudah terdaftar di DPT pemilihan ini"
                        aria-hidden="true"
                      ></i>
                      <i
                        v-else
                        class="fa-solid fa-ban text-[15px] text-amber-500 inline-block"
                        :title="s.eligibilityReason || 'Tidak memenuhi syarat DPT'"
                        aria-hidden="true"
                      ></i>
                    </td>

                    <!-- Mahasiswa -->
                    <td class="px-4 py-3.5">
                      <div class="flex items-center gap-2.5">
                        <div :class="['w-7 h-7 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0', s.avatarColor]">
                          {{ s.initials }}
                        </div>
                        <div>
                          <div class="flex items-center gap-1.5 flex-wrap">
                            <p class="font-bold text-slate-900">{{ s.name }}</p>
                            <span
                              v-if="!s.isEligible"
                              class="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800"
                              :title="s.eligibilityReason"
                            >
                              {{ s.academicStatus === 'Cuti Akademik' ? 'Cuti Akademik' : s.accountStatus }}
                            </span>
                          </div>
                          <p class="font-mono text-[10px] text-slate-400">NIM {{ s.nim }} • {{ s.email }}</p>
                          <p v-if="!s.isEligible" class="text-[10px] text-amber-700 font-medium mt-0.5">
                            {{ s.eligibilityReason }}
                          </p>
                        </div>
                      </div>
                    </td>

                    <!-- Fakultas & Prodi -->
                    <td class="px-4 py-3.5">
                      <p class="font-medium text-slate-800">{{ s.faculty }}</p>
                      <p class="text-slate-400 text-[10px]">{{ s.major }}</p>
                    </td>

                    <!-- Angkatan / Semester -->
                    <td class="px-4 py-3.5">
                      <span class="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">
                        {{ s.academicYear }} (Sem {{ s.semester }})
                      </span>
                    </td>

                    <!-- Status di Pemilihan Ini -->
                    <td class="px-4 py-3.5 text-center">
                      <span
                        v-if="s.isRegistered"
                        class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800"
                      >
                        <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                        Sudah di DPT
                      </span>
                      <span
                        v-else-if="!s.isEligible"
                        class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800"
                        :title="s.eligibilityReason"
                      >
                        <span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                        Tidak Memenuhi Syarat
                      </span>
                      <span
                        v-else
                        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600"
                      >
                        Dapat Ditetapkan
                      </span>
                    </td>
                  </tr>

                  <tr v-if="availableMasterStudents.length === 0">
                    <td colspan="5" class="text-center py-8 text-slate-400 text-xs">
                      Tidak ada mahasiswa yang sesuai dengan pencarian.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- Modal Footer -->
            <div class="bg-white border-t border-slate-100 px-6 py-4 flex items-center justify-between shrink-0">
              <span class="text-xs text-slate-500">
                Mahasiswa terpilih akan langsung didaftarkan ke DPT <strong>#{{ currentElection.id }}</strong>.
              </span>

              <div class="flex items-center gap-2.5">
                <button
                  type="button"
                  @click="showAddVotersModal = false"
                  class="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  @click="submitAssignVoters"
                  :disabled="selectedStudentIdsToAdd.length === 0 || isAssigningDpt"
                  :class="[
                    'px-5 py-2 text-xs font-semibold rounded-xl shadow-md transition cursor-pointer',
                    selectedStudentIdsToAdd.length > 0 && !isAssigningDpt
                      ? 'bg-[#582be8] hover:bg-[#471ec7] text-white shadow-purple-600/25'
                      : 'bg-slate-100 text-slate-400 cursor-not-allowed shadow-none'
                  ]"
                >
                  <span v-if="isAssigningDpt" class="inline-flex items-center gap-1.5">
                    <i class="fa-solid fa-spinner animate-spin text-[13px]" aria-hidden="true"></i>
                    Menyimpan ke Firestore...
                  </span>
                  <span v-else>
                    Tetapkan Hak Suara ({{ selectedStudentIdsToAdd.length }})
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ══════════════════════════════════════════════════════════════════
         MODAL: KONFIRMASI CABUT HAK SUARA DPT
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div v-if="showRemoveVoterModal && voterToRemove" class="fixed inset-0 z-50 flex items-center justify-center p-4">
          <!-- Backdrop -->
          <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" @click="showRemoveVoterModal = false"></div>

          <!-- Dialog Body -->
          <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden">
            <div class="p-6 text-center">
              <div class="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto mb-4">
                <i class="fa-solid fa-user-minus text-[26px]" aria-hidden="true"></i>
              </div>

              <h3 class="text-base font-bold text-slate-900">Cabut Hak Suara Pemilih?</h3>
              <p class="text-xs text-slate-500 mt-2 leading-relaxed">
                Apakah Anda yakin ingin mencabut hak suara mahasiswa <strong class="text-slate-900">{{ voterToRemove.name }}</strong> (NIM: <strong class="text-slate-900 font-mono">{{ voterToRemove.nim }}</strong>) dari agenda pemilihan <strong>#{{ currentElection.id }}</strong>?
              </p>

              <div class="p-3 bg-amber-50 rounded-xl border border-amber-100 mt-3.5 text-[11px] text-amber-800 text-left flex items-start gap-2">
                <i class="fa-solid fa-circle-info text-[14px] text-amber-600 shrink-0 mt-0.5" aria-hidden="true"></i>
                <span>Mahasiswa ini belum memberikan suara di bilik. Hak suara dapat ditetapkan kembali kapan saja sebelum pemilihan ditutup.</span>
              </div>
            </div>

            <div class="px-6 pb-6 flex items-center gap-3">
              <button
                type="button"
                @click="showRemoveVoterModal = false"
                class="flex-1 px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                @click="confirmRemoveVoter"
                :disabled="isRemovingDpt"
                class="flex-1 px-4 py-2.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-md shadow-red-600/25 transition cursor-pointer disabled:opacity-50"
              >
                <span v-if="isRemovingDpt" class="inline-flex items-center justify-center gap-1.5">
                  <i class="fa-solid fa-spinner animate-spin text-[13px]" aria-hidden="true"></i>
                  Mencabut Hak Suara...
                </span>
                <span v-else>Ya, Cabut Hak Suara</span>
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ══════════════════════════════════════════════════════════════════
         MODAL: FORM TAMBAH / EDIT KANDIDAT
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div v-if="showCandidateModal" class="fixed inset-0 z-50 flex items-center justify-center p-4">
          <!-- Backdrop -->
          <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" @click="showCandidateModal = false"></div>

          <!-- Dialog Body -->
          <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            <!-- Header -->
            <div class="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/50">
              <div class="flex items-center gap-2.5">
                <div class="w-9 h-9 rounded-xl bg-purple-50 text-[#582be8] flex items-center justify-center">
                  <i :class="[candidateModalMode === 'create' ? 'fa-solid fa-user-plus' : 'fa-solid fa-pen-to-square', 'text-[17px]']" aria-hidden="true"></i>
                </div>
                <div>
                  <h3 class="text-sm font-bold text-slate-900">
                    {{ candidateModalMode === 'create' ? 'Tambah Paslon / Kandidat Baru' : 'Edit Data Paslon / Kandidat' }}
                  </h3>
                  <p class="text-[11px] text-slate-500">Agenda: #{{ currentElection.id }} · {{ currentElection.name }}</p>
                </div>
              </div>
              <button
                type="button"
                @click="showCandidateModal = false"
                class="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition"
              >
                <i class="fa-solid fa-xmark text-[16px]" aria-hidden="true"></i>
              </button>
            </div>

            <!-- Form Body (Scrollable) -->
            <form @submit.prevent="saveCandidateForm" class="p-6 overflow-y-auto space-y-5 text-xs flex-1">
              <!-- Error Banner -->
              <div v-if="candidateFormError" class="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 flex items-start gap-2">
                <i class="fa-solid fa-circle-exclamation text-[16px] shrink-0 text-red-600 mt-0.5" aria-hidden="true"></i>
                <span class="font-medium leading-relaxed">{{ candidateFormError }}</span>
              </div>

              <!-- Tipe Pencalonan: Pasangan vs Tunggal -->
              <div>
                <label class="block font-semibold text-slate-700 mb-1.5">Tipe Pencalonan Pemilihan</label>
                <div class="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    @click="candidateForm.type = 'pair'"
                    :class="[
                      'p-3 rounded-xl border flex items-center gap-3 transition text-left cursor-pointer',
                      candidateForm.type === 'pair' ? 'border-[#582be8] bg-purple-50 text-[#582be8]' : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    ]"
                  >
                    <i class="fa-solid fa-users text-[19px]" aria-hidden="true"></i>
                    <div>
                      <p class="font-bold">Pasangan Calon</p>
                      <p class="text-[10px] text-slate-500">Ketua &amp; Wakil Ketua (Eksekutif)</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    @click="candidateForm.type = 'single'"
                    :class="[
                      'p-3 rounded-xl border flex items-center gap-3 transition text-left cursor-pointer',
                      candidateForm.type === 'single' ? 'border-[#582be8] bg-purple-50 text-[#582be8]' : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    ]"
                  >
                    <i class="fa-solid fa-user text-[19px]" aria-hidden="true"></i>
                    <div>
                      <p class="font-bold">Kandidat Tunggal</p>
                      <p class="text-[10px] text-slate-500">Anggota Legislatif / Independen</p>
                    </div>
                  </button>
                </div>
              </div>

              <!-- Nomor Urut & Nama Paslon -->
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">
                    Nomor Urut Resmi <span class="text-red-500">*</span>
                  </label>
                  <input
                    v-model="candidateForm.ballotNumber"
                    type="text"
                    placeholder="Contoh: 01"
                    maxlength="3"
                    class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-[#582be8] focus:ring-1 focus:ring-[#582be8] font-mono font-bold text-center outline-none"
                    required
                  />
                  <p class="text-[10px] text-slate-400 mt-1">Unik di pemilihan ini</p>
                </div>

                <div class="sm:col-span-2">
                  <label class="block font-semibold text-slate-700 mb-1">
                    Nama Tampilan Paslon / Calon <span class="text-red-500">*</span>
                  </label>
                  <input
                    v-model="candidateForm.name"
                    type="text"
                    placeholder="Contoh: Farhan & Nabila atau Bagus Wicaksono"
                    class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-[#582be8] focus:ring-1 focus:ring-[#582be8] outline-none"
                    required
                  />
                </div>
              </div>

              <!-- Tagline & Koalisi -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Slogan / Tagline Calon</label>
                  <input
                    v-model="candidateForm.tagline"
                    type="text"
                    placeholder="“Sinergi Nyata, Berdampak Bersama”"
                    class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-[#582be8] focus:ring-1 focus:ring-[#582be8] outline-none"
                  />
                </div>

                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Partai / Koalisi / Dukungan</label>
                  <input
                    v-model="candidateForm.coalition"
                    type="text"
                    placeholder="Contoh: Koalisi Mahasiswa Bersatu / Independen"
                    class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-[#582be8] focus:ring-1 focus:ring-[#582be8] outline-none"
                  />
                </div>
              </div>

              <!-- Status Verifikasi KPU & Warna Identitas -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Status Verifikasi KPU</label>
                  <select
                    v-model="candidateForm.status"
                    class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-[#582be8] outline-none bg-white font-medium"
                  >
                    <option value="Terverifikasi KPU">Terverifikasi KPU (Sah di Bilik Suara)</option>
                    <option value="Menunggu Berkas">Menunggu Berkas (Pemeriksaan SKCK/LPJ)</option>
                    <option value="Revisi Dukungan">Revisi Dukungan (Kekurangan KTM/Tanda Tangan)</option>
                    <option value="Ditolak">Ditolak (Tidak Memenuhi Syarat)</option>
                  </select>
                  <p class="text-[10px] text-slate-400 mt-1 inline-flex items-center gap-1">
                    <i
                      :class="[candidateForm.status === 'Terverifikasi KPU' ? 'fa-solid fa-check text-emerald-600' : 'fa-solid fa-triangle-exclamation text-amber-600', 'text-[10px] shrink-0']"
                      aria-hidden="true"
                    ></i>
                    <span>{{ candidateForm.status === 'Terverifikasi KPU' ? 'Otomatis berstatus Siap di Bilik Suara' : 'Tidak akan tampil di bilik suara sampai terverifikasi' }}</span>
                  </p>
                </div>

                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Warna Representasi Calon</label>
                  <div class="flex items-center gap-2">
                    <input
                      v-model="candidateForm.color"
                      type="color"
                      class="h-9 w-12 rounded-lg border border-slate-200 cursor-pointer p-0.5"
                    />
                    <input
                      v-model="candidateForm.color"
                      type="text"
                      class="flex-1 px-3 py-2 rounded-xl border border-slate-200 font-mono text-xs outline-none"
                    />
                  </div>
                </div>
              </div>

              <!-- Section: Calon Utama / Ketua -->
              <div class="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                <h4 class="font-bold text-slate-900 flex items-center gap-1.5 text-xs text-[#582be8]">
                  <i class="fa-solid fa-id-badge text-[14px]" aria-hidden="true"></i>
                  {{ candidateForm.type === 'pair' ? 'Data Calon Ketua' : 'Data Calon Utama' }}
                </h4>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label class="block font-medium text-slate-600 mb-1">Nama Lengkap <span class="text-red-500">*</span></label>
                    <input
                      v-model="candidateForm.leadName"
                      type="text"
                      placeholder="Nama lengkap mahasiswa"
                      class="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:border-[#582be8] outline-none"
                      required
                    />
                  </div>
                  <div>
                    <label class="block font-medium text-slate-600 mb-1">NIM Mahasiswa <span class="text-red-500">*</span></label>
                    <input
                      v-model="candidateForm.leadNim"
                      type="text"
                      placeholder="Contoh: 2108101012"
                      class="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono focus:border-[#582be8] outline-none"
                      required
                    />
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label class="block font-medium text-slate-600 mb-1">Fakultas</label>
                    <input
                      v-model="candidateForm.leadFaculty"
                      type="text"
                      placeholder="Fakultas Teknik"
                      class="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white outline-none"
                    />
                  </div>
                  <div>
                    <label class="block font-medium text-slate-600 mb-1">Program Studi</label>
                    <input
                      v-model="candidateForm.leadMajor"
                      type="text"
                      placeholder="S1 Teknik Informatika"
                      class="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white outline-none"
                    />
                  </div>
                  <div>
                    <label class="block font-medium text-slate-600 mb-1">IPK Kumulatif</label>
                    <input
                      v-model="candidateForm.leadGpa"
                      type="number"
                      step="0.01"
                      min="0"
                      max="4.00"
                      placeholder="3.75"
                      class="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono outline-none"
                    />
                  </div>
                </div>
              </div>

              <!-- Section: Calon Wakil Ketua (hanya jika pair) -->
              <div v-if="candidateForm.type === 'pair'" class="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                <h4 class="font-bold text-slate-900 flex items-center gap-1.5 text-xs text-[#582be8]">
                  <i class="fa-solid fa-user-check text-[14px]" aria-hidden="true"></i>
                  Data Calon Wakil Ketua
                </h4>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label class="block font-medium text-slate-600 mb-1">Nama Lengkap Wakil <span class="text-red-500">*</span></label>
                    <input
                      v-model="candidateForm.viceName"
                      type="text"
                      placeholder="Nama lengkap wakil ketua"
                      class="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:border-[#582be8] outline-none"
                    />
                  </div>
                  <div>
                    <label class="block font-medium text-slate-600 mb-1">NIM Mahasiswa <span class="text-red-500">*</span></label>
                    <input
                      v-model="candidateForm.viceNim"
                      type="text"
                      placeholder="Contoh: 2102102045"
                      class="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono focus:border-[#582be8] outline-none"
                    />
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label class="block font-medium text-slate-600 mb-1">Fakultas</label>
                    <input
                      v-model="candidateForm.viceFaculty"
                      type="text"
                      placeholder="Fakultas Ekonomika & Bisnis"
                      class="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white outline-none"
                    />
                  </div>
                  <div>
                    <label class="block font-medium text-slate-600 mb-1">Program Studi</label>
                    <input
                      v-model="candidateForm.viceMajor"
                      type="text"
                      placeholder="S1 Akuntansi"
                      class="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white outline-none"
                    />
                  </div>
                  <div>
                    <label class="block font-medium text-slate-600 mb-1">IPK Kumulatif</label>
                    <input
                      v-model="candidateForm.viceGpa"
                      type="number"
                      step="0.01"
                      min="0"
                      max="4.00"
                      placeholder="3.80"
                      class="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono outline-none"
                    />
                  </div>
                </div>
              </div>

              <!-- Visi, Misi, Pilar -->
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Visi Calon</label>
                <textarea
                  v-model="candidateForm.visi"
                  rows="2"
                  placeholder="Visi utama yang diperjuangkan paslon..."
                  class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-[#582be8] outline-none"
                ></textarea>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Misi Calon (1 baris per butir)</label>
                  <textarea
                    v-model="candidateForm.misiText"
                    rows="3"
                    placeholder="Misi butir 1&#10;Misi butir 2&#10;Misi butir 3"
                    class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-[#582be8] outline-none"
                  ></textarea>
                </div>

                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Pilar Program Kerja (1 baris per pilar)</label>
                  <textarea
                    v-model="candidateForm.pillarsText"
                    rows="3"
                    placeholder="Digitalisasi Ormawa Kampus&#10;Layanan Advokasi 24/7&#10;Pemerataan Dana Riset"
                    class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-[#582be8] outline-none"
                  ></textarea>
                </div>
              </div>
            </form>

            <!-- Footer Action Buttons -->
            <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
              <button
                type="button"
                @click="showCandidateModal = false"
                class="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                @click="saveCandidateForm"
                class="px-5 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-md shadow-purple-600/25 transition cursor-pointer"
              >
                {{ candidateModalMode === 'create' ? 'Simpan Data Kandidat' : 'Perbarui Kandidat' }}
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ══════════════════════════════════════════════════════════════════
         MODAL: DETAIL PROFIL & BERKAS KANDIDAT
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div v-if="showDetailCandidateModal && selectedDetailCandidate" class="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" @click="showDetailCandidateModal = false"></div>

          <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            <!-- Header with Color Bar -->
            <div
              class="p-6 text-white relative overflow-hidden"
              :style="{ backgroundColor: selectedDetailCandidate.color || '#582be8' }"
            >
              <div class="flex items-start justify-between relative z-10">
                <div class="flex items-center gap-3">
                  <span class="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-md text-white text-2xl font-black flex items-center justify-center border border-white/30">
                    {{ selectedDetailCandidate.ballotNumber }}
                  </span>
                  <div>
                    <span class="text-[10px] font-mono uppercase tracking-wider text-white/80 font-bold">
                      {{ selectedDetailCandidate.type === 'pair' ? 'Pasangan Calon Resmi' : 'Kandidat Independen Resmi' }}
                    </span>
                    <h3 class="text-xl font-extrabold text-white">{{ selectedDetailCandidate.name }}</h3>
                    <p class="text-xs text-white/90 italic mt-0.5">{{ selectedDetailCandidate.tagline }}</p>
                  </div>
                </div>

                <button
                  type="button"
                  @click="showDetailCandidateModal = false"
                  class="w-8 h-8 rounded-lg bg-black/20 text-white hover:bg-black/40 flex items-center justify-center transition"
                >
                  <i class="fa-solid fa-xmark text-[16px]" aria-hidden="true"></i>
                </button>
              </div>

              <!-- Status Pills Header -->
              <div class="mt-4 flex flex-wrap items-center gap-2 relative z-10">
                <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white text-slate-900 shadow-sm">
                  {{ selectedDetailCandidate.status }}
                </span>
                <span
                  :class="[
                    'px-2.5 py-0.5 rounded-full text-[11px] font-bold shadow-sm flex items-center gap-1',
                    selectedDetailCandidate.isInBallot ? 'bg-emerald-400 text-emerald-950' : 'bg-amber-300 text-amber-950'
                  ]"
                >
                  <i :class="[selectedDetailCandidate.isInBallot ? 'fa-solid fa-check-to-slot' : 'fa-solid fa-hourglass-half', 'text-[11px]']" aria-hidden="true"></i>
                  {{ selectedDetailCandidate.isInBallot ? 'Sah di Bilik Suara' : 'Menunggu Penetapan' }}
                </span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/20 text-white">
                  {{ selectedDetailCandidate.coalition }}
                </span>
              </div>
            </div>

            <!-- Detail Content (Scrollable) -->
            <div class="p-6 overflow-y-auto space-y-5 text-xs flex-1">
              <!-- Profil Calon Ketua & Wakil -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div class="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
                  <div class="flex items-center justify-between">
                    <span class="font-mono text-[10px] text-[#582be8] font-bold uppercase">
                      {{ selectedDetailCandidate.type === 'pair' ? 'Calon Ketua' : 'Kandidat Utama' }}
                    </span>
                    <span v-if="selectedDetailCandidate.leadCandidate.gpa" class="font-bold text-emerald-700 bg-emerald-100/70 px-1.5 py-0.5 rounded text-[10px]">
                      IPK {{ selectedDetailCandidate.leadCandidate.gpa.toFixed(2) }}
                    </span>
                  </div>
                  <p class="text-sm font-bold text-slate-900">{{ selectedDetailCandidate.leadCandidate.name }}</p>
                  <p class="text-slate-600 font-mono">NIM: {{ selectedDetailCandidate.leadCandidate.nim }}</p>
                  <p class="text-slate-500">{{ selectedDetailCandidate.leadCandidate.major }} · {{ selectedDetailCandidate.leadCandidate.faculty }}</p>
                </div>

                <div v-if="selectedDetailCandidate.type === 'pair' && selectedDetailCandidate.viceCandidate" class="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
                  <div class="flex items-center justify-between">
                    <span class="font-mono text-[10px] text-[#582be8] font-bold uppercase">Calon Wakil Ketua</span>
                    <span v-if="selectedDetailCandidate.viceCandidate.gpa" class="font-bold text-emerald-700 bg-emerald-100/70 px-1.5 py-0.5 rounded text-[10px]">
                      IPK {{ selectedDetailCandidate.viceCandidate.gpa.toFixed(2) }}
                    </span>
                  </div>
                  <p class="text-sm font-bold text-slate-900">{{ selectedDetailCandidate.viceCandidate.name }}</p>
                  <p class="text-slate-600 font-mono">NIM: {{ selectedDetailCandidate.viceCandidate.nim }}</p>
                  <p class="text-slate-500">{{ selectedDetailCandidate.viceCandidate.major }} · {{ selectedDetailCandidate.viceCandidate.faculty }}</p>
                </div>
              </div>

              <!-- Visi & Misi -->
              <div class="space-y-3">
                <div>
                  <h4 class="font-bold text-slate-900 mb-1 text-xs">Visi Calon:</h4>
                  <p class="text-slate-600 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-100">
                    {{ selectedDetailCandidate.visi || 'Belum ada visi tercatat.' }}
                  </p>
                </div>

                <div v-if="selectedDetailCandidate.misi && selectedDetailCandidate.misi.length > 0">
                  <h4 class="font-bold text-slate-900 mb-1 text-xs">Misi Calon:</h4>
                  <ul class="space-y-1.5 bg-slate-50 p-3 rounded-xl border border-slate-100">
                    <li v-for="(m, idx) in selectedDetailCandidate.misi" :key="idx" class="flex items-start gap-2 text-slate-600">
                      <span class="font-mono font-bold text-[#582be8] text-[11px]">{{ idx + 1 }}.</span>
                      <span>{{ m }}</span>
                    </li>
                  </ul>
                </div>
              </div>

              <!-- Pilar Program Kerja -->
              <div v-if="selectedDetailCandidate.pillars && selectedDetailCandidate.pillars.length > 0">
                <h4 class="font-bold text-slate-900 mb-1.5 text-xs">Pilar Program Kerja Strategis:</h4>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div
                    v-for="(p, idx) in selectedDetailCandidate.pillars"
                    :key="idx"
                    class="p-2.5 rounded-lg border border-slate-200 bg-white flex items-center gap-2"
                  >
                    <i class="fa-solid fa-circle-check text-emerald-600 text-[15px]" aria-hidden="true"></i>
                    <span class="font-medium text-slate-800">{{ p }}</span>
                  </div>
                </div>
              </div>

              <!-- Dokumen Persyaratan -->
              <div v-if="selectedDetailCandidate.documents && selectedDetailCandidate.documents.length > 0">
                <h4 class="font-bold text-slate-900 mb-1.5 text-xs">Status Kelengkapan Berkas KPU:</h4>
                <div class="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
                  <div
                    v-for="(doc, idx) in selectedDetailCandidate.documents"
                    :key="idx"
                    class="p-3 flex items-center justify-between"
                  >
                    <span class="font-medium text-slate-800">{{ doc.name }}</span>
                    <span
                      :class="[
                        'px-2 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1',
                        doc.status === 'valid' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                      ]"
                    >
                      <i :class="[doc.status === 'valid' ? 'fa-solid fa-check' : 'fa-regular fa-clock', 'text-[11px]']" aria-hidden="true"></i>
                      {{ doc.note || (doc.status === 'valid' ? 'Memenuhi' : 'Menunggu Verifikasi') }}
                    </span>
                  </div>
                </div>
              </div>

              <!-- Audit Meta -->
              <div class="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
                <span>Perolehan Suara: <strong class="text-slate-700 font-mono">{{ selectedDetailCandidate.votesCount.toLocaleString() }} Suara</strong></span>
                <span>ID: {{ selectedDetailCandidate.id }}</span>
              </div>
            </div>

            <!-- Footer -->
            <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <button
                type="button"
                @click="showDetailCandidateModal = false"
                class="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 transition cursor-pointer"
              >
                Tutup
              </button>

              <button
                type="button"
                @click="showDetailCandidateModal = false; openEditCandidateModal(selectedDetailCandidate)"
                class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-md transition cursor-pointer"
              >
                <i class="fa-solid fa-pen-to-square text-[14px]" aria-hidden="true"></i>
                <span>Edit Data Calon Ini</span>
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ══════════════════════════════════════════════════════════════════
         MODAL: KONFIRMASI HAPUS KANDIDAT (DENGAN PROTEKSI ATURAN BISNIS)
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div v-if="showDeleteCandidateModal && candidateToDelete" class="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" @click="showDeleteCandidateModal = false"></div>

          <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden">
            <div class="p-6 text-center">
              <!-- Icon -->
              <div
                :class="[
                  'w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4',
                  deleteValidation.allowed ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-600'
                ]"
              >
                <i :class="[deleteValidation.allowed ? 'fa-solid fa-trash' : 'fa-solid fa-ban', 'text-[26px]']" aria-hidden="true"></i>
              </div>

              <!-- Title -->
              <h3 class="text-base font-bold text-slate-900">
                {{ deleteValidation.allowed ? 'Cabut Keikutsertaan Kandidat?' : 'Pencabutan Ditolak Sistem' }}
              </h3>

              <!-- Condition: Not Allowed (Business Rule Block) -->
              <div v-if="!deleteValidation.allowed" class="mt-3 space-y-3 text-left">
                <div class="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs leading-relaxed flex items-start gap-2.5">
                  <i class="fa-solid fa-gavel text-red-600 text-[18px] shrink-0 mt-0.5" aria-hidden="true"></i>
                  <div>
                    <strong class="block mb-1 font-bold">Aturan Bisnis KPU Berlaku:</strong>
                    {{ deleteValidation.reason }}
                  </div>
                </div>
                <p class="text-[11px] text-slate-400 text-center">
                  Data calon terlindungi oleh aturan integritas pemilihan digital A-Voting.
                </p>
              </div>

              <!-- Condition: Allowed -->
              <div v-else class="mt-2 text-xs text-slate-500 leading-relaxed space-y-2 text-left">
                <p>
                  Apakah Anda yakin ingin mencabut keikutsertaan calon <strong class="text-slate-900">{{ candidateToDelete.name }}</strong> (Nomor Urut <strong class="text-slate-900 font-mono">#{{ candidateToDelete.ballotNumber }}</strong>) dari agenda pemilihan <strong>#{{ currentElection.id }}</strong>?
                </p>
                <div class="p-3 bg-purple-50 rounded-xl border border-purple-100 text-[11px] text-purple-900 leading-relaxed">
                  <strong>Informasi Master Data:</strong> Profil master kandidat ini tetap tersimpan aman di database dan tidak akan terhapus. Keikutsertaan kandidat di pemilihan lain juga tidak terpengaruh.
                </div>
              </div>
            </div>

            <!-- Footer Buttons -->
            <div class="px-6 pb-6 flex items-center gap-3">
              <button
                type="button"
                @click="showDeleteCandidateModal = false"
                class="flex-1 px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition cursor-pointer"
              >
                {{ deleteValidation.allowed ? 'Batal' : 'Tutup' }}
              </button>

              <button
                v-if="deleteValidation.allowed"
                type="button"
                @click="confirmDeleteCandidate"
                class="flex-1 px-4 py-2.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-md shadow-red-600/25 transition cursor-pointer"
              >
                Ya, Cabut dari Pemilihan
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ══════════════════════════════════════════════════════════════════
         MODAL: KONFIRMASI HAPUS AGENDA PEMILIHAN
    ═══════════════════════════════════════════════════════════════════ -->
    <DeleteElectionModal
      v-model="showDeleteDraftModal"
      :election="currentElection ? { id: currentElection.id, name: currentElection.name, status: currentElection.status } : null"
      @deleted="handleElectionDeleted"
    />

    <!-- ══════════════════════════════════════════════════════════════════
         MODAL: KONFIRMASI TUTUP PEMILIHAN (SELESAI)
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div v-if="showCloseElectionModal && currentElection" class="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" @click="showCloseElectionModal = false"></div>

          <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden">
            <div class="p-6 text-center">
              <div class="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-4">
                <i class="fa-solid fa-lock text-[26px]" aria-hidden="true"></i>
              </div>

              <h3 class="text-base font-bold text-slate-900">Tutup Pemungutan Suara?</h3>
              <p class="text-xs text-slate-500 mt-2 leading-relaxed">
                Apakah Anda yakin ingin menutup pemilihan <strong class="text-slate-900">{{ currentElection.name }}</strong> (<span class="font-mono text-slate-700 font-semibold">#{{ currentElection.id }}</span>)?
              </p>

              <div class="p-3 bg-amber-50 rounded-xl border border-amber-200 mt-3.5 text-[11px] text-amber-900 text-left space-y-1">
                <div class="flex items-start gap-1.5 font-bold">
                  <i class="fa-solid fa-circle-info text-[14px] text-amber-700 shrink-0 mt-0.5" aria-hidden="true"></i>
                  <span>Dampak Penutupan Pemilihan:</span>
                </div>
                <ul class="list-disc pl-5 space-y-0.5 text-amber-800">
                  <li>Status operasional akan beralih menjadi <strong>Selesai</strong>.</li>
                  <li>Bilik suara pemilih akan ditutup dan tidak dapat menerima suara lagi.</li>
                  <li>Penetapan pemilihan aktif di portal pemilih akan dilepas.</li>
                  <li>Status <strong>Selesai</strong> bersifat terminal dan tidak dapat dibuka kembali.</li>
                </ul>
              </div>

              <div v-if="closeElectionError" class="mt-3 p-3 bg-red-50 rounded-xl border border-red-200 text-xs text-red-700 text-left">
                {{ closeElectionError }}
              </div>
            </div>

            <div class="px-6 pb-6 flex items-center gap-3">
              <button
                type="button"
                @click="showCloseElectionModal = false"
                class="flex-1 px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                @click="confirmCloseElection"
                class="flex-1 px-4 py-2.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-md shadow-red-600/25 transition cursor-pointer"
              >
                Ya, Tutup Pemilihan
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ══════════════════════════════════════════════════════════════════
         TOAST NOTIFICATION POPUP
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div
          v-if="showToast"
          class="fixed bottom-6 right-6 z-50 max-w-sm bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-3 border border-slate-700 text-xs"
        >
          <i class="fa-solid fa-circle-check text-emerald-400 text-[18px] shrink-0" aria-hidden="true"></i>
          <span class="flex-1 leading-snug">{{ toastMessage }}</span>
          <button @click="showToast = false" class="text-slate-400 hover:text-white shrink-0">
            <i class="fa-solid fa-xmark text-[14px]" aria-hidden="true"></i>
          </button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.modal-fade-enter-active,
.modal-fade-leave-active {
  transition: opacity 0.2s ease;
}

.modal-fade-enter-active .relative,
.modal-fade-leave-active .relative {
  transition: transform 0.2s ease, opacity 0.2s ease;
}

.modal-fade-enter-from,
.modal-fade-leave-to {
  opacity: 0;
}

.modal-fade-enter-from .relative,
.modal-fade-leave-to .relative {
  transform: scale(0.96) translateY(8px);
  opacity: 0;
}
</style>
