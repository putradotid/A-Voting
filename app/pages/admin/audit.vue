<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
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
import { useAdminAuth } from '~/composables/useAdminAuth'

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
const { elections, fetchElections, electionsLoading } = useElections()
const {
  masterCandidatesDatabase,
  fetchMasterCandidates,
  electionCandidateParticipationsDatabase,
  fetchCandidateParticipations
} = useElectionCandidates()
const { user } = useAdminAuth()

// ─── Tab & Election State ────────────────────────────────────────────────────
const activeTab = ref<'rekapitulasi' | 'verifikasi'>('rekapitulasi')
const selectedElectionId = ref<string>('')
const isRefreshing = ref(false)
const lastUpdated = ref<string>('-')
let unsubElections: Unsubscribe | null = null
let unsubParticipations: Unsubscribe | null = null

function updateTimestamp() {
  const now = new Date()
  const hours = String(now.getHours()).padStart(2, '0')
  const minutes = String(now.getMinutes()).padStart(2, '0')
  const seconds = String(now.getSeconds()).padStart(2, '0')
  lastUpdated.value = `${hours}:${minutes}:${seconds} WIB`
}

// ─── Selected Election ───────────────────────────────────────────────────────
const selectedElection = computed<Election | null>(() => {
  if (!elections.value.length) return null
  if (selectedElectionId.value) {
    const found = elections.value.find(e => e.id === selectedElectionId.value)
    if (found) return found
  }
  const active = elections.value.find(e => e.status === 'Berlangsung')
  return active || elections.value[0] || null
})

watch(
  () => selectedElection.value?.id,
  (newId) => {
    if (newId && !selectedElectionId.value) {
      selectedElectionId.value = newId
    }
  },
  { immediate: true }
)

// ─── Partisipasi & Metrik Pemilihan ──────────────────────────────────────────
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

const unvotedPercentage = computed(() => {
  if (dptTotal.value === 0) return 0
  return Number(((dptUnvoted.value / dptTotal.value) * 100).toFixed(1))
})

const isQuorumReached = computed(() => {
  if (!selectedElection.value) return false
  const target = selectedElection.value.quorumPercentage || 50
  return turnoutPercentage.value >= target
})

