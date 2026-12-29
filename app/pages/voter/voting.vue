<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useVoterSession } from '~/composables/useVoterSession'

definePageMeta({
  layout: false,
  middleware: ['voter-auth', 'liveness']
})

const { voter, receipt, getClientCsrfToken } = useVoterSession()

interface ProgramKerjaItem {
  title: string
  desc: string
}

interface CandidatePerson {
  name: string
  nim: string
  prodi: string
}

interface Candidate {
  id: string
  number: string
  title: string
  fullName: string
  facultyBadge: string
  photo: string
  ketua: CandidatePerson
  wakil: CandidatePerson
  tagline: string
  visi: string
  misi: string[]
  programKerja: ProgramKerjaItem[]
}

// State Pasangan Calon Resmi dari Server (Tanpa Mockup Fallback)
const serverCandidates = ref<Candidate[]>([])
const loadingCandidates = ref(true)
const candidateLoadError = ref<string | null>(null)

async function fetchCandidates() {
  loadingCandidates.value = true
  candidateLoadError.value = null
  selectedCandidateId.value = null
  try {
    const res = await $fetch<{ success: boolean; candidates: Candidate[] }>('/api/voter/candidates')
    if (res.success && Array.isArray(res.candidates)) {
      serverCandidates.value = res.candidates
    } else {
      serverCandidates.value = []
    }
  } catch (err: any) {
    console.warn('[voting.vue] Kendala saat mengambil data kandidat aktif:', err)
    candidateLoadError.value = err.data?.statusMessage || err.message || 'Gagal memuat daftar pasangan calon dari server. Silakan coba kembali.'
    serverCandidates.value = []
  } finally {
    loadingCandidates.value = false
  }
}

onMounted(() => {
  fetchCandidates()
})

// Hanya menggunakan kandidat yang terverifikasi dari server
const activeCandidates = computed(() => serverCandidates.value)

// Grid responsif agar sejajar rapi di tablet/iPad (portrait & landscape) dan desktop
const candidateGridClass = computed(() => {
  const count = activeCandidates.value.length
  if (count === 1) return 'grid grid-cols-1 max-w-md mx-auto gap-5'
  if (count === 2) return 'grid grid-cols-1 sm:grid-cols-2 max-w-4xl mx-auto gap-4 lg:gap-5'
  if (count === 4) return 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 lg:gap-5'
  return 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 lg:gap-5'
})

// State Pemilihan (Kondisi awal tidak menetapkan paslon otomatis)
const selectedCandidateId = ref<string | null>(null)
const selectedCandidate = computed(() => activeCandidates.value.find(c => c.id === selectedCandidateId.value) || null)

function selectCandidate(id: string) {
  selectedCandidateId.value = id
}

function deselectCandidate() {
  selectedCandidateId.value = null
}

// State Modal Visi & Misi
const isVisiMisiModalOpen = ref(false)
const activeVisiMisiCandidate = ref<Candidate | null>(null)

function openVisiMisiModal(candidate: Candidate) {
  activeVisiMisiCandidate.value = candidate
  isVisiMisiModalOpen.value = true
}

function closeVisiMisiModal() {
  isVisiMisiModalOpen.value = false
  activeVisiMisiCandidate.value = null
}

function cleanProgramLabel(text: string): string {
  return String(text || '').trim().replace(/^pilar(?:\s+\d+)?\s*:\s*/i, '').trim()
}

function getCustomProgramTitle(item: ProgramKerjaItem | string): string {
  if (!item || typeof item === 'string') return ''
  const title = String(item.title || '').trim()
  if (!title || /^pilar(?:\s+\d+)?$/i.test(title)) return ''
  const desc = cleanProgramLabel(item.desc || '')
  return desc && title !== desc ? title : ''
}

function getProgramKerjaDesc(item: ProgramKerjaItem | string): string {
  if (typeof item === 'string') return cleanProgramLabel(item)
  if (!item) return ''
  const desc = cleanProgramLabel(item.desc || '')
  if (desc) return desc
  return cleanProgramLabel(item.title || '')
}

// State Modal Konfirmasi Pemilihan
const isConfirmModalOpen = ref(false)
const isSubmitting = ref(false)
const submitError = ref<string | null>(null)

function openConfirmModal() {
  if (!selectedCandidate.value) return
  submitError.value = null
  isConfirmModalOpen.value = true
}

function closeConfirmModal() {
  if (isSubmitting.value) return
  isConfirmModalOpen.value = false
  submitError.value = null
}

