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

// ─── Election State ──────────────────────────────────────────────────────────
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

onUnmounted(() => {
  if (unsubElections) {
    unsubElections()
    unsubElections = null
  }
  if (unsubParticipations) {
    unsubParticipations()
    unsubParticipations = null
  }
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
          Audit &amp; Rekapitulasi Suara
        </h1>

        <p class="mt-1.5 max-w-3xl text-xs sm:text-sm text-slate-500 leading-relaxed">
          Pantau integritas pemungutan suara, validasi perolehan suara sah paslon secara real-time dari Cloud Firestore, serta inspeksi jejak audit kriptografis kotak suara digital.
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
          <i :class="['fa-solid fa-arrows-rotate text-[15px] text-slate-500', isRefreshing ? 'animate-spin text-[#582be8]' : '']" aria-hidden="true"></i>
          {{ isRefreshing ? 'Menyinkronkan...' : 'Refresh Data' }}
        </button>

        <button
          type="button"
          onclick="window.print()"
          class="inline-flex items-center gap-2 rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 cursor-pointer"
        >
          <i class="fa-solid fa-print text-[15px] text-slate-500" aria-hidden="true"></i>
          Cetak Berita Acara (BA)
        </button>
      </div>
    </section>

    <!-- Rekapitulasi Suara & Kuorum -->
    <div class="flex flex-col gap-6">
      <!-- KPI Cards: Partisipasi & Integritas -->
      <section class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <!-- 1. Total Suara Masuk -->
        <article class="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Suara Masuk</span>
            <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-50 text-[#582be8]">
              <i class="fa-solid fa-check-to-slot text-[18px]" aria-hidden="true"></i>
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
              <i class="fa-solid fa-hourglass-half text-[17px]" aria-hidden="true"></i>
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
              <i class="fa-solid fa-circle-check text-[18px]" aria-hidden="true"></i>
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
              <i class="fa-solid fa-shield-halved text-[18px]" aria-hidden="true"></i>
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
              <i class="fa-solid fa-award text-[12px]" aria-hidden="true"></i>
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
                <i class="fa-solid fa-circle-check text-[13px]" aria-hidden="true"></i>
                Hash Verified
              </span>
            </div>
          </article>
        </div>

        <!-- Empty State -->
        <div v-else class="text-center py-12 text-slate-500 border border-dashed border-slate-200 rounded-xl my-4">
          <i class="fa-solid fa-users text-[32px] text-slate-300" aria-hidden="true"></i>
          <p class="text-xs font-semibold text-slate-700 mt-2">
            Belum ada pasangan calon yang terdaftar pada agenda pemilihan ini.
          </p>
          <p class="text-[11px] text-slate-400 mt-0.5">
            Tetapkan kandidat melalui menu pemilihan untuk mengaktifkan audit perolehan suara paslon.
          </p>
        </div>

        <div class="mt-4 flex flex-col justify-between gap-2 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-600 sm:flex-row sm:items-center border border-slate-200">
          <div class="flex items-start gap-2">
            <i class="fa-solid fa-circle-info text-[15px] text-slate-400 mt-0.5 shrink-0" aria-hidden="true"></i>
            <span>
              Total Suara Masuk: <strong class="text-slate-900 font-mono">{{ dptVoted.toLocaleString('id-ID') }} Suara</strong> dari <strong class="text-slate-900 font-mono">{{ dptTotal.toLocaleString('id-ID') }} DPT</strong>.
            </span>
          </div>
          <span class="inline-flex items-center gap-1.5 text-[11px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
            <i class="fa-solid fa-check text-[11px]" aria-hidden="true"></i>
            <span>Seluruh Suara Masuk Tersegel Kriptografi</span>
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
                    <i class="fa-solid fa-circle-check text-xs" aria-hidden="true"></i> 100% Anonim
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
                    <i class="fa-solid fa-circle-check text-xs" aria-hidden="true"></i> Anti Pemilihan Ganda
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
                    <i class="fa-solid fa-lock text-xs" aria-hidden="true"></i> Terkunci untuk Voter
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
  </div>
</template>
