<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { useAdminAuth } from '~/composables/useAdminAuth'
import { useElections } from '~/composables/useElections'

definePageMeta({
  layout: 'admin',
  middleware: 'admin-auth'
})

const { user } = useAdminAuth()
const { elections, fetchElections } = useElections()

// ─── Scanner & Verifikasi Resi State ─────────────────────────────────────────
const scannerMode = ref<'camera' | 'manual'>('camera')
const manualReceiptInput = ref('')
const selectedElectionId = ref<string>('')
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
    console.error('[VerifyReceipt] Gagal memulai kamera scanner:', err)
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

onMounted(async () => {
  await fetchElections()
  const active = elections.value.find(e => e.status === 'Berlangsung')
  if (active) {
    selectedElectionId.value = active.id
  }
})

onUnmounted(async () => {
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
          <span class="font-bold text-[#582be8]">Verifikasi Resi Suara</span>
        </div>

        <h1 class="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          Verifikasi Resi Suara
        </h1>

        <p class="mt-1.5 max-w-3xl text-xs sm:text-sm text-slate-500 leading-relaxed">
          Pindai stempel QR Code atau masukkan token hash bukti pencoblosan pemilih untuk memverifikasi keabsahan hak suara yang telah tercatat di sistem tanpa melanggar asas kerahasiaan pilihan (LUBER).
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2.5">
        <NuxtLink
          to="/admin/audit"
          class="inline-flex items-center gap-2 rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 cursor-pointer"
        >
          <span class="material-symbols-outlined text-lg text-slate-500">equalizer</span>
          Rekapitulasi Suara &amp; Kuorum
        </NuxtLink>
      </div>
    </section>

    <!-- ═════════════════════════════════════════════════════════════════
         PANEL VERIFIKASI RESI: 2 KOLOM (SCANNER/INPUT & HASIL VALIDASI)
    ══════════════════════════════════════════════════════════════════ -->
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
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
                  'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap',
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
                  'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap',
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

        <!-- Filter Agenda Pemilihan -->
        <div class="mt-6 pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
          <span class="font-semibold text-slate-600">Filter Agenda Pemilihan:</span>
          <select
            v-model="selectedElectionId"
            class="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 outline-none focus:border-[#582be8] cursor-pointer"
          >
            <option value="">Semua Agenda Pemilihan</option>
            <option v-for="e in elections" :key="e.id" :value="e.id">
              {{ e.name }} ({{ e.status }})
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