async function handleConfirmVote() {
  if (!selectedCandidate.value || isSubmitting.value) return
  isSubmitting.value = true
  submitError.value = null

  try {
    const token = getClientCsrfToken()
    const res = await $fetch<{
      success: boolean
      alreadyVoted?: boolean
      message: string
      receipt: any
    }>('/api/voter/vote', {
      method: 'POST',
      body: { candidateId: selectedCandidate.value.id },
      headers: token ? { 'x-csrf-token': token } : {}
    })

    if (res.success && res.receipt) {
      receipt.value = res.receipt
      if (voter.value) {
        voter.value.hasVoted = true
      }
      isConfirmModalOpen.value = false
      await navigateTo('/voter/receipt')
    } else {
      throw new Error(res.message || 'Gagal mencatat surat suara ke sistem.')
    }
  } catch (err: any) {
    console.error('[voting.vue] Gagal mengirim suara:', err)
    submitError.value = err.data?.statusMessage || err.message || 'Terjadi kendala saat mengirim surat suara. Silakan coba kembali.'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-slate-50 text-slate-900">
    <VoterHeader />


    <!-- =================================================
    HEADER INFORMASI PEMILIH
================================================== -->
    <section
      class="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-8 p-4 rounded-xl bg-white shadow-sm border border-purple-100/50">
      <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <div
          class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-purple-50 text-[#582be8] font-mono font-semibold">
          <span class="w-1.5 h-1.5 rounded-full bg-[#582be8] animate-ping"></span>
          Identitas Terverifikasi
        </div>

        <span class="text-slate-300">•</span>

        <div class="flex items-center gap-2 text-slate-800">
          <i class="fa-solid fa-id-card text-[#582be8] text-sm" aria-hidden="true"></i>
          <span class="font-semibold">
            {{ voter?.name || 'Mahasiswa Pemilih' }}
          </span>
          <span class="font-mono text-slate-400">
            ({{ voter?.nim || 'NIM' }})
          </span>
        </div>

        <span class="text-slate-300">•</span>

        <span>
          {{ voter?.faculty || 'Fakultas' }}
        </span>
      </div>

      <div
        class="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-purple-100 text-[#582be8] font-mono text-[10px] font-medium self-start lg:self-center">
        <i class="fa-solid fa-check-to-slot text-xs" aria-hidden="true"></i>
        <span>BILIK SUARA: RAHASIA &amp; AMAN</span>
      </div>
    </section>

    <!-- =================================================
    PROGRESS STEPPER (TAHAP 3)
================================================== -->
    <section class="mx-auto max-w-7xl px-6 py-8">

      <div class="p-6 rounded-xl bg-white shadow-sm border border-purple-100/50">

        <div class="flex items-center justify-between mb-3">
          <span class="text-[10px] font-mono text-[#582be8] font-semibold uppercase tracking-wider">
            Progres Alur Pemilihan
          </span>

          <span class="text-xs font-mono font-semibold text-slate-800">
            Tahap 3 dari 4 (75%)
          </span>
        </div>


        <div class="grid grid-cols-1 md:grid-cols-4 gap-3">

          <!-- Step 1 (Selesai) -->
          <div class="flex items-center gap-3 p-3 rounded-lg bg-slate-50">
            <div class="w-8 h-8 rounded-full bg-[#582be8] text-white flex items-center justify-center shrink-0">
              <i class="fa-solid fa-check text-xs" aria-hidden="true"></i>
            </div>

            <div class="min-w-0">
              <span class="block text-[10px] font-mono text-slate-400">
                Tahap 01
              </span>

              <span class="block text-sm font-semibold truncate">
                Verifikasi Data Pemilih
              </span>
            </div>
          </div>


          <!-- Step 2 (Selesai) -->
          <div class="flex items-center gap-3 p-3 rounded-lg bg-slate-50">
            <div class="w-8 h-8 rounded-full bg-[#582be8] text-white flex items-center justify-center shrink-0">
              <i class="fa-solid fa-check text-xs" aria-hidden="true"></i>
            </div>

            <div class="min-w-0">
              <span class="block text-[10px] font-mono text-slate-400">
                Tahap 02
              </span>

              <span class="block text-sm font-semibold truncate">
                Ketentuan &amp; Regulasi
              </span>
            </div>
          </div>


          <!-- Step 3 (Aktif Saat Ini) -->
          <div class="flex items-center gap-3 p-3 rounded-lg bg-purple-100 text-purple-900">
            <div
              class="w-8 h-8 rounded-full bg-[#582be8] text-white flex items-center justify-center font-mono font-bold shrink-0 shadow-sm">
              3
            </div>

            <div class="min-w-0">
              <span class="block text-[10px] font-mono text-purple-700 font-medium">
                Tahap Saat Ini
              </span>

              <span class="block text-sm font-bold truncate">
                Bilik Suara Digital
              </span>
            </div>
          </div>


          <!-- Step 4 (Menunggu) -->
          <div class="flex items-center gap-3 p-3 rounded-lg bg-slate-50 opacity-60">
            <div
              class="w-8 h-8 rounded-full bg-slate-200 text-slate-500 flex items-center justify-center font-mono shrink-0">
              4
            </div>

            <div class="min-w-0">
              <span class="block text-[10px] font-mono text-slate-400">
                Tahap 04
              </span>

              <span class="block text-sm font-semibold text-slate-500 truncate">
                Bukti Suara Digital
              </span>
            </div>
          </div>

        </div>

      </div>

    </section>

    <!-- SESSION -->
    <main class="mx-auto max-w-7xl px-4 sm:px-6 py-6 sm:py-8">

      <div class="mb-8 rounded-xl border border-purple-200 bg-purple-50 p-6">

        <div class="flex flex-col justify-between gap-6 md:flex-row md:items-center">

          <div>
            <div class="mb-2 flex items-center gap-2">
              <span class="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700">
                SESI AKTIF
              </span>

              <span class="text-sm text-slate-500">
                #PEMIRA-2026-A8
              </span>
            </div>

            <h2 class="text-2xl font-bold">
              Surat Suara Elektronik
            </h2>

            <p class="mt-1 text-slate-600">
              Pemilihan Raya Presiden & Wakil Presiden BEM 2026
            </p>
          </div>

          <div class="text-left md:text-right">
            <p class="text-xs uppercase tracking-wide text-slate-500">
              Waktu Tersisa
            </p>

            <p class="text-2xl font-bold text-purple-700">
              04 Jam 24 Menit 50 Detik
            </p>

            <p class="text-xs text-slate-500">
              1 Suara Aktif (Belum Digunakan)
            </p>
          </div>

        </div>

      </div>


      <!-- INSTRUCTION -->
      <div class="mb-8 flex gap-4 rounded-xl border border-blue-200 bg-blue-50 p-5">

        <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-600">
          <i class="fa-solid fa-circle-info text-xl" aria-hidden="true"></i>
        </div>

        <div>
          <h3 class="font-semibold text-blue-900">
            Pilih satu pasangan calon
          </h3>

          <p class="mt-1 text-sm text-blue-800">
            Pastikan pilihan Anda sudah benar sebelum menekan
            tombol "Kirim & Kunci Suara Saya".
          </p>
        </div>

      </div>


      <!-- CANDIDATES -->
      <section>

        <div class="mb-6">
          <h2 class="text-xl font-bold">
            Pasangan Calon Ketua &amp; Wakil Ketua BEM
          </h2>

          <p class="mt-1 text-sm text-slate-500">
            Pilih salah satu pasangan calon berikut.
          </p>
        </div>


        <!-- State 1: Memuat Kandidat -->
        <div v-if="loadingCandidates" class="rounded-2xl border border-purple-100 bg-white p-12 text-center shadow-sm">
          <div class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-purple-50 text-[#582be8] mb-4">
            <i class="fa-solid fa-spinner fa-spin text-2xl text-[#582be8]" aria-hidden="true"></i>
          </div>
          <h3 class="text-base font-bold text-slate-800">Memuat Surat Suara Digital...</h3>
          <p class="text-xs text-slate-500 mt-1">Mengambil daftar pasangan calon terverifikasi Panitia PEMIRA dari server.</p>
        </div>

        <!-- State 2: Gagal Memuat Kandidat -->
        <div v-else-if="candidateLoadError" class="rounded-2xl border border-red-200 bg-red-50 p-8 text-center shadow-sm">
          <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-100 text-red-600 mb-3 text-xl font-bold">
            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
          </div>
          <h3 class="text-base font-bold text-red-900">Gagal Memuat Daftar Pasangan Calon</h3>
          <p class="text-xs text-red-700 mt-1 max-w-md mx-auto">{{ candidateLoadError }}</p>
          <button
            type="button"
            @click="fetchCandidates"
            class="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#582be8] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#471ec7] transition cursor-pointer"
          >
            <span>Coba Lagi / Muat Ulang</span>
            <i class="fa-solid fa-arrows-rotate text-xs" aria-hidden="true"></i>
          </button>
        </div>

        <!-- State 3: Daftar Kandidat Kosong -->
        <div v-else-if="activeCandidates.length === 0" class="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center shadow-sm">
          <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 mb-3 text-xl">
            <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
          </div>
          <h3 class="text-base font-bold text-amber-900">Belum Ada Kandidat Terverifikasi</h3>
          <p class="text-xs text-amber-700 mt-1 max-w-md mx-auto">
            Saat ini belum ada pasangan calon yang memenuhi syarat untuk dimasukkan ke dalam surat suara pemilihan ini. Pemungutan suara belum dapat dilanjutkan.
          </p>
        </div>

        <!-- State 4: Tampilkan Grid Pasangan Calon dari Server -->
        <div v-else :class="candidateGridClass">

          <article
            v-for="candidate in activeCandidates"
            :key="candidate.id"
            :class="[
              'relative min-w-0 flex flex-col justify-between overflow-hidden rounded-2xl p-4 sm:p-5 transition-all duration-200',
              selectedCandidateId === candidate.id
                ? 'border-2 border-[#582be8] bg-white shadow-xl ring-4 ring-purple-100'
                : 'border border-slate-200/80 bg-white shadow-sm hover:shadow-lg hover:border-purple-200'
            ]"
          >
            <div class="space-y-4 min-w-0">

              <!-- Header Card -->
              <div class="flex flex-wrap items-start justify-between gap-2 min-w-0">
                <div class="flex items-center gap-3 min-w-0">
                  <div
                    :class="[
                      'flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-2xl text-xl sm:text-2xl font-extrabold text-white shadow-md transition-colors',
                      selectedCandidateId === candidate.id
                        ? 'bg-[#582be8] shadow-purple-600/30'
                        : (candidate.number === '03' ? 'bg-slate-700' : 'bg-[#582be8] shadow-purple-600/20')
                    ]"
                  >
                    {{ candidate.number }}
                  </div>
                  <div class="min-w-0">
                    <p class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Nomor Urut Resmi
                    </p>
                    <span
                      class="mt-1 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 max-w-full">
                      <span class="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                      <span class="truncate">Terverifikasi Panitia PEMIRA</span>
                    </span>
                  </div>
                </div>

                <!-- Badge jika dipilih -->
                <span
                  v-if="selectedCandidateId === candidate.id"
                  class="inline-flex items-center gap-1.5 rounded-full bg-[#582be8] px-2.5 py-1 text-[10px] font-bold text-white shadow-sm shadow-purple-600/30 max-w-full whitespace-nowrap animate-in fade-in zoom-in duration-150">
                  <span class="h-1.5 w-1.5 rounded-full bg-white animate-pulse shrink-0"></span>
                  PILIHAN ANDA SAAT INI
                </span>
              </div>

              <!-- Foto Paslon -->
              <div
                :class="[
                  'relative h-48 overflow-hidden rounded-xl',
                  candidate.number === '03' ? 'bg-slate-100' : 'bg-purple-100'
                ]"
              >
                <img
                  :src="candidate.photo"
                  :alt="candidate.fullName"
                  class="h-full w-full object-cover object-top"
                />
                <div
                  class="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent p-4 text-white">
                  <span
                    :class="[
                      'w-fit max-w-full truncate rounded px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider',
                      candidate.number === '03' ? 'bg-slate-700/80' : 'bg-[#582be8]/90'
                    ]"
                  >
                    {{ candidate.facultyBadge }}
                  </span>
                  <h3 class="mt-1.5 text-base sm:text-lg font-bold break-words">
                    {{ candidate.title }}
                  </h3>
                </div>
              </div>

              <!-- Detail Calon Ketua & Wakil Ketua -->
              <div class="space-y-2 min-w-0">
                <div class="rounded-xl bg-slate-50 p-3 border border-slate-100 min-w-0">
                  <p class="text-[10px] font-bold uppercase text-[#582be8]">
                    Calon Ketua BEM
                  </p>
                  <p class="mt-1 text-sm font-bold text-slate-800 break-words">
                    {{ candidate.ketua.name }}
                  </p>
                  <p class="mt-0.5 text-xs text-slate-500 break-words">
                    NIM {{ candidate.ketua.nim }} • {{ candidate.ketua.prodi }}
                  </p>
                </div>
                <div class="rounded-xl bg-slate-50 p-3 border border-slate-100 min-w-0">
                  <p class="text-[10px] font-bold uppercase text-purple-700">
                    Calon Wakil Ketua BEM
                  </p>
                  <p class="mt-1 text-sm font-bold text-slate-800 break-words">
                    {{ candidate.wakil.name }}
                  </p>
                  <p class="mt-0.5 text-xs text-slate-500 break-words">
                    NIM {{ candidate.wakil.nim }} • {{ candidate.wakil.prodi }}
                  </p>
                </div>
              </div>

              <!-- Tagline -->
              <div
                :class="[
                  'rounded-xl p-3 text-center text-xs font-semibold italic border break-words',
                  candidate.number === '03'
                    ? 'bg-slate-100 text-slate-800 border-slate-200/60'
                    : 'bg-purple-50/70 text-[#582be8] border-purple-100/50'
                ]"
              >
                {{ candidate.tagline }}
              </div>

              <!-- Program Kerja -->
              <div class="min-w-0">
                <p class="mb-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Program Kerja
                </p>
                <ul class="space-y-2 text-xs leading-5 text-slate-600">
                  <li
                    v-for="(prog, idx) in candidate.programKerja"
                    :key="idx"
                    class="flex items-start gap-2 min-w-0"
                  >
                    <i class="fa-solid fa-circle-check text-sm text-[#582be8] shrink-0 mt-0.5" aria-hidden="true"></i>
                    <span class="min-w-0 break-words">
                      <strong v-if="getCustomProgramTitle(prog)" class="text-slate-800">{{ getCustomProgramTitle(prog) }}: </strong>
                      {{ getProgramKerjaDesc(prog) }}
                    </span>
                  </li>
                </ul>
              </div>

            </div>

            <!-- Tombol Aksi Paslon -->
            <div
              :class="[
                'mt-5 flex flex-wrap items-center gap-2 pt-4 border-t',
                selectedCandidateId === candidate.id ? 'border-purple-100' : 'border-slate-100'
              ]"
            >
              <button
                type="button"
                @click="openVisiMisiModal(candidate)"
                :class="[
                  'flex-1 sm:flex-initial min-w-[104px] rounded-xl px-3 py-2 text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer',
                  selectedCandidateId === candidate.id
                    ? 'border border-purple-200 bg-purple-50/50 text-[#582be8] hover:bg-purple-100/60'
                    : 'border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                ]"
              >
                <i class="fa-regular fa-eye text-sm text-slate-500 shrink-0" aria-hidden="true"></i>
                <span>Visi &amp; Misi</span>
              </button>

              <!-- Tombol Pilih / Terpilih -->
              <button
                v-if="selectedCandidateId === candidate.id"
                type="button"
                @click="deselectCandidate"
                class="flex-1 min-w-[138px] rounded-xl bg-[#582be8] px-3 py-2 text-xs font-bold text-white shadow-md shadow-purple-600/30 ring-2 ring-purple-300/60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition active:scale-95 cursor-pointer"
                title="Klik untuk membatalkan pilihan ini"
              >
                <i class="fa-solid fa-circle-check text-sm text-white shrink-0" aria-hidden="true"></i>
                <span>Terpilih (Siap Dikirim)</span>
              </button>

              <button
                v-else
                type="button"
                @click="selectCandidate(candidate.id)"
                class="flex-1 min-w-[138px] rounded-xl bg-purple-600 hover:bg-purple-700 px-3 py-2 text-xs font-semibold text-white shadow-sm shadow-purple-600/20 transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-95 cursor-pointer"
              >
                <i class="fa-solid fa-flag text-xs text-white shrink-0" aria-hidden="true"></i>
                <span>Pilih Paslon {{ candidate.number }}</span>
              </button>
            </div>

          </article>

        </div>

      </section>


      <!-- CRYPTOGRAPHIC GUARANTEE -->
      <section class="mt-12 rounded-2xl border border-slate-200 bg-white p-8">

        <div class="mb-6">
          <h2 class="text-xl font-bold">
            Jaminan Keamanan Suara
          </h2>

          <p class="mt-1 text-sm text-slate-500">
            Suara Anda dilindungi dengan sistem keamanan digital.
          </p>
        </div>

        <div class="grid gap-6 md:grid-cols-3">

          <div class="rounded-xl bg-slate-50 p-5 border border-slate-100">
            <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-100 text-[#582be8] mb-3">
              <i class="fa-solid fa-lock text-lg" aria-hidden="true"></i>
            </div>

            <h3 class="font-semibold text-slate-900">
              Kerahasiaan Terjamin
            </h3>

            <p class="mt-2 text-sm text-slate-500">
              Pilihan suara dapat diverifikasi tanpa mengungkap
              identitas pemilih.
            </p>
          </div>

          <div class="rounded-xl bg-slate-50 p-5 border border-slate-100">
            <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-100 text-[#582be8] mb-3">
              <i class="fa-solid fa-receipt text-lg" aria-hidden="true"></i>
            </div>

            <h3 class="font-semibold text-slate-900">
              Resi Bukti Suara
            </h3>

            <p class="mt-2 text-sm text-slate-500">
              Setiap suara memiliki bukti suara digital unik.
            </p>
          </div>

          <div class="rounded-xl bg-slate-50 p-5 border border-slate-100">
            <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-100 text-[#582be8] mb-3">
              <i class="fa-solid fa-shield-halved text-lg" aria-hidden="true"></i>
            </div>

            <h3 class="font-semibold text-slate-900">
              Transparan &amp; Dapat Diaudit
            </h3>

            <p class="mt-2 text-sm text-slate-500">
              Hasil suara dapat diaudit melalui sistem
              yang transparan.
            </p>
          </div>

        </div>

      </section>

    </main>


    <!-- BOTTOM ACTION -->
    <div class="sticky bottom-0 z-40 border-t border-slate-200 bg-white/95 shadow-lg backdrop-blur">

      <div class="mx-auto flex max-w-7xl flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 px-6 py-4">

        <div>
          <p class="text-xs text-slate-500 font-medium">
            Pilihan Anda
          </p>

          <p v-if="selectedCandidate" class="font-bold text-slate-900 flex items-center gap-2 mt-0.5">
            <span class="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#582be8] text-white text-[10px] font-mono font-bold">
              {{ selectedCandidate.number }}
            </span>
            <span>Paslon {{ selectedCandidate.number }} — {{ selectedCandidate.fullName }}</span>
          </p>
          <p v-else class="text-xs sm:text-sm font-medium text-amber-700 mt-0.5 flex items-center gap-2">
            <span class="inline-block w-2 h-2 rounded-full bg-amber-500 animate-ping"></span>
            Belum ada paslon yang dipilih (Silakan tentukan pilihan Anda)
          </p>
        </div>

        <div class="flex items-center gap-3">

          <button
            type="button"
            :disabled="!selectedCandidate"
            @click="deselectCandidate"
            :class="[
              'rounded-xl border px-5 py-3 text-xs sm:text-sm font-semibold transition',
              selectedCandidate
                ? 'border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer active:scale-95'
                : 'border-slate-200 text-slate-400 opacity-50 cursor-not-allowed pointer-events-none'
            ]"
          >
            Batalkan Pilihan
          </button>

          <button
            type="button"
            :disabled="!selectedCandidate || loadingCandidates || activeCandidates.length === 0"
            @click="openConfirmModal"
            :class="[
              'rounded-xl px-6 py-3 text-xs sm:text-sm font-semibold text-white transition flex items-center justify-center gap-2',
              (selectedCandidate && !loadingCandidates && activeCandidates.length > 0)
                ? 'bg-[#582be8] hover:bg-[#471ec7] shadow-md shadow-purple-600/30 cursor-pointer active:scale-95'
                : 'bg-[#582be8] opacity-50 cursor-not-allowed pointer-events-none'
            ]"
          >
            <span>Kirim &amp; Kunci Suara Saya</span>
            <i class="fa-solid fa-lock text-xs" aria-hidden="true"></i>
          </button>

        </div>

      </div>

    </div>

    <!-- =================================================
    MODAL VISI & MISI
================================================== -->
    <Teleport to="body">
      <Transition
        enter-active-class="transition duration-200 ease-out"
        enter-from-class="opacity-0"
        enter-to-class="opacity-100"
        leave-active-class="transition duration-150 ease-in"
        leave-from-class="opacity-100"
        leave-to-class="opacity-0"
      >
        <div
          v-if="isVisiMisiModalOpen && activeVisiMisiCandidate"
          class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm overflow-y-auto"
          @click.self="closeVisiMisiModal"
        >
          <div
            class="relative w-full max-w-3xl lg:max-w-4xl rounded-2xl bg-white shadow-2xl border border-purple-100 max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200"
          >
            <!-- Header Modal -->
            <div class="shrink-0 flex items-center justify-between border-b border-slate-100 px-6 py-4 sm:py-5 bg-gradient-to-r from-purple-50/50 to-white">
              <div class="flex items-center gap-3">
                <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-[#582be8] text-lg font-extrabold text-white shadow-sm">
                  {{ activeVisiMisiCandidate.number }}
                </div>
                <div>
                  <h3 class="text-base sm:text-lg font-bold text-slate-900 leading-tight">
                    Visi &amp; Misi Paslon {{ activeVisiMisiCandidate.number }}
                  </h3>
                  <p class="text-xs text-slate-500">
                    {{ activeVisiMisiCandidate.facultyBadge }} • Pemilihan Raya BEM 2026
                  </p>
                </div>
              </div>

              <button
                type="button"
                class="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                @click="closeVisiMisiModal"
                aria-label="Tutup"
              >
                <i class="fa-solid fa-xmark text-base w-5 h-5 inline-flex items-center justify-center" aria-hidden="true"></i>
              </button>
            </div>

            <!-- Body Modal (Scrollable) -->
            <div class="flex-1 overflow-y-auto p-5 sm:p-6 lg:p-7 space-y-6">
              <!-- Banner Paslon -->
              <div class="relative h-56 sm:h-64 overflow-hidden rounded-xl bg-purple-100">
                <img
                  :src="activeVisiMisiCandidate.photo"
                  :alt="activeVisiMisiCandidate.fullName"
                  class="h-full w-full object-cover object-top"
                />
                <div class="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent p-4 sm:p-5 text-white">
                  <span class="w-fit rounded bg-[#582be8]/90 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider">
                    {{ activeVisiMisiCandidate.facultyBadge }}
                  </span>
                  <h4 class="mt-1.5 text-xl sm:text-2xl font-bold">
                    {{ activeVisiMisiCandidate.fullName }}
                  </h4>
                </div>
              </div>

              <!-- Profil Calon Ketua & Wakil Ketua -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div class="rounded-xl bg-slate-50 p-3.5 border border-slate-100">
                  <span class="text-[10px] font-bold uppercase tracking-wider text-[#582be8]">Calon Ketua BEM</span>
                  <p class="mt-1 text-sm font-bold text-slate-800">{{ activeVisiMisiCandidate.ketua.name }}</p>
                  <p class="text-xs text-slate-500 mt-0.5">NIM {{ activeVisiMisiCandidate.ketua.nim }} • {{ activeVisiMisiCandidate.ketua.prodi }}</p>
                </div>
                <div class="rounded-xl bg-slate-50 p-3.5 border border-slate-100">
                  <span class="text-[10px] font-bold uppercase tracking-wider text-purple-700">Calon Wakil Ketua BEM</span>
                  <p class="mt-1 text-sm font-bold text-slate-800">{{ activeVisiMisiCandidate.wakil.name }}</p>
                  <p class="text-xs text-slate-500 mt-0.5">NIM {{ activeVisiMisiCandidate.wakil.nim }} • {{ activeVisiMisiCandidate.wakil.prodi }}</p>
                </div>
              </div>

              <!-- Slogan Resmi -->
              <div class="rounded-xl bg-purple-50/70 p-3 text-center text-sm font-semibold italic text-[#582be8] border border-purple-100/50">
                {{ activeVisiMisiCandidate.tagline }}
              </div>

              <!-- Visi -->
              <div>
                <div class="flex items-center gap-2 mb-2">
                  <span class="flex h-6 w-6 items-center justify-center rounded-lg bg-purple-100 text-[#582be8] text-xs font-bold">V</span>
                  <h4 class="text-sm font-bold uppercase tracking-wider text-slate-800">Visi</h4>
                </div>
                <p class="text-sm leading-relaxed text-slate-600 bg-slate-50/80 p-4 rounded-xl border border-slate-100">
                  {{ activeVisiMisiCandidate.visi }}
                </p>
              </div>

              <!-- Misi -->
              <div>
                <div class="flex items-center gap-2 mb-2">
                  <span class="flex h-6 w-6 items-center justify-center rounded-lg bg-purple-100 text-[#582be8] text-xs font-bold">M</span>
                  <h4 class="text-sm font-bold uppercase tracking-wider text-slate-800">Misi Utama</h4>
                </div>
                <ul class="space-y-2.5 text-xs sm:text-sm text-slate-600 leading-relaxed">
                  <li
                    v-for="(misiItem, idx) in activeVisiMisiCandidate.misi"
                    :key="idx"
                    class="flex items-start gap-3 p-2.5 rounded-lg bg-slate-50/60 border border-slate-100/80"
                  >
                    <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#582be8] text-[10px] font-bold text-white mt-0.5">
                      {{ idx + 1 }}
                    </span>
                    <span>{{ misiItem }}</span>
                  </li>
                </ul>
              </div>

              <!-- Program Kerja Unggulan -->
              <div>
                <div class="flex items-center gap-2 mb-2.5">
                  <span class="flex h-6 w-6 items-center justify-center rounded-lg bg-purple-100 text-[#582be8] text-xs font-bold">P</span>
                  <h4 class="text-sm font-bold uppercase tracking-wider text-slate-800">Program Kerja</h4>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div
                    v-for="(prog, idx) in activeVisiMisiCandidate.programKerja"
                    :key="idx"
                    class="flex items-start gap-2.5 rounded-xl bg-purple-50/50 p-3.5 border border-purple-100/60"
                  >
                    <i class="fa-solid fa-circle-check text-sm text-[#582be8] shrink-0 mt-0.5" aria-hidden="true"></i>
                    <div class="min-w-0">
                      <p v-if="getCustomProgramTitle(prog)" class="text-xs font-bold text-slate-800 mb-0.5">
                        {{ getCustomProgramTitle(prog) }}
                      </p>
                      <p class="text-xs sm:text-sm text-slate-700 leading-relaxed">
                        {{ getProgramKerjaDesc(prog) }}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Footer Modal -->
            <div class="shrink-0 flex items-center justify-between border-t border-slate-100 px-6 py-4 bg-slate-50">
              <button
                type="button"
                class="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
                @click="closeVisiMisiModal"
              >
                Tutup
              </button>

              <button
                type="button"
                class="rounded-xl bg-[#582be8] px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[#471ec7] transition flex items-center gap-1.5"
                @click="selectCandidate(activeVisiMisiCandidate.id); closeVisiMisiModal()"
              >
                <span v-if="selectedCandidateId === activeVisiMisiCandidate.id" class="inline-flex items-center gap-1.5">
                  <i class="fa-solid fa-check text-xs" aria-hidden="true"></i>
                  <span>Terpilih Saat Ini</span>
                </span>
                <span v-else>Pilih Paslon {{ activeVisiMisiCandidate.number }} Ini</span>
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- =================================================
    MODAL KONFIRMASI PEMILIHAN SUARA
================================================== -->
    <Teleport to="body">
      <Transition
        enter-active-class="transition duration-200 ease-out"
        enter-from-class="opacity-0"
        enter-to-class="opacity-100"
        leave-active-class="transition duration-150 ease-in"
        leave-from-class="opacity-100"
        leave-to-class="opacity-0"
      >
        <div
          v-if="isConfirmModalOpen && selectedCandidate"
          class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
          @click.self="closeConfirmModal"
        >
          <div
            class="relative w-full max-w-lg rounded-2xl bg-white p-6 sm:p-8 shadow-2xl border border-purple-100 animate-in fade-in zoom-in-95 duration-200"
          >
            <!-- Header Icon -->
            <div class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-purple-100 text-[#582be8] shadow-inner mb-4">
              <i class="fa-solid fa-lock text-2xl" aria-hidden="true"></i>
            </div>

            <div class="text-center mb-6">
              <h3 class="text-xl font-bold text-slate-900">
                Konfirmasi Kunci Suara
              </h3>
              <p class="text-xs text-slate-500 mt-1">
                Pastikan pilihan Anda sudah benar sebelum suara dikirim dan dikunci.
              </p>
            </div>

            <!-- Card Paslon Terpilih Ringkasan -->
            <div class="rounded-xl border-2 border-[#582be8] bg-purple-50/40 p-4 mb-5">
              <div class="flex items-center gap-3.5">
                <div class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#582be8] text-xl font-extrabold text-white">
                  {{ selectedCandidate.number }}
                </div>
                <div class="min-w-0 flex-1">
                  <span class="inline-block rounded bg-[#582be8]/10 px-2 py-0.5 text-[10px] font-semibold text-[#582be8]">
                    {{ selectedCandidate.facultyBadge }}
                  </span>
                  <h4 class="text-base font-bold text-slate-900 truncate mt-0.5">
                    {{ selectedCandidate.fullName }}
                  </h4>
                  <p class="text-xs text-slate-500 italic mt-0.5 truncate">
                    {{ selectedCandidate.tagline }}
                  </p>
                </div>
              </div>
            </div>

            <!-- Warning Box -->
            <div class="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-800 leading-relaxed mb-6">
              <div class="flex items-start gap-2">
                <i class="fa-solid fa-triangle-exclamation text-amber-600 text-sm mt-0.5 shrink-0" aria-hidden="true"></i>
                <span>
                  <strong>Perhatian:</strong> Setelah suara dikirim dan dikunci, hak suara Anda dinyatakan selesai dan pilihan tidak dapat diubah kembali dengan alasan apa pun.
                </span>
              </div>
            </div>

            <!-- Error Box -->
            <div v-if="submitError" class="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-800 leading-relaxed mb-6">
              <div class="flex items-start gap-2">
                <i class="fa-solid fa-xmark text-red-600 text-sm mt-0.5 shrink-0" aria-hidden="true"></i>
                <div>
                  <strong>Gagal Mengirim Suara:</strong> {{ submitError }}
                </div>
              </div>
            </div>

            <!-- Actions -->
            <div class="flex flex-col-reverse sm:flex-row gap-3">
              <button
                type="button"
                :disabled="isSubmitting"
                class="flex-1 rounded-xl border border-slate-300 py-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition disabled:opacity-50"
                @click="closeConfirmModal"
              >
                Batal / Ubah Pilihan
              </button>

              <button
                type="button"
                :disabled="isSubmitting"
                class="flex-1 rounded-xl bg-[#582be8] py-3 text-xs font-bold text-white shadow-md shadow-purple-600/30 hover:bg-[#471ec7] transition flex items-center justify-center gap-2 disabled:opacity-75 disabled:cursor-not-allowed"
                @click="handleConfirmVote"
              >
                <template v-if="isSubmitting">
                  <i class="fa-solid fa-spinner fa-spin text-sm text-white" aria-hidden="true"></i>
                  <span>Mengunci Suara...</span>
                </template>
                <template v-else>
                  <span>Ya, Kirim &amp; Kunci Suara</span>
                  <i class="fa-solid fa-check text-xs" aria-hidden="true"></i>
                </template>
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Manrope:wght@500;600;700;800&display=swap');
</style>
