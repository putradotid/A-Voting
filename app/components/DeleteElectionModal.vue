<template>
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
        v-if="modelValue && election"
        class="fixed inset-0 z-50 flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-election-modal-title"
      >
        <div
          class="absolute inset-0 bg-slate-900/55 backdrop-blur-sm"
          @click="closeModal"
        ></div>

        <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto border border-red-200">
          <!-- Header Peringatan Merah -->
          <div class="px-6 py-5 bg-gradient-to-r from-red-600 to-rose-600 text-white flex items-start justify-between gap-4">
            <div class="flex items-start gap-3.5 min-w-0">
              <div class="w-11 h-11 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                <svg class="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                </svg>
              </div>
              <div class="min-w-0">
                <h3 id="delete-election-modal-title" class="text-base font-bold tracking-tight">
                  Hapus Agenda Pemilihan
                </h3>
                <p class="text-xs font-semibold text-white/95 mt-0.5 break-words">
                  {{ displayTitle }}
                </p>
                <div class="flex flex-wrap items-center gap-2 mt-2">
                  <span class="inline-flex items-center px-2 py-0.5 rounded-md bg-black/20 text-[11px] font-mono font-semibold text-white">
                    #{{ election.id }}
                  </span>
                  <span class="inline-flex items-center px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-semibold text-white">
                    Status: {{ displayStatus }}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              :disabled="isDeleting"
              @click="closeModal"
              class="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              aria-label="Tutup modal"
            >
              <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div class="p-6 space-y-4">
            <!-- State Loading Preview -->
            <div
              v-if="previewLoading"
              class="flex flex-col items-center justify-center py-8 px-4 rounded-xl bg-slate-50 border border-slate-200 text-center"
            >
              <svg class="w-7 h-7 text-red-600 animate-spin mb-3" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              <p class="text-xs font-semibold text-slate-700">Memuat rincian data pemilihan...</p>
              <p class="text-[11px] text-slate-500 mt-1">Menghitung jumlah DPT, paslon, suara masuk, dan status portal.</p>
            </div>

            <!-- State Error Preview -->
            <div
              v-else-if="previewError"
              class="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 space-y-2"
            >
              <div class="flex items-start gap-2.5">
                <svg class="w-5 h-5 text-red-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <div class="text-xs space-y-1 flex-1">
                  <p class="font-bold">Gagal Memuat Rincian Data</p>
                  <p class="text-red-700 leading-relaxed">{{ previewError }}</p>
                </div>
              </div>
              <div class="pt-1">
                <button
                  type="button"
                  @click="loadPreview(election.id)"
                  class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-100 transition cursor-pointer"
                >
                  <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  Coba Muat Ulang
                </button>
              </div>
            </div>

            <!-- Rincian Data Akan Hilang -->
            <template v-else-if="previewData">
              <!-- Peringatan Status Aktif / Berlangsung / Selesai -->
              <div
                v-if="showActiveWarning"
                class="p-3.5 rounded-xl bg-amber-50 border border-amber-300 flex items-start gap-2.5 text-amber-900"
              >
                <svg class="w-5 h-5 text-amber-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                </svg>
                <div class="text-xs leading-relaxed">
                  <p class="font-bold text-amber-950">
                    {{ previewData.isActiveInPortal ? 'Agenda Sedang Aktif di Portal Pemilih!' : `Peringatan Agenda Berstatus ${displayStatus}` }}
                  </p>
                  <p class="mt-0.5">
                    <template v-if="previewData.isActiveInPortal">
                      Agenda ini sedang aktif/berjalan di portal pemilih dan akan <strong>otomatis dilepas dari status aktif</strong> setelah dihapus.
                    </template>
                    <template v-else>
                      Agenda ini berstatus <strong>{{ displayStatus }}</strong> (sedang aktif/berjalan atau telah dilaksanakan). Jika terpasang di portal pemilih, status aktif akan otomatis dilepas.
                    </template>
                  </p>
                </div>
              </div>

              <!-- Kotak Rincian Data Permanen -->
              <div class="rounded-xl bg-red-50/70 border border-red-200 p-4 space-y-3">
                <p class="text-xs font-bold text-red-900 flex items-center gap-1.5">
                  <svg class="w-4 h-4 text-red-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                  Data berikut akan dihapus secara permanen:
                </p>

                <ul class="space-y-2 text-xs">
                  <li class="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-white border border-red-100">
                    <span class="text-slate-600 font-medium">DPT yang sudah ditambahkan</span>
                    <span class="font-bold text-slate-900 shrink-0">{{ previewData.dptCount }} pemilih terdaftar</span>
                  </li>
                  <li class="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-white border border-red-100">
                    <span class="text-slate-600 font-medium">Paslon / Kandidat yang ditambahkan</span>
                    <span class="font-bold text-slate-900 shrink-0">{{ previewData.candidateCount }} pasangan calon / kandidat</span>
                  </li>
                  <li
                    class="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border"
                    :class="previewData.votesCount > 0 ? 'bg-red-100/90 border-red-300' : 'bg-white border-red-100'"
                  >
                    <span
                      class="font-medium"
                      :class="previewData.votesCount > 0 ? 'text-red-900 font-semibold' : 'text-slate-600'"
                    >
                      Suara masuk yang terekam
                    </span>
                    <span
                      class="font-bold shrink-0"
                      :class="previewData.votesCount > 0 ? 'text-red-700' : 'text-slate-900'"
                    >
                      {{ previewData.votesCount }} suara
                    </span>
                  </li>
                </ul>
              </div>

              <!-- Catatan Penenang -->
              <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-900">
                <svg class="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
                <p class="leading-relaxed">
                  Data induk di <strong>Master Data Mahasiswa</strong> dan <strong>Master Kandidat</strong> tetap aman dan tidak ikut terhapus.
                </p>
              </div>

              <!-- Pengaman Konfirmasi -->
              <div class="pt-1 space-y-3 border-t border-slate-100">
                <label class="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    v-model="hasConfirmedCheckbox"
                    type="checkbox"
                    :disabled="isDeleting"
                    class="mt-0.5 h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500 cursor-pointer"
                  />
                  <span class="text-xs text-slate-700 leading-relaxed">
                    Saya memahami seluruh data DPT, paslon, dan suara pada pemilihan ini akan dihapus permanen.
                  </span>
                </label>

                <div>
                  <label for="confirm-delete-election-input" class="block text-xs font-semibold text-slate-700 mb-1.5">
                    Ketik <span class="font-mono font-bold text-red-600">HAPUS</span> untuk konfirmasi:
                  </label>
                  <input
                    id="confirm-delete-election-input"
                    v-model="confirmText"
                    type="text"
                    autocomplete="off"
                    :disabled="isDeleting"
                    placeholder="HAPUS"
                    class="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 disabled:bg-slate-50"
                  />
                </div>
              </div>
            </template>

            <!-- Error Saat Submit Hapus -->
            <div
              v-if="deleteError"
              class="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium"
            >
              {{ deleteError }}
            </div>
          </div>

          <!-- Footer Actions -->
          <div class="px-6 pb-6 pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              :disabled="isDeleting"
              @click="closeModal"
              class="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              :disabled="!canSubmitDelete"
              @click="handleDelete"
              class="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-md shadow-red-600/25 transition disabled:opacity-45 disabled:shadow-none disabled:cursor-not-allowed cursor-pointer"
            >
              <svg
                v-if="isDeleting"
                class="w-4 h-4 animate-spin text-white"
                fill="none"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              <svg
                v-else
                class="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
              <span>{{ isDeleting ? 'Menghapus...' : 'Hapus Permanen' }}</span>
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useElections, type DeleteElectionPreview } from '~/composables/useElections'