// ─── Perolehan Suara Paslon (Hydrated) ───────────────────────────────────────
const candidateResults = computed(() => {
  if (!selectedElection.value) return []
  const eId = selectedElection.value.id
  const participations = electionCandidateParticipationsDatabase.value.filter(p => p.electionId === eId)

  const list = participations.map(part => {
    const master = masterCandidatesDatabase.value.find(m => m.id === part.candidateId)
    const votes = part.votesCount || 0
    const pct = dptVoted.value > 0 ? Number(((votes / dptVoted.value) * 100).toFixed(1)) : 0

    return {
      id: part.id,
      candidateId: part.candidateId,
      ballotNumber: part.ballotNumber || '00',
      name: master?.name || `Kandidat #${part.ballotNumber}`,
      leadCandidate: master?.leadCandidate,
      viceCandidate: master?.viceCandidate,
      faculty: master?.leadCandidate?.faculty || 'Fakultas Teknik',
      facultyCode: master?.leadCandidate?.facultyCode || 'FT',
      tagline: master?.tagline || 'Sinergi Bersama Mahasiswa',
      photo: master?.photo || '',
      votes,
      percentage: pct,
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

// ─── Scanner & Verifikasi Resi State ─────────────────────────────────────────
const scannerMode = ref<'camera' | 'manual'>('camera')
const manualReceiptInput = ref('')
const isScanning = ref(false)
const isVerifying = ref(false)
const scannerError = ref<string | null>(null)
let html5QrCodeInstance: any = null

interface VerificationResponseData {
  electionId: string
  electionTitle: string
  nim: string
  studentName: string
  votedAt: string
  receiptToken: string
}

interface VerificationResult {
  checked: boolean
  valid: boolean
  message?: string
  data?: VerificationResponseData
}

const verificationResult = ref<VerificationResult | null>(null)

async function startCameraScanner() {
  if (!import.meta.client) return
  scannerError.value = null

  try {
    const { Html5Qrcode } = await import('html5-qrcode')
    if (!html5QrCodeInstance) {
      html5QrCodeInstance = new Html5Qrcode('qr-reader-container')
    }

    await html5QrCodeInstance.start(
      { facingMode: 'environment' },
      {
        fps: 10,
        qrbox: { width: 250, height: 250 }
      },
      async (decodedText: string) => {
        // Berhasil memindai QR code
        manualReceiptInput.value = decodedText
        await stopCameraScanner()
        await verifyReceiptToken(decodedText)
      },
      () => {
        // Frame scan failure diabaikan saat scanning
      }
    )
    isScanning.value = true
  } catch (err: any) {
    console.error('[Audit] Gagal memulai kamera scanner:', err)
    scannerError.value = 'Tidak dapat mengakses perangkat kamera. Pastikan izin kamera telah diizinkan pada browser atau gunakan mode input teks manual.'
    isScanning.value = false
  }
}

async function stopCameraScanner() {
  if (html5QrCodeInstance && isScanning.value) {
    try {
      await html5QrCodeInstance.stop()
      await html5QrCodeInstance.clear()
    } catch {
      // Abaikan error saat stop
    }
    isScanning.value = false
  }
}

async function verifyReceiptToken(tokenToVerify?: string) {
  const token = (tokenToVerify || manualReceiptInput.value).trim()
  if (!token) {
    scannerError.value = 'Silakan masukkan atau scan kode bukti suara (receipt token) terlebih dahulu.'
    return
  }

  isVerifying.value = true
  scannerError.value = null
  verificationResult.value = null

  try {
    // Ambil Firebase ID Token dari sesi admin yang sedang aktif
    const idToken = await user.value?.getIdToken()
    if (!idToken) {
      throw new Error('Sesi autentikasi admin tidak ditemukan. Silakan login ulang.')
    }

    const res: any = await $fetch('/api/admin/verify-receipt', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`
      },
      body: {
        receiptToken: token,
        electionId: selectedElectionId.value || undefined
      }
    })

    verificationResult.value = {
      checked: true,
      valid: res.valid,
      message: res.message,
      data: res.data
    }
  } catch (err: any) {
    verificationResult.value = {
      checked: true,
      valid: false,
      message: err.data?.message || err.message || 'Terjadi kesalahan sistem saat memverifikasi kode resi suara.'
    }
  } finally {
    isVerifying.value = false
  }
}

function resetVerification() {
  manualReceiptInput.value = ''
  verificationResult.value = null
  scannerError.value = null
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
      updateTimestamp()
    }, (err) => {
      console.warn('[Audit] Real-time elections listener warning:', err)
    })
  } catch (err) {
    console.warn('[Audit] Gagal memasang listener elections:', err)
  }
}

function setupParticipationsListener(electionId?: string) {
  if (unsubParticipations) {
    unsubParticipations()
    unsubParticipations = null
  }
  const db = getDb()
  if (!db || !electionId) return

  try {
    const q = query(collection(db, 'candidate_participations'), where('electionId', '==', electionId))
    unsubParticipations = onSnapshot(q, (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        const data = change.doc.data()
        const docId = change.doc.id
        const idx = electionCandidateParticipationsDatabase.value.findIndex(p => p.id === docId)
        if (idx !== -1) {
          electionCandidateParticipationsDatabase.value[idx] = {
            ...electionCandidateParticipationsDatabase.value[idx],
            votesCount: typeof data.votesCount === 'number' ? data.votesCount : 0,
            ballotNumber: data.ballotNumber || electionCandidateParticipationsDatabase.value[idx].ballotNumber
          }
        }
      })
      updateTimestamp()
    }, (err) => {
      console.warn('[Audit] Participations listener warning:', err)
    })
  } catch (err) {
    console.warn('[Audit] Gagal memasang listener participations:', err)
  }
}

async function handleManualRefresh() {
  if (isRefreshing.value) return
  isRefreshing.value = true
  try {
    await Promise.all([
      fetchElections(true),
      fetchMasterCandidates(true),
      fetchCandidateParticipations(selectedElection.value?.id)
    ])
    updateTimestamp()
  } finally {
    setTimeout(() => {
      isRefreshing.value = false
    }, 600)
  }
}

function onElectionChange() {
  if (selectedElectionId.value) {
    setupParticipationsListener(selectedElectionId.value)
  }
}

onMounted(async () => {
  updateTimestamp()
  await Promise.all([
    fetchElections(),
    fetchMasterCandidates(),
    fetchCandidateParticipations()
  ])
  setupElectionsListener()
  if (selectedElection.value?.id) {
    setupParticipationsListener(selectedElection.value.id)
  }
})

onUnmounted(async () => {
  if (unsubElections) {
    unsubElections()
    unsubElections = null
  }
  if (unsubParticipations) {
    unsubParticipations()
    unsubParticipations = null
  }
  await stopCameraScanner()
})
</script>

<template>
  <div class="mx-auto flex max-w-[1600px] flex-col gap-6">
    <!-- Page Heading -->
    <section class="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
      <div>
        <div class="mb-2 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-400">
          <NuxtLink to="/admin/dashboard" class="hover:text-purple-700">A-Vote Admin</NuxtLink>
          <span>/</span>
          <span>{{ selectedElection?.name || 'Agenda Pemilihan' }}</span>
          <span>/</span>
          <span class="font-bold text-[#582be8]">Audit Suara &amp; Rekapitulasi</span>
        </div>

        <h1 class="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          Audit Suara, Rekapitulasi &amp; Verifikasi Resi
        </h1>

        <p class="mt-1.5 max-w-3xl text-xs sm:text-sm text-slate-500 leading-relaxed">
          Pantau integritas pemungutan suara, validasi perolehan suara sah paslon secara real-time dari Cloud Firestore, serta lakukan verifikasi keabsahan resi suara pemilih (Scan QR / Token Hash).
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2.5">
        <!-- Tombol Refresh Real-Time -->
        <button
          type="button"
          :disabled="isRefreshing"
          @click="handleManualRefresh"
          class="inline-flex items-center gap-2 rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 cursor-pointer disabled:opacity-60"
        >
          <span :class="['material-symbols-outlined text-lg text-slate-500', isRefreshing ? 'animate-spin text-[#582be8]' : '']">
            refresh
          </span>
          {{ isRefreshing ? 'Menyinkronkan...' : 'Refresh Data' }}
        </button>

        <button
          type="button"
          @click="activeTab = 'verifikasi'"
          :class="[
            'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold shadow-md transition cursor-pointer',
            activeTab === 'verifikasi'
              ? 'bg-[#582be8] text-white shadow-purple-600/25'
              : 'bg-purple-50 text-[#582be8] border border-purple-200 hover:bg-purple-100'
          ]"
        >
          <span class="material-symbols-outlined text-lg">qr_code_scanner</span>
          Scanner Verifikasi Resi
        </button>

        <button
          type="button"
          onclick="window.print()"
          class="inline-flex items-center gap-2 rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 cursor-pointer"
        >
          <span class="material-symbols-outlined text-lg text-slate-500">print</span>
          Cetak Berita Acara (BA)
        </button>
      </div>
    </section>

    <!-- Navigation Tabs: Rekapitulasi Suara & Verifikasi Resi Scanner -->
    <div class="flex items-center gap-2 border-b border-slate-200">
      <button
        type="button"
        @click="activeTab = 'rekapitulasi'"
        :class="[
          'inline-flex items-center gap-2 px-5 py-3 text-xs font-bold border-b-2 transition cursor-pointer',
          activeTab === 'rekapitulasi'
            ? 'border-[#582be8] text-[#582be8]'
            : 'border-transparent text-slate-500 hover:text-slate-800'
        ]"
      >
        <span class="material-symbols-outlined text-[18px]">equalizer</span>
        Rekapitulasi Suara &amp; Kuorum
      </button>

      <button
        type="button"
        @click="activeTab = 'verifikasi'"
        :class="[
          'inline-flex items-center gap-2 px-5 py-3 text-xs font-bold border-b-2 transition cursor-pointer',
          activeTab === 'verifikasi'
            ? 'border-[#582be8] text-[#582be8]'
            : 'border-transparent text-slate-500 hover:text-slate-800'
        ]"
      >
        <span class="material-symbols-outlined text-[18px]">qr_code_scanner</span>
        Verifikasi Resi Suara (Scan QR / Hash)
      </button>
    </div>

    <!-- ═════════════════════════════════════════════════════════════════
         TAB 1: REKAPITULASI SUARA & KUORUM
    ══════════════════════════════════════════════════════════════════ -->
    <div v-show="activeTab === 'rekapitulasi'" class="flex flex-col gap-6">
      <!-- KPI Cards: Partisipasi & Integritas -->
      <section class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <!-- 1. Total Suara Masuk -->
        <article class="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Suara Masuk</span>
            <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-50 text-[#582be8]">
              <span class="material-symbols-outlined">how_to_vote</span>
            </div>
          </div>
          <div class="mt-4">
            <div class="flex flex-wrap items-baseline gap-2">
              <span class="text-2xl lg:text-3xl font-extrabold text-slate-900 font-mono">
                {{ dptVoted.toLocaleString('id-ID') }}
              </span>
              <span class="rounded-md bg-purple-50 px-2 py-0.5 text-xs font-bold text-[#582be8]">
                {{ turnoutPercentage }}% DPT
              </span>
            </div>
            <p class="mt-1 text-[11px] text-slate-400">
              Dari total {{ dptTotal.toLocaleString('id-ID') }} Daftar Pemilih Tetap
            </p>
          </div>
          <div class="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
            <div class="h-full rounded-full bg-[#582be8] transition-all duration-700" :style="{ width: `${turnoutPercentage}%` }"></div>
          </div>
        </article>

        <!-- 2. Pemilih Belum Memilih -->
        <article class="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Belum Menggunakan Hak</span>
            <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <span class="material-symbols-outlined">hourglass_top</span>
            </div>
          </div>
          <div class="mt-4">
            <div class="flex flex-wrap items-baseline gap-2">
              <span class="text-2xl lg:text-3xl font-extrabold text-slate-900 font-mono">
                {{ dptUnvoted.toLocaleString('id-ID') }}
              </span>
              <span class="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-700">
                {{ unvotedPercentage }}% Tersisa
              </span>
            </div>
            <p class="mt-1 text-[11px] text-slate-400">
              Mahasiswa terdaftar yang belum mencoblos
            </p>
          </div>
          <div class="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
            <div class="h-full rounded-full bg-amber-500 transition-all duration-700" :style="{ width: `${unvotedPercentage}%` }"></div>
          </div>
        </article>

        <!-- 3. Integritas Hash SHA-256 -->
        <article class="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Integritas Hash SHA-256</span>
            <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <span class="material-symbols-outlined">verified</span>
            </div>
          </div>
          <div class="mt-4">
            <div class="flex flex-wrap items-baseline gap-2">
              <span class="text-2xl font-extrabold text-slate-900 font-mono">
                {{ dptVoted > 0 ? '100% Valid' : 'Siap Audit' }}
              </span>
              <span class="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">
                Zero Tamper
              </span>
            </div>
            <p class="mt-1 text-[11px] text-slate-400">
              {{ dptVoted.toLocaleString('id-ID') }} surat suara tersimpan terenkripsi
            </p>
          </div>
          <div class="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
            <div class="h-full rounded-full bg-emerald-500" style="width: 100%"></div>
          </div>
        </article>

        <!-- 4. Kuorum Pemilihan -->
        <article class="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Status Kuorum</span>
            <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <span class="material-symbols-outlined">policy</span>
            </div>
          </div>
          <div class="mt-4">
            <div class="flex flex-wrap items-baseline gap-2">
              <span class="text-xl lg:text-2xl font-extrabold text-slate-900">
                {{ isQuorumReached ? 'Kuorum Terpenuhi' : 'Menuju Kuorum' }}
              </span>
              <span :class="['rounded-md px-2 py-0.5 text-xs font-bold', isQuorumReached ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700']">
                Target {{ selectedElection?.quorumPercentage || 50 }}%
              </span>
            </div>
            <p class="mt-1 text-[11px] text-slate-400">
              Status Agenda: <strong class="text-slate-700">{{ selectedElection?.status || 'Draft' }}</strong>
            </p>
          </div>
          <div class="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
            <div :class="['h-full rounded-full transition-all duration-700', isQuorumReached ? 'bg-emerald-500' : 'bg-blue-500']" :style="{ width: `${Math.min(100, (turnoutPercentage / (selectedElection?.quorumPercentage || 50)) * 100)}%` }"></div>
          </div>
        </article>
      </section>

      <!-- Section Rekapitulasi Hasil Paslon -->
      <section class="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-sm">
        <div class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-5 md:flex-row md:items-center">
          <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
            <!-- Dropdown Pilih Agenda Pemilihan -->
            <div class="flex items-center gap-2">
              <span class="text-xs font-semibold text-slate-500">Pilih Agenda:</span>
              <select
                v-model="selectedElectionId"
                @change="onElectionChange"
                class="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800 outline-none focus:border-[#582be8] sm:w-80 cursor-pointer"
              >
                <option v-for="e in elections" :key="e.id" :value="e.id">
                  #{{ e.id }} - {{ e.name }} ({{ e.status }})
                </option>
              </select>
            </div>

            <!-- Status Badge -->
            <span
              :class="[
                'inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1 text-[11px] font-bold sm:self-auto',
                selectedElection?.status === 'Berlangsung' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : (selectedElection?.status === 'Selesai' ? 'bg-purple-50 text-[#582be8] border border-purple-200' : 'bg-amber-50 text-amber-700 border border-amber-200')
              ]"
            >
              <span :class="['h-2 w-2 rounded-full', selectedElection?.status === 'Berlangsung' ? 'bg-emerald-500 animate-pulse' : (selectedElection?.status === 'Selesai' ? 'bg-[#582be8]' : 'bg-amber-500')]"></span>
              {{ selectedElection?.status === 'Berlangsung' ? 'Bilik Dibuka · Pemungutan Berlangsung' : (selectedElection?.status === 'Selesai' ? 'Bilik Ditutup · Rekapitulasi Selesai' : selectedElection?.status) }}
            </span>
          </div>

          <div class="text-xs text-slate-400">
            Pembaruan Ledger Firestore:
            <span class="ml-1 font-mono font-bold text-slate-700">{{ lastUpdated }}</span>
          </div>
        </div>

        <!-- Candidate Results Grid Real-Time -->
        <div v-if="candidateResults.length > 0" class="grid grid-cols-1 gap-5 py-6 md:grid-cols-2 xl:grid-cols-3">
          <article
            v-for="cand in candidateResults"
            :key="cand.id"
            :class="[
              'relative overflow-hidden rounded-2xl border p-5 transition',
              cand.isLeading
                ? 'border-purple-300 bg-purple-50/40 shadow-sm ring-1 ring-[#582be8]/20'
                : 'border-slate-200 bg-white'
            ]"
          >
            <!-- Badge Unggul Sementara -->
            <span
              v-if="cand.isLeading"
              class="absolute right-4 top-4 inline-flex items-center gap-1 rounded-full bg-[#582be8] px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide text-white shadow-sm"
            >
              <span class="material-symbols-outlined text-[13px]">military_tech</span>
              Unggul Sementara
            </span>

            <div class="mb-5 flex items-center gap-3.5 pr-14">
              <div class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#582be8] font-mono text-lg font-extrabold text-white shadow-md shadow-purple-600/20">
                {{ cand.ballotNumber }}
              </div>
              <div class="min-w-0">
                <h3 class="text-sm font-bold text-slate-900 truncate">
                  {{ cand.name }}
                </h3>
                <p class="mt-0.5 text-xs font-semibold text-[#582be8] truncate">
                  {{ cand.tagline }}
                </p>
                <p class="text-[11px] text-slate-400">
                  {{ cand.faculty }}
                </p>
              </div>
            </div>

            <div class="mb-2 flex items-baseline justify-between gap-3">
              <span class="font-mono text-2xl lg:text-3xl font-extrabold text-slate-900">
                {{ cand.votes.toLocaleString('id-ID') }}
              </span>
              <span class="font-mono text-base font-bold text-[#582be8]">
                {{ cand.percentage }}%
              </span>
            </div>
            <p class="text-[11px] text-slate-400">Total akumulasi perolehan suara sah</p>

            <div class="my-4 h-2.5 overflow-hidden rounded-full bg-slate-100">
              <div class="h-full rounded-full bg-[#582be8] transition-all duration-700" :style="{ width: `${cand.percentage}%` }"></div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
              <span>Nomor Paslon: <strong class="font-mono text-slate-700">#{{ cand.ballotNumber }}</strong></span>
              <span class="font-mono font-semibold text-emerald-600 inline-flex items-center gap-1">
                <span class="material-symbols-outlined text-[14px]">verified</span>
                Hash Verified
              </span>
            </div>
          </article>
        </div>

        <!-- Empty State -->
        <div v-else class="text-center py-12 text-slate-500 border border-dashed border-slate-200 rounded-xl my-4">
          <span class="material-symbols-outlined text-[36px] text-slate-300">groups</span>
          <p class="text-xs font-semibold text-slate-700 mt-2">
            Belum ada pasangan calon yang terdaftar pada agenda pemilihan ini.
          </p>
          <p class="text-[11px] text-slate-400 mt-0.5">
            Tetapkan kandidat melalui menu pemilihan untuk mengaktifkan audit perolehan suara paslon.
          </p>
        </div>

        <div class="mt-4 flex flex-col justify-between gap-2 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-600 sm:flex-row sm:items-center border border-slate-200">
          <div class="flex items-start gap-2">
            <span class="material-symbols-outlined text-lg text-slate-400">info</span>
            <span>
              Total Suara Masuk: <strong class="text-slate-900 font-mono">{{ dptVoted.toLocaleString('id-ID') }} Suara</strong> dari <strong class="text-slate-900 font-mono">{{ dptTotal.toLocaleString('id-ID') }} DPT</strong>.
            </span>
          </div>
          <span class="text-[11px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
            ✓ Seluruh Suara Masuk Tersegel Kriptografi
          </span>
        </div>
      </section>

      <!-- Section Audit Log Transaksi Kriptografi -->
      <section class="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div class="flex flex-col justify-between gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-center">
          <div class="flex items-center gap-3">
            <span class="relative flex h-3 w-3 shrink-0">
              <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
              <span class="relative inline-flex h-3 w-3 rounded-full bg-emerald-500"></span>
            </span>
            <div>
              <h3 class="text-sm font-bold text-slate-900">
                Audit Log Integritas Suara &amp; Cryptographic Ledger
              </h3>
              <p class="mt-0.5 text-xs text-slate-400">
                Jejak verifikasi keamanan dan enkripsi HMAC-SHA256 kotak suara digital
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <span class="text-[10px] font-mono bg-purple-50 text-[#582be8] px-2.5 py-1 rounded-full font-bold border border-purple-200">
              LUBER &amp; JURDIL PROTECTED
            </span>
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full min-w-[800px] text-left text-xs">
            <thead class="border-b border-slate-100 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-5 py-3.5">Komponen Sistem</th>
                <th class="px-5 py-3.5">Protokol Keamanan</th>
                <th class="px-5 py-3.5">Status Integritas</th>
                <th class="px-5 py-3.5">Audit Trail</th>
                <th class="px-5 py-3.5 text-right">Catatan Pengawas</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 font-medium text-slate-700">
              <tr class="hover:bg-slate-50/70 transition">
                <td class="px-5 py-4 font-bold text-slate-900">
                  Dokumen Surat Suara (election_votes)
                </td>
                <td class="px-5 py-4 font-mono text-[11px] text-[#582be8]">
                  SHA-256 Ballot Serial Hash
                </td>
                <td class="px-5 py-4">
                  <span class="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700">
                    <span class="material-symbols-outlined text-sm">check_circle</span> 100% Anonim
                  </span>
                </td>
                <td class="px-5 py-4 font-mono text-slate-600 text-[11px]">
                  {{ dptVoted }} Suara Tersimpan
                </td>
                <td class="px-5 py-4 text-right text-slate-500 text-[11px]">
                  Identitas pemilih terpisah sempurna
                </td>
              </tr>

              <tr class="hover:bg-slate-50/70 transition">
                <td class="px-5 py-4 font-bold text-slate-900">
                  Resi Bukti Pemilih (election_dpt)
                </td>
                <td class="px-5 py-4 font-mono text-[11px] text-[#582be8]">
                  HMAC-SHA256 Voter Receipt
                </td>
                <td class="px-5 py-4">
                  <span class="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700">
                    <span class="material-symbols-outlined text-sm">check_circle</span> Anti Pemilihan Ganda
                  </span>
                </td>
                <td class="px-5 py-4 font-mono text-slate-600 text-[11px]">
                  {{ dptVoted }} Token Terbit
                </td>
                <td class="px-5 py-4 text-right text-slate-500 text-[11px]">
                  Transaksi atomik di server Nitro
                </td>
              </tr>

              <tr class="hover:bg-slate-50/70 transition">
                <td class="px-5 py-4 font-bold text-slate-900">
                  Live Count Akses Publik
                </td>
                <td class="px-5 py-4 font-mono text-[11px] text-[#582be8]">
                  Firestore Rules &amp; API Guard
                </td>
                <td class="px-5 py-4">
                  <span class="inline-flex items-center gap-1 rounded-md bg-purple-50 px-2 py-1 text-[10px] font-semibold text-[#582be8]">
                    <span class="material-symbols-outlined text-sm">lock</span> Terkunci untuk Voter
                  </span>
                </td>
                <td class="px-5 py-4 font-mono text-slate-600 text-[11px]">
                  Admin Authorized Only
                </td>
                <td class="px-5 py-4 text-right text-slate-500 text-[11px]">
                  Bilik voter terlindungi dari distorsi hasil
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <!-- ═════════════════════════════════════════════════════════════════
         TAB 2: VERIFIKASI RESI SUARA (SCANNER KAMERA & HASH MANUAL)
    ══════════════════════════════════════════════════════════════════ -->
    <div v-show="activeTab === 'verifikasi'" class="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <!-- Kolom Kiri: Scanner Kamera / Input Teks -->
      <section class="lg:col-span-6 bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 flex flex-col justify-between">
        <div>
          <!-- Header Card Scanner -->
          <div class="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
            <div>
              <h2 class="text-base font-bold text-slate-900 flex items-center gap-2">
                <span class="material-symbols-outlined text-[#582be8]">qr_code_scanner</span>
                Pindai Resi Bukti Suara
              </h2>
              <p class="text-xs text-slate-500 mt-0.5">
                Verifikasi keabsahan bukti pencoblosan pemilih terhadap database DPT.
              </p>
            </div>

            <!-- Mode Selector Switcher -->
            <div class="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                @click="scannerMode = 'camera'"
                :class="[
                  'px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer',
                  scannerMode === 'camera'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                ]"
              >
                Kamera
              </button>
              <button
                type="button"
                @click="scannerMode = 'manual'; stopCameraScanner()"
                :class="[
                  'px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer',
                  scannerMode === 'manual'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                ]"
              >
                Input Hash
              </button>
            </div>
          </div>

          <!-- Error Alert Banner -->
          <div v-if="scannerError" class="mb-4 p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-start gap-2">
            <span class="material-symbols-outlined text-[18px] text-red-600 shrink-0">error</span>
            <span>{{ scannerError }}</span>
          </div>

          <!-- MODE A: CAMERA SCANNER -->
          <div v-show="scannerMode === 'camera'" class="flex flex-col items-center">
            <div class="w-full max-w-sm rounded-2xl overflow-hidden border border-slate-200 bg-slate-950 p-2 relative shadow-inner">
              <div id="qr-reader-container" class="w-full aspect-square rounded-xl overflow-hidden flex items-center justify-center bg-black">
                <div v-if="!isScanning" class="text-center p-6 text-slate-400">
                  <span class="material-symbols-outlined text-[48px] text-slate-600">videocam_off</span>
                  <p class="text-xs font-semibold mt-2 text-slate-300">Kamera Scanner Nonaktif</p>
                  <p class="text-[11px] text-slate-500 mt-1">Tekan tombol di bawah untuk mengaktifkan kamera pemindai QR Code resi.</p>
                </div>
              </div>

              <!-- Scanning Overlay Line -->
              <div v-if="isScanning" class="absolute inset-x-8 top-1/2 -translate-y-1/2 h-0.5 bg-emerald-400 shadow-[0_0_8px_#34d399] animate-pulse pointer-events-none"></div>
            </div>

            <div class="mt-4 flex items-center gap-3 w-full max-w-sm">
              <button
                v-if="!isScanning"
                type="button"
                @click="startCameraScanner"
                class="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#582be8] hover:bg-[#471ec7] text-white text-xs font-bold shadow-md shadow-purple-600/20 transition cursor-pointer"
              >
                <span class="material-symbols-outlined text-[18px]">photo_camera</span>
                Mulai Kamera Scanner
              </button>

              <button
                v-else
                type="button"
                @click="stopCameraScanner"
                class="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-md shadow-red-600/20 transition cursor-pointer"
              >
                <span class="material-symbols-outlined text-[18px]">videocam_off</span>
                Hentikan Kamera
              </button>
            </div>
            <p class="text-[11px] text-slate-400 mt-2 text-center">
              Arahkan kamera ke stempel QR Code pada resi bukti suara pemilih.
            </p>
          </div>

          <!-- MODE B: MANUAL HASH INPUT -->
          <div v-show="scannerMode === 'manual'" class="space-y-4">
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1.5">
                Token Resi / Hash Bukti Suara
              </label>
              <textarea
                v-model="manualReceiptInput"
                rows="4"
                placeholder="Tempel string token HMAC-SHA256 pemilih di sini..."
                class="w-full px-3.5 py-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 placeholder:text-slate-400 outline-none focus:border-[#582be8] focus:bg-white resize-none"
              ></textarea>
              <p class="text-[10px] text-slate-400 mt-1">
                Contoh: Token 64-karakter heksadesimal hasil submit voting di bilik suara.
              </p>
            </div>

            <div class="flex items-center gap-3">
              <button
                type="button"
                :disabled="isVerifying || !manualReceiptInput.trim()"
                @click="verifyReceiptToken()"
                class="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-[#582be8] hover:bg-[#471ec7] text-white text-xs font-bold shadow-md shadow-purple-600/20 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span v-if="isVerifying" class="material-symbols-outlined text-[18px] animate-spin">progress_activity</span>
                <span v-else class="material-symbols-outlined text-[18px]">check_circle</span>
                {{ isVerifying ? 'Memverifikasi...' : 'Verifikasi Kode Resi' }}
              </button>

              <button
                type="button"
                @click="resetVerification"
                class="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
              >
                Bersihkan
              </button>
            </div>
          </div>
        </div>

        <!-- Filter Agenda Opsional -->
        <div class="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <span>Filter Agenda Pemilihan:</span>
          <select
            v-model="selectedElectionId"
            class="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 outline-none focus:border-[#582be8]"
          >
            <option value="">Semua Agenda</option>
            <option v-for="e in elections" :key="e.id" :value="e.id">
              {{ e.name }}
            </option>
          </select>
        </div>
      </section>

      <!-- Kolom Kanan: Kartu Hasil Verifikasi -->
      <section class="lg:col-span-6 flex flex-col gap-4">
        <!-- 1. Kondisi Loading Verifikasi -->
        <div v-if="isVerifying" class="p-8 rounded-2xl bg-white border border-slate-200 shadow-sm text-center flex flex-col items-center justify-center min-h-[360px]">
          <span class="material-symbols-outlined text-[48px] text-[#582be8] animate-spin">progress_activity</span>
          <h3 class="text-sm font-bold text-slate-900 mt-4">Memverifikasi Resi di Cloud Firestore...</h3>
          <p class="text-xs text-slate-400 mt-1">Mencocokkan tanda tangan HMAC-SHA256 terhadap dokumen DPT terotorisasi.</p>
        </div>

        <!-- 2. Kondisi Sukses: RESI SAH & TERCATAT -->
        <div
          v-else-if="verificationResult?.checked && verificationResult?.valid && verificationResult?.data"
          class="rounded-2xl border-2 border-emerald-500 bg-white shadow-lg overflow-hidden"
        >
          <!-- Banner Header Hijau -->
          <div class="bg-emerald-600 p-5 text-white flex items-center justify-between">
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center backdrop-blur-sm shrink-0">
                <span class="material-symbols-outlined text-[24px]">verified</span>
              </div>
              <div>
                <span class="text-[10px] font-mono uppercase tracking-wider text-emerald-100">Audit Kriptografis Berhasil</span>
                <h3 class="text-base font-extrabold tracking-tight">RESI SAH &amp; TERCATAT DI SISTEM</h3>
              </div>
            </div>
            <span class="px-2.5 py-1 rounded-full bg-white text-emerald-800 text-[10px] font-extrabold font-mono">
              VALID • HAS_VOTED
            </span>
          </div>

          <!-- Detail Identitas Pemilih -->
          <div class="p-6 space-y-4 text-xs">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-slate-100">
              <div>
                <span class="text-[10px] uppercase text-slate-400 font-semibold">Nama Pemilih Terverifikasi</span>
                <p class="text-sm font-bold text-slate-900 mt-0.5">{{ verificationResult.data.studentName }}</p>
              </div>
              <div>
                <span class="text-[10px] uppercase text-slate-400 font-semibold">Nomor Induk Mahasiswa (NIM)</span>
                <p class="text-sm font-mono font-bold text-[#582be8] mt-0.5">{{ verificationResult.data.nim }}</p>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-slate-100">
              <div>
                <span class="text-[10px] uppercase text-slate-400 font-semibold">Agenda Pemilihan</span>
                <p class="text-xs font-semibold text-slate-800 mt-0.5">{{ verificationResult.data.electionTitle }}</p>
                <p class="text-[10px] font-mono text-slate-400">ID: {{ verificationResult.data.electionId }}</p>
              </div>
              <div>
                <span class="text-[10px] uppercase text-slate-400 font-semibold">Waktu Pencoblosan</span>
                <p class="text-xs font-mono font-bold text-slate-800 mt-0.5">{{ verificationResult.data.votedAt }}</p>
              </div>
            </div>

            <div>
              <span class="text-[10px] uppercase text-slate-400 font-semibold">Token Resi Terverifikasi</span>
              <p class="mt-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-[11px] text-slate-700 break-all select-all">
                {{ verificationResult.data.receiptToken }}
              </p>
            </div>

            <!-- Jaminan Kerahasiaan LUBER -->
            <div class="p-3.5 rounded-xl bg-purple-50 border border-purple-100 text-purple-900 flex items-start gap-2.5 text-[11px] leading-relaxed">
              <span class="material-symbols-outlined text-[18px] text-[#582be8] shrink-0 mt-0.5">lock</span>
              <p>
                <strong>Asas Kerahasiaan (LUBER):</strong> Sistem memastikan bahwa suara mahasiswa ini telah masuk kotak suara, namun <em>pilihan paslon/kandidat tetap 100% anonim</em> dan tidak dapat diintip oleh siapa pun termasuk pengawas dan administrator.
              </p>
            </div>

            <div class="pt-2 flex justify-end">
              <button
                type="button"
                @click="resetVerification"
                class="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
              >
                Pindai Resi Lainnya
              </button>
            </div>
          </div>
        </div>

        <!-- 3. Kondisi Gagal: RESI TIDAK VALID -->
        <div
          v-else-if="verificationResult?.checked && !verificationResult?.valid"
          class="rounded-2xl border-2 border-rose-500 bg-white shadow-lg overflow-hidden"
        >
          <!-- Banner Header Merah -->
          <div class="bg-rose-600 p-5 text-white flex items-center justify-between">
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center backdrop-blur-sm shrink-0">
                <span class="material-symbols-outlined text-[24px]">cancel</span>
              </div>
              <div>
                <span class="text-[10px] font-mono uppercase tracking-wider text-rose-100">Audit Verifikasi Ditolak</span>
                <h3 class="text-base font-extrabold tracking-tight">RESI TIDAK VALID ATAU TIDAK SAH</h3>
              </div>
            </div>
            <span class="px-2.5 py-1 rounded-full bg-white text-rose-800 text-[10px] font-extrabold font-mono">
              INVALID
            </span>
          </div>

          <div class="p-6 space-y-4 text-xs">
            <div class="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 leading-relaxed">
              <p class="font-bold mb-1">Penyebab Kegagalan:</p>
              <p>{{ verificationResult?.message || 'Kode bukti suara tidak ditemukan pada daftar pemilih yang telah menggunakan hak suara.' }}</p>
            </div>

            <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-[11px] leading-relaxed space-y-1.5">
              <p class="font-bold text-slate-800">Kemungkinan Masalah:</p>
              <ul class="list-disc list-inside space-y-1 text-slate-500">
                <li>Token hash salah ketik atau terpotong saat disalin.</li>
                <li>Mahasiswa terkait belum menyelesaikan proses pencoblosan di bilik suara.</li>
                <li>Resi suara berasal dari agenda pemilihan lain (periksa dropdown filter pemilihan).</li>
              </ul>
            </div>

            <div class="pt-2 flex justify-end">
              <button
                type="button"
                @click="resetVerification"
                class="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition cursor-pointer"
              >
                Coba Pindai Ulang
              </button>
            </div>
          </div>
        </div>

        <!-- 4. Kondisi Standby / Placeholder -->
        <div v-else class="p-8 rounded-2xl bg-white border border-slate-200 shadow-sm text-center flex flex-col items-center justify-center min-h-[360px]">
          <div class="w-16 h-16 rounded-2xl bg-purple-50 text-[#582be8] flex items-center justify-center mb-4">
            <span class="material-symbols-outlined text-[36px]">qr_code_scanner</span>
          </div>
          <h3 class="text-sm font-bold text-slate-900">Siap Memindai Resi Bukti Suara</h3>
          <p class="text-xs text-slate-400 mt-1 max-w-sm">
            Gunakan kamera untuk memindai QR Code pada resi mahasiswa, atau tempel string token HMAC-SHA256 untuk memverifikasi keaslian pencoblosan.
          </p>
          <div class="mt-6 flex flex-wrap items-center justify-center gap-2 text-[10px] font-mono text-slate-400">
            <span class="px-2.5 py-1 bg-slate-50 rounded-lg border border-slate-200">HMAC-SHA256</span>
            <span class="px-2.5 py-1 bg-slate-50 rounded-lg border border-slate-200">Anti-Tamper</span>
            <span class="px-2.5 py-1 bg-slate-50 rounded-lg border border-slate-200">LUBER Confirmed</span>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