const props = defineProps<{
  modelValue: boolean
  election: {
    id: string
    name: string
    status: string
  } | null
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'deleted', payload: { electionId: string; message: string; clearedActivePortal: boolean }): void
}>()

const { previewDeleteElection, deleteElection } = useElections()

const previewLoading = ref(false)
const previewError = ref('')
const previewData = ref<DeleteElectionPreview | null>(null)
const hasConfirmedCheckbox = ref(false)
const confirmText = ref('')
const isDeleting = ref(false)
const deleteError = ref('')

let latestPreviewToken = 0

const displayTitle = computed(() => previewData.value?.title || props.election?.name || '-')
const displayStatus = computed(() => previewData.value?.status || props.election?.status || '-')

const showActiveWarning = computed(() => {
  if (!previewData.value) return false
  return (
    previewData.value.isActiveInPortal ||
    displayStatus.value === 'Berlangsung' ||
    displayStatus.value === 'Selesai'
  )
})

const canSubmitDelete = computed(() => {
  return (
    !previewLoading.value &&
    !previewError.value &&
    previewData.value !== null &&
    hasConfirmedCheckbox.value &&
    confirmText.value === 'HAPUS' &&
    !isDeleting.value
  )
})

function resetFormState() {
  previewError.value = ''
  previewData.value = null
  hasConfirmedCheckbox.value = false
  confirmText.value = ''
  isDeleting.value = false
  deleteError.value = ''
}

async function loadPreview(electionId: string) {
  const token = ++latestPreviewToken
  previewLoading.value = true
  previewError.value = ''
  previewData.value = null

  const res = await previewDeleteElection(electionId)
  if (token !== latestPreviewToken) return

  previewLoading.value = false
  if (!res.success || !res.data) {
    previewError.value = res.message || 'Gagal memuat rincian data pemilihan.'
    return
  }

  previewData.value = res.data
}

watch(
  () => [props.modelValue, props.election?.id] as const,
  ([isOpen, electionId]) => {
    if (isOpen && electionId) {
      resetFormState()
      loadPreview(electionId)
    } else if (!isOpen) {
      latestPreviewToken++
      resetFormState()
      previewLoading.value = false
    }
  },
  { immediate: true }
)

function closeModal() {
  if (isDeleting.value) return
  emit('update:modelValue', false)
}

async function handleDelete() {
  if (!props.election || !canSubmitDelete.value) return

  isDeleting.value = true
  deleteError.value = ''

  const electionId = props.election.id
  const res = await deleteElection(electionId, confirmText.value)
  isDeleting.value = false

  if (!res.success) {
    deleteError.value = res.message || 'Gagal menghapus agenda pemilihan.'
    return
  }

  emit('update:modelValue', false)
  emit('deleted', {
    electionId,
    message: res.message,
    clearedActivePortal: Boolean(res.clearedActivePortal)
  })
}
</script>
