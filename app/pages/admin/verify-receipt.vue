<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, onUnmounted } from 'vue'
import { useAdminAuth } from '~/composables/useAdminAuth'
import { useElections } from '~/composables/useElections'

definePageMeta({
  layout: 'admin',
  middleware: 'admin-auth'
})

const { user } = useAdminAuth()
const { elections, activeElectionId, fetchElections, fetchActiveElection } = useElections()

// ─── Types ───────────────────────────────────────────────────────────────────
type VerificationOutcome = 'valid' | 'not_found' | 'invalid_format' | 'error'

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
  outcome: VerificationOutcome
  message?: string
  rawPreview?: string
  checkedElectionId?: string
  data?: VerificationResponseData
}

interface ParsedReceiptToken {
  ok: boolean
  token?: string
  reason?: string
  preview?: string
}

interface CameraDeviceOption {
  deviceId: string
  label: string
}

interface StreamDiagnosticInfo {
  ok: boolean
  cancelled?: boolean
  diagnostic?: string
  compactDiagnostic?: string
  resolutionLabel?: string
  deviceId?: string | null
}

// ─── Scanner & Verifikasi Resi State ─────────────────────────────────────────
const scannerMode = ref<'camera' | 'manual'>('camera')
const manualReceiptInput = ref('')
// Default '' = Semua Agenda Pemilihan agar seluruh resi sah lintas agenda langsung terbaca
const selectedElectionId = ref<string>('')

const isScanning = ref(false)
const isStartingCamera = ref(false)
const isProcessingImage = ref(false)
const processingImageSource = ref<'capture' | 'upload'>('upload')
const isVerifying = ref(false)
const isScanLocked = ref(false)

const scannerError = ref<string | null>(null)
const scannerErrorCode = ref<string | null>(null)
const activeCameraLabel = ref<string | null>(null)
const activeStreamNotice = ref<string | null>(null)
const activeDiagnosticLine = ref<string | null>(null)
const availableCameras = ref<CameraDeviceOption[]>([])
const currentActiveDeviceId = ref<string | null>(null)
const lastCheckedToken = ref<string>('')
const verificationResult = ref<VerificationResult | null>(null)

const videoRef = ref<HTMLVideoElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const rearCameraCaptureInputRef = ref<HTMLInputElement | null>(null)

// ─── Internal Runtime Handles (Zero Vue Reactivity Overhead) ─────────────────
let activeMediaStream: MediaStream | null = null
let activeCameraSessionId = 0
let scanLoopTimer: ReturnType<typeof setTimeout> | null = null
let isComponentUnmounted = false
let scanTickCount = 0

let scanCanvas: HTMLCanvasElement | null = null
let flipCanvas: HTMLCanvasElement | null = null
let invertCanvas: HTMLCanvasElement | null = null

let nativeBarcodeDetector: any | null | undefined = undefined
let html5FileDecoder: any | null = null
let fileDecoderQueue: Promise<string | null> = Promise.resolve(null)

// ─── Token Extraction & Normalization ────────────────────────────────────────
const HEX_64_REGEX = /^[0-9a-f]{64}$/i
const GENERAL_TOKEN_REGEX = /^[a-zA-Z0-9_-]{16,128}$/

function truncateSafePreview(raw: string, maxLen = 64): string {
  const compact = raw.replace(/\s+/g, ' ').trim()
  if (compact.length <= maxLen) return compact
  return `${compact.slice(0, maxLen)}...`
}

function normalizeCandidateToken(candidate: string): string | null {
  const cleaned = candidate.replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
  if (!cleaned) return null
  if (HEX_64_REGEX.test(cleaned)) {
    return cleaned.toLowerCase()
  }
  if (GENERAL_TOKEN_REGEX.test(cleaned)) {
    return cleaned
  }
  return null
}

function extractReceiptToken(rawText: string, strictMode = true): ParsedReceiptToken {
  const trimmed = String(rawText || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
  if (!trimmed) {
    return { ok: false, reason: 'Kode resi / isi QR Code kosong.' }
  }

  const preview = truncateSafePreview(trimmed)

  // 1. Format utama A-Vote (receipt.vue): string hex HMAC-SHA256 64 karakter murni
  if (HEX_64_REGEX.test(trimmed)) {
    return { ok: true, token: trimmed.toLowerCase() }
  }

  // 2. Format JSON (mis. {"receiptToken":"..."} atau {"token":"..."} atau {"hash":"..."})
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed)
      const jsonCandidate = parsed?.receiptToken || parsed?.voterReceiptToken || parsed?.token || parsed?.hash
      if (typeof jsonCandidate === 'string') {
        const normalized = normalizeCandidateToken(jsonCandidate)
        if (normalized) {
          return { ok: true, token: normalized }
        }
      }
      return {
        ok: false,
        reason: 'Payload JSON pada QR Code tidak memiliki field token/hash resi yang sah.',
        preview
      }
    } catch {
      // Lanjut ke pengecekan lain jika bukan JSON valid
    }
  }

  // 3. Format URL atau query string berparameter (?token=... / ?hash=... / ?receiptToken=...)
  if (/^https?:\/\//i.test(trimmed) || /(?:^|[?&])(?:receiptToken|token|hash)=/i.test(trimmed)) {
    try {
      if (/^https?:\/\//i.test(trimmed)) {
        const url = new URL(trimmed)
        const paramToken =
          url.searchParams.get('receiptToken') ||
          url.searchParams.get('token') ||
          url.searchParams.get('hash')
        if (paramToken) {
          const normalized = normalizeCandidateToken(paramToken)
          if (normalized) {
            return { ok: true, token: normalized }
          }
        }
      }
    } catch {
      // Abaikan parse error URL, lanjut ke regex query param
    }

    const match = trimmed.match(/(?:^|[?&])(?:receiptToken|token|hash)=([a-zA-Z0-9_-]+)/i)
    if (match?.[1]) {
      const normalized = normalizeCandidateToken(match[1])
      if (normalized) {
        return { ok: true, token: normalized }
      }
    }

    if (strictMode) {
      return {
        ok: false,
        reason: 'QR Code berisi tautan web umum tanpa parameter token atau hash resi suara.',
        preview
      }
    }
  }

  // 4. Tolak konten QR standar non-resi (Wi-Fi, vCard, mailto, tel, kalimat berspasi)
  if (/^(WIFI:|BEGIN:VCARD|mailto:|tel:|sms:)/i.test(trimmed) || /\s/.test(trimmed)) {
    if (strictMode) {
      return {
        ok: false,
        reason: 'Konten QR Code bukan format token bukti suara A-Vote.',
        preview
      }
    }
  }

  // 5. Token alfanumerik kontigu umum (mis. token uji manual/legacy >= 16 karakter)
  const generalNormalized = normalizeCandidateToken(trimmed)
  if (generalNormalized) {
    return { ok: true, token: generalNormalized }
  }

  if (!strictMode) {
    // Pada input teks manual, izinkan pengujian karakter non-kosong ke endpoint agar bisa diuji valid/invalid-nya
    return { ok: true, token: trimmed }
  }

  return {
    ok: false,
    reason: 'Format QR Code tidak sesuai struktur token resi PEMIRA (HMAC-SHA256 64 karakter heksadesimal).',
    preview
  }
}

// ─── Native BarcodeDetector + Html5Qrcode Image Fallback ─────────────────────
async function getNativeBarcodeDetector(): Promise<any | null> {
  if (nativeBarcodeDetector !== undefined) {
    return nativeBarcodeDetector
  }
  if (!import.meta.client || typeof (window as any).BarcodeDetector === 'undefined') {
    nativeBarcodeDetector = null
    return null
  }
  try {
    const DetectorCtor = (window as any).BarcodeDetector
    if (typeof DetectorCtor.getSupportedFormats === 'function') {
      const formats: string[] = await DetectorCtor.getSupportedFormats()
      if (!formats.includes('qr_code')) {
        nativeBarcodeDetector = null
        return null
      }
    }
    nativeBarcodeDetector = new DetectorCtor({ formats: ['qr_code'] })
    return nativeBarcodeDetector
  } catch {
    nativeBarcodeDetector = null
    return null
  }
}

async function getHtml5FileDecoder(): Promise<any | null> {
  if (html5FileDecoder) {
    return html5FileDecoder
  }
  if (!import.meta.client) return null
  const hostEl = document.getElementById('qr-file-decoder-host')
  if (!hostEl) return null

  const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode')
  html5FileDecoder = new Html5Qrcode('qr-file-decoder-host', {
    formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
    useBarCodeDetectorIfSupported: false,
    verbose: false
  })
  return html5FileDecoder
}

function getOrCreateCanvas(current: HTMLCanvasElement | null, width: number, height: number): HTMLCanvasElement {
  const canvas = current || document.createElement('canvas')
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  return canvas
}

function renderSourceToCanvas(
  target: HTMLCanvasElement,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  options: { flipX?: boolean; invert?: boolean; padding?: number } = {}
) {
  const padding = options.padding ?? 0
  const drawW = target.width - padding * 2
  const drawH = target.height - padding * 2
  const ctx = target.getContext('2d', { willReadFrequently: true })
  if (!ctx) return

  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, target.width, target.height)

  if (options.invert && 'filter' in ctx) {
    ctx.filter = 'invert(1)'
  }
  if (options.flipX) {
    ctx.translate(target.width, 0)
    ctx.scale(-1, 1)
  }

  ctx.drawImage(source, 0, 0, srcW, srcH, padding, padding, drawW, drawH)
  ctx.restore()
}

function canvasToPngFile(canvas: HTMLCanvasElement): Promise<File | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          resolve(null)
          return
        }
        resolve(new File([blob], 'qr-frame.jpg', { type: 'image/jpeg' }))
      },
      'image/jpeg',
      0.92
    )
  })
}

function decodeCanvasViaFallback(canvas: HTMLCanvasElement): Promise<string | null> {
  const run = async (): Promise<string | null> => {
    if (isComponentUnmounted) return null
    const decoder = await getHtml5FileDecoder()
    if (!decoder) return null
    const file = await canvasToPngFile(canvas)
    if (!file) return null
    try {
      const text = await decoder.scanFile(file, false)
      return text ? String(text) : null
    } catch {
      return null
    }
  }
  const next = fileDecoderQueue.then(run, run)
  fileDecoderQueue = next.catch(() => null)
  return next
}

async function decodeFromVisualSource(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  includeExtendedPasses: boolean,
  maxDim = 1080
): Promise<string | null> {
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH))
  const drawW = Math.max(120, Math.round(srcW * scale))
  const drawH = Math.max(120, Math.round(srcH * scale))
  const padding = 24
  const canvasW = drawW + padding * 2
  const canvasH = drawH + padding * 2

  scanCanvas = getOrCreateCanvas(scanCanvas, canvasW, canvasH)
  renderSourceToCanvas(scanCanvas, source, srcW, srcH, { padding })

  const detector = await getNativeBarcodeDetector()
  if (detector) {
    // Pass 1: Normal (0°, 90°, 180°, 270° otomatis oleh BarcodeDetector)
    try {
      const normalHits = await detector.detect(scanCanvas)
      if (normalHits?.[0]?.rawValue) {
        return String(normalHits[0].rawValue)
      }
    } catch {
      // Lanjut pass berikutnya
    }

    // Pass 2: Flip horizontal (mengatasi mirror webcam/selfie)
    flipCanvas = getOrCreateCanvas(flipCanvas, canvasW, canvasH)
    renderSourceToCanvas(flipCanvas, source, srcW, srcH, { flipX: true, padding })
    try {
      const flipHits = await detector.detect(flipCanvas)
      if (flipHits?.[0]?.rawValue) {
        return String(flipHits[0].rawValue)
      }
    } catch {
      // Lanjut pass berikutnya
    }

    // Pass 3 (berkala / saat upload): Inversi warna (dark mode invert)
    if (includeExtendedPasses) {
      invertCanvas = getOrCreateCanvas(invertCanvas, canvasW, canvasH)
      renderSourceToCanvas(invertCanvas, source, srcW, srcH, { invert: true, padding })
      try {
        const invertHits = await detector.detect(invertCanvas)
        if (invertHits?.[0]?.rawValue) {
          return String(invertHits[0].rawValue)
        }
      } catch {
        // Lanjut ke ZXing fallback
      }
    }
  }

  // Fallback ZXing (untuk Firefox/Safari atau saat BarcodeDetector tidak mendeteksi sudut tertentu)
  if (!detector || includeExtendedPasses) {
    const zxingNormal = await decodeCanvasViaFallback(scanCanvas)
    if (zxingNormal) return zxingNormal

    flipCanvas = getOrCreateCanvas(flipCanvas, canvasW, canvasH)
    renderSourceToCanvas(flipCanvas, source, srcW, srcH, { flipX: true, padding })
    const zxingFlip = await decodeCanvasViaFallback(flipCanvas)
    if (zxingFlip) return zxingFlip

    if (includeExtendedPasses) {
      invertCanvas = getOrCreateCanvas(invertCanvas, canvasW, canvasH)
      renderSourceToCanvas(invertCanvas, source, srcW, srcH, { invert: true, padding })
      const zxingInvert = await decodeCanvasViaFallback(invertCanvas)
      if (zxingInvert) return zxingInvert
    }
  }

  return null
}

// ─── Camera Lifecycle & Error Handling ───────────────────────────────────────
function clearScanLoopTimer() {
  if (scanLoopTimer) {
    clearTimeout(scanLoopTimer)
    scanLoopTimer = null
  }
}

function stopMediaStream(stream: MediaStream | null) {
  if (!stream) return
  for (const track of stream.getTracks()) {
    try {
      track.stop()
    } catch {
      // Abaikan error saat menghentikan track
    }
  }
}

function stopCameraScanner() {
  activeCameraSessionId++
  clearScanLoopTimer()
  stopMediaStream(activeMediaStream)
  activeMediaStream = null

  if (videoRef.value) {
    try {
      videoRef.value.pause()
      videoRef.value.srcObject = null
    } catch {
      // Abaikan error video reset
    }
  }

  isScanning.value = false
  isStartingCamera.value = false
  activeCameraLabel.value = null
  activeStreamNotice.value = null
}

function formatCameraError(err: any): { code: string; message: string } {
  const errName = String(err?.name || 'CameraError')
  const rawMsg = String(err?.message || err || '')
  const normalized = `${errName} ${rawMsg}`.toLowerCase()

  if (
    errName === 'NotAllowedError' ||
    errName === 'PermissionDeniedError' ||
    normalized.includes('permission denied') ||
    normalized.includes('notallowederror')
  ) {
    return {
      code: errName === 'CameraError' ? 'NotAllowedError' : errName,
      message: 'Izin kamera ditolak oleh pengguna atau browser. Aktifkan izin kamera pada pengaturan situs browser, atau gunakan Unggah Gambar QR / mode Input Hash.'
    }
  }

  if (
    errName === 'NotFoundError' ||
    errName === 'DevicesNotFoundError' ||
    normalized.includes('requested device not found')
  ) {
    return {
      code: errName === 'CameraError' ? 'NotFoundError' : errName,
      message: 'Perangkat kamera tidak ditemukan pada HP atau komputer ini. Gunakan opsi Unggah Gambar QR atau Input Hash manual.'
    }
  }

  if (
    errName === 'NotReadableError' ||
    errName === 'TrackStartError' ||
    normalized.includes('could not start video source')
  ) {
    return {
      code: errName === 'CameraError' ? 'NotReadableError' : errName,
      message: 'Kamera sedang digunakan oleh aplikasi lain atau tidak bisa diakses sistem. Tutup aplikasi kamera lain lalu coba kembali.'
    }
  }

  if (
    errName === 'OverconstrainedError' ||
    errName === 'ConstraintNotSatisfiedError'
  ) {
    return {
      code: errName === 'CameraError' ? 'OverconstrainedError' : errName,
      message: 'Resolusi atau mode kamera tidak kompatibel dengan perangkat ini, dan kamera cadangan juga gagal dimulai.'
    }
  }

  if (errName === 'SecurityError' || normalized.includes('secure context') || normalized.includes('only secure origins')) {
    return {
      code: errName === 'CameraError' ? 'SecurityError' : errName,
      message: 'Akses kamera diblokir karena koneksi tidak aman (wajib HTTPS atau localhost). Buka melalui HTTPS atau gunakan Unggah Gambar QR / Input Hash.'
    }
  }

  if (errName === 'AbortError') {
    return {
      code: 'AbortError',
      message: 'Inisialisasi kamera terhenti sebelum stream aktif. Silakan tekan Mulai Kamera Scanner kembali.'
    }
  }

  return {
    code: errName,
    message: rawMsg
      ? `Tidak dapat mengakses kamera (${rawMsg}). Gunakan Unggah Gambar QR atau mode Input Hash.`
      : 'Tidak dapat mengakses perangkat kamera. Gunakan Unggah Gambar QR atau mode Input Hash.'
  }
}

function isFallbackEligibleCameraError(err: any): boolean {
  const name = String(err?.name || '')
  return [
    'OverconstrainedError',
    'ConstraintNotSatisfiedError',
    'NotFoundError',
    'DevicesNotFoundError'
  ].includes(name)
}

function formatCameraLabelFromTrack(track: MediaStreamTrack | undefined, camIdx: number, totalCams: number): string {
  const settings = track?.getSettings?.()
  const rawLabel = (track?.label || '').toLowerCase()
  let baseLabel = 'Kamera Aktif'

  if (settings?.facingMode === 'environment' || /\b(back|rear|environment)\b/.test(rawLabel)) {
    baseLabel = 'Kamera Belakang'
  } else if (settings?.facingMode === 'user' || /\b(front|user|selfie)\b/.test(rawLabel)) {
    baseLabel = 'Kamera Depan'
  } else if (track?.label) {
    baseLabel = track.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*/gi, '').trim() || 'Kamera Aktif'
  }

  if (totalCams >= 2 && camIdx >= 0) {
    return `${baseLabel} (${camIdx + 1}/${totalCams})`
  }
  return baseLabel
}

function formatFriendlyDeviceName(rawLabel: string, index: number): string {
  const cleaned = rawLabel.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*/gi, '').trim()
  if (!cleaned) return `Kamera ${index + 1}`
  return cleaned
}

async function refreshAvailableCameras(): Promise<CameraDeviceOption[]> {
  if (!import.meta.client || !navigator.mediaDevices?.enumerateDevices) {
    return []
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    const videoInputs = devices.filter(d => d.kind === 'videoinput')
    const mapped = videoInputs.map((d, idx) => ({
      deviceId: d.deviceId,
      label: formatFriendlyDeviceName(d.label, idx)
    }))
    availableCameras.value = mapped
    return mapped
  } catch {
    return availableCameras.value
  }
}

function waitForMetadata(videoEl: HTMLVideoElement, timeoutMs = 2500): Promise<void> {
  if (videoEl.readyState >= 1) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const finish = () => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      videoEl.removeEventListener('loadedmetadata', finish)
      videoEl.removeEventListener('loadeddata', finish)
      resolve()
    }
    timer = setTimeout(finish, timeoutMs)
    videoEl.addEventListener('loadedmetadata', finish, { once: true })
    videoEl.addEventListener('loadeddata', finish, { once: true })
  })
}

function buildStreamDiagnostic(videoEl: HTMLVideoElement, track?: MediaStreamTrack): string {
  const vw = videoEl.videoWidth || 0
  const vh = videoEl.videoHeight || 0
  const rs = videoEl.readyState
  const ts = track ? track.readyState : 'none'
  const muted = track ? String(track.muted) : 'unknown'
  return `videoWidth=${vw}, videoHeight=${vh}, readyState=${rs}, trackState=${ts}, muted=${muted}`
}

function buildCompactDiagnostic(videoEl: HTMLVideoElement, track?: MediaStreamTrack): string {
  const vw = videoEl.videoWidth || 0
  const vh = videoEl.videoHeight || 0
  const rs = videoEl.readyState
  const ts = track ? track.readyState : 'none'
  const muted = track ? String(track.muted) : 'unknown'
  return `res: ${vw}x${vh} • rs: ${rs} • state: ${ts} • muted: ${muted}`
}

function isRearCameraLabel(label: string): boolean {
  return /\b(back|rear|environment|belakang)\b/i.test(label)
}

function isAuxiliaryLensLabel(label: string): boolean {
  return /\b(ultra|wide|macro|depth|tele|tof|mono|aux|ircam|ir)\b/i.test(label)
}

async function waitForVideoFrames(
  videoEl: HTMLVideoElement,
  stream: MediaStream,
  sessionId: number,
  timeoutMs = 2600
): Promise<StreamDiagnosticInfo> {
  const track = stream.getVideoTracks()[0]
  const deviceId = track?.getSettings?.()?.deviceId || null
  const startedAt = Date.now()

  while (Date.now() - startedAt < timeoutMs) {
    if (sessionId !== activeCameraSessionId || isComponentUnmounted || scannerMode.value !== 'camera') {
      return { ok: false, cancelled: true, deviceId }
    }

    if (!track || track.readyState === 'ended') {
      return {
        ok: false,
        deviceId,
        diagnostic: buildStreamDiagnostic(videoEl, track),
        compactDiagnostic: buildCompactDiagnostic(videoEl, track)
      }
    }

    if (
      videoEl.videoWidth > 0 &&
      videoEl.videoHeight > 0 &&
      videoEl.readyState >= 2 &&
      track.readyState === 'live' &&
      track.muted !== true
    ) {
      return {
        ok: true,
        deviceId,
        resolutionLabel: `${videoEl.videoWidth}×${videoEl.videoHeight}`,
        compactDiagnostic: buildCompactDiagnostic(videoEl, track)
      }
    }

    await new Promise(resolve => setTimeout(resolve, 120))
  }

  return {
    ok: false,
    deviceId,
    diagnostic: buildStreamDiagnostic(videoEl, track),
    compactDiagnostic: buildCompactDiagnostic(videoEl, track)
  }
}

async function openAndVerifyCameraStream(
  constraints: MediaStreamConstraints,
  sessionId: number
): Promise<{ stream: MediaStream; probe: StreamDiagnosticInfo }> {
  const stream = await navigator.mediaDevices.getUserMedia(constraints)

  if (sessionId !== activeCameraSessionId || isComponentUnmounted || scannerMode.value !== 'camera') {
    stopMediaStream(stream)
    throw Object.assign(new Error('Sesi kamera dibatalkan.'), { name: 'SessionCancelledError' })
  }

  const videoEl = videoRef.value
  if (!videoEl) {
    stopMediaStream(stream)
    throw new Error('Elemen video scanner tidak siap.')
  }

  // Setel atribut & properti SEBELUM srcObject (kompatibilitas Android Chrome/WebView)
  videoEl.muted = true
  videoEl.defaultMuted = true
  videoEl.autoplay = true
  videoEl.playsInline = true
  videoEl.setAttribute('muted', '')
  videoEl.setAttribute('playsinline', '')
  videoEl.setAttribute('webkit-playsinline', 'true')
  videoEl.srcObject = stream

  await waitForMetadata(videoEl, 2500)

  if (sessionId !== activeCameraSessionId || isComponentUnmounted || scannerMode.value !== 'camera') {
    stopMediaStream(stream)
    videoEl.srcObject = null
    throw Object.assign(new Error('Sesi kamera dibatalkan.'), { name: 'SessionCancelledError' })
  }

  try {
    await videoEl.play()
  } catch (playErr: any) {
    stopMediaStream(stream)
    videoEl.srcObject = null
    throw Object.assign(
      new Error(`Gagal memutar stream video kamera: ${playErr?.message || playErr}`),
      { name: playErr?.name || 'VideoPlayError' }
    )
  }

  const probe = await waitForVideoFrames(videoEl, stream, sessionId, 2600)
  if (probe.cancelled) {
    stopMediaStream(stream)
    videoEl.srcObject = null
    throw Object.assign(new Error('Sesi kamera dibatalkan.'), { name: 'SessionCancelledError' })
  }

  if (!probe.ok) {
    stopMediaStream(stream)
    videoEl.srcObject = null
    throw Object.assign(new Error(`Stream kamera tidak mengirim frame video (${probe.diagnostic || 'black-frame'}).`), {
      name: 'BlackStreamError',
      diagnostic: probe.diagnostic,
      compactDiagnostic: probe.compactDiagnostic,
      failedDeviceId: probe.deviceId
    })
  }

  return { stream, probe }
}

async function acquireVerifiedCameraStream(
  sessionId: number,
  preferredDeviceId?: string | null
): Promise<{ stream: MediaStream; probe: StreamDiagnosticInfo; usedFallback: boolean; fallbackReason?: string }> {
  const tryConstraint = async (constraints: MediaStreamConstraints) => {
    return await openAndVerifyCameraStream(constraints, sessionId)
  }

  // Jika pengguna memilih lensa spesifik lewat tombol Ganti Kamera
  if (preferredDeviceId) {
    try {
      const opened = await tryConstraint({ audio: false, video: { deviceId: { exact: preferredDeviceId } } })
      return { stream: opened.stream, probe: opened.probe, usedFallback: false }
    } catch (err: any) {
      if (err?.name === 'SessionCancelledError') throw err
      if (!isFallbackEligibleCameraError(err) && err?.name !== 'BlackStreamError') throw err
      const opened = await tryConstraint({ audio: false, video: { deviceId: preferredDeviceId } })
      return { stream: opened.stream, probe: opened.probe, usedFallback: false }
    }
  }

  const triedDeviceIds = new Set<string>()
  let lastError: any = null

  // Tahap 1: Prioritaskan Kamera Belakang utama via ideal environment (tanpa constraint resolusi ketat)
  try {
    const opened = await tryConstraint({ audio: false, video: { facingMode: { ideal: 'environment' } } })
    return { stream: opened.stream, probe: opened.probe, usedFallback: false }
  } catch (err: any) {
    if (err?.name === 'SessionCancelledError') throw err
    lastError = err
    if (err?.failedDeviceId) triedDeviceIds.add(String(err.failedDeviceId))
    const canFallback = isFallbackEligibleCameraError(err) || err?.name === 'BlackStreamError' || err?.name === 'VideoPlayError'
    if (!canFallback) throw err
  }

  // Tahap 2: Enumerasi videoinput dan pilih kamera belakang utama (hindari ultra/wide/macro/depth/tele dulu)
  const devices = await refreshAvailableCameras()
  const rearPrimary = devices.filter(
    d => isRearCameraLabel(d.label) && !isAuxiliaryLensLabel(d.label) && !triedDeviceIds.has(d.deviceId)
  )
  const rearSecondary = devices.filter(
    d => isRearCameraLabel(d.label) && isAuxiliaryLensLabel(d.label) && !triedDeviceIds.has(d.deviceId)
  )
  const rearCandidates = [...rearPrimary, ...rearSecondary]

  for (const rearCam of rearCandidates) {
    try {
      triedDeviceIds.add(rearCam.deviceId)
      const opened = await tryConstraint({ audio: false, video: { deviceId: { exact: rearCam.deviceId } } })
      return {
        stream: opened.stream,
        probe: opened.probe,
        usedFallback: true,
        fallbackReason: `Lensa belakang terpilih (${rearCam.label})`
      }
    } catch (err: any) {
      if (err?.name === 'SessionCancelledError') throw err
      lastError = err
      const canFallback = isFallbackEligibleCameraError(err) || err?.name === 'BlackStreamError' || err?.name === 'VideoPlayError'
      if (!canFallback) throw err
    }
  }

  // Tahap 3: Fallback ke kamera depan / default hanya bila perangkat memang tidak punya kamera belakang yang aktif (mis. webcam laptop)
  const desktopOrFrontFallbacks: MediaStreamConstraints[] = [
    { audio: false, video: { facingMode: 'user' } },
    { audio: false, video: true }
  ]

  for (const constraints of desktopOrFrontFallbacks) {
    try {
      const opened = await tryConstraint(constraints)
      return {
        stream: opened.stream,
        probe: opened.probe,
        usedFallback: true,
        fallbackReason: 'Menggunakan kamera depan / webcam default'
      }
    } catch (err: any) {
      if (err?.name === 'SessionCancelledError') throw err
      lastError = err
      const canFallback = isFallbackEligibleCameraError(err) || err?.name === 'BlackStreamError' || err?.name === 'VideoPlayError'
      if (!canFallback) throw err
    }
  }

  throw lastError || new Error('Semua konfigurasi kamera gagal dimulai.')
}

function scheduleNextScanTick(delayMs = 180) {
  clearScanLoopTimer()
  if (!isScanning.value || isScanLocked.value || isVerifying.value || isComponentUnmounted) {
    return
  }
  scanLoopTimer = setTimeout(runCameraScanFrame, delayMs)
}

async function runCameraScanFrame() {
  if (!isScanning.value || isScanLocked.value || isVerifying.value || isComponentUnmounted) {
    return
  }

  const videoEl = videoRef.value
  const track = activeMediaStream?.getVideoTracks()?.[0]
  if (track && track.readyState === 'ended') {
    activeDiagnosticLine.value = buildCompactDiagnostic(videoEl!, track)
    stopCameraScanner()
    scannerErrorCode.value = 'TrackEndedError'
    scannerError.value = 'Koneksi stream kamera terputus. Tekan Mulai Kamera Scanner, Ganti Kamera, atau Buka Kamera Belakang.'
    return
  }

  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    if (videoEl) {
      activeDiagnosticLine.value = buildCompactDiagnostic(videoEl, track)
    }
    scheduleNextScanTick(180)
    return
  }

  scanTickCount++
  if (scanTickCount % 6 === 0) {
    activeDiagnosticLine.value = buildCompactDiagnostic(videoEl, track)
  }
  const includeExtendedPasses = scanTickCount % 3 === 0

  try {
    const decodedText = await decodeFromVisualSource(
      videoEl,
      videoEl.videoWidth,
      videoEl.videoHeight,
      includeExtendedPasses,
      1080
    )
    if (decodedText && !isScanLocked.value && !isComponentUnmounted) {
      await handleDecodedQrPayload(decodedText)
      return
    }
  } catch {
    // Frame tunggal gagal diparse -> lanjut ke frame berikutnya
  }

  scheduleNextScanTick(180)
}

async function startCameraScanner(preferredDeviceId?: string | null) {
  if (!import.meta.client || isStartingCamera.value) return
  if (isScanning.value && !preferredDeviceId) return

  if (isScanning.value && preferredDeviceId) {
    stopCameraScanner()
  }

  if (preferredDeviceId) {
    currentActiveDeviceId.value = preferredDeviceId
  }

  scannerError.value = null
  scannerErrorCode.value = null
  activeStreamNotice.value = null
  activeDiagnosticLine.value = null
  isScanLocked.value = false

  if (!window.isSecureContext) {
    scannerErrorCode.value = 'SecurityError'
    scannerError.value = 'Akses kamera diblokir karena koneksi tidak aman (wajib HTTPS atau localhost). Gunakan Buka Kamera Belakang, Unggah Gambar QR, atau Input Hash.'
    return
  }

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    scannerErrorCode.value = 'NotSupportedError'
    scannerError.value = 'Browser atau perangkat tidak mendukung API kamera (getUserMedia). Gunakan tombol Buka Kamera Belakang, Unggah Gambar QR, atau Input Hash.'
    return
  }

  isStartingCamera.value = true
  const sessionId = ++activeCameraSessionId
  scanTickCount = 0

  try {
    const { stream, probe, usedFallback, fallbackReason } = await acquireVerifiedCameraStream(sessionId, preferredDeviceId)

    if (sessionId !== activeCameraSessionId || isComponentUnmounted || scannerMode.value !== 'camera') {
      stopMediaStream(stream)
      return
    }

    activeMediaStream = stream
    const track = stream.getVideoTracks()[0]
    const settings = track?.getSettings?.()
    const deviceId = settings?.deviceId || preferredDeviceId || null
    currentActiveDeviceId.value = deviceId

    const cams = await refreshAvailableCameras()
    const camIdx = deviceId ? cams.findIndex(c => c.deviceId === deviceId) : -1
    activeCameraLabel.value = formatCameraLabelFromTrack(track, camIdx, cams.length)
    activeDiagnosticLine.value = probe.compactDiagnostic || null

    if (usedFallback && (fallbackReason || probe.resolutionLabel)) {
      activeStreamNotice.value = fallbackReason
        ? `${fallbackReason}${probe.resolutionLabel ? ` (${probe.resolutionLabel})` : ''}.`
        : `Mode kamera cadangan aktif (${probe.resolutionLabel}).`
    }

    isScanning.value = true
    scheduleNextScanTick(150)
  } catch (err: any) {
    if (err?.name === 'SessionCancelledError') {
      return
    }
    console.error('[VerifyReceipt] Gagal memulai kamera scanner:', err)
    await refreshAvailableCameras()
    stopCameraScanner()

    if (err?.compactDiagnostic) {
      activeDiagnosticLine.value = err.compactDiagnostic
    }

    if (err?.name === 'BlackStreamError') {
      scannerErrorCode.value = `BlackStreamError (${err?.compactDiagnostic || err?.diagnostic || 'res: 0x0'})`
      scannerError.value = 'Live kamera belum menerima frame gambar (0x0 / layar hitam). Silakan langsung ketuk tombol hijau "Buka Kamera Belakang" di bawah untuk memotret QR memakai aplikasi kamera bawaan HP, atau coba "Ganti Kamera".'
      return
    }

    const formatted = formatCameraError(err)
    scannerErrorCode.value = formatted.code
    scannerError.value = formatted.message
  } finally {
    if (sessionId === activeCameraSessionId) {
      isStartingCamera.value = false
    }
  }
}

async function switchCameraDevice() {
  if (isStartingCamera.value) return
  const cams = availableCameras.value.length >= 2
    ? availableCameras.value
    : await refreshAvailableCameras()

  if (cams.length < 2) {
    await startCameraScanner()
    return
  }

  const currentIdx = currentActiveDeviceId.value
    ? cams.findIndex(c => c.deviceId === currentActiveDeviceId.value)
    : -1
  const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % cams.length : 0
  const nextCam = cams[nextIdx]
  if (!nextCam) return

  stopCameraScanner()
  await startCameraScanner(nextCam.deviceId)
}

function switchScannerMode(mode: 'camera' | 'manual') {
  if (scannerMode.value === mode) return
  scannerError.value = null
  scannerErrorCode.value = null
  if (mode === 'manual') {
    stopCameraScanner()
  }
  scannerMode.value = mode
}

// ─── QR Payload Handler & File Upload Fallback ───────────────────────────────
async function handleDecodedQrPayload(rawText: string) {
  if (isScanLocked.value || isVerifying.value) return
  isScanLocked.value = true
  stopCameraScanner()

  const parsed = extractReceiptToken(rawText, true)
  if (!parsed.ok || !parsed.token) {
    lastCheckedToken.value = ''
    verificationResult.value = {
      checked: true,
      valid: false,
      outcome: 'invalid_format',
      message: parsed.reason || 'Format isi QR Code tidak dikenali sebagai token resi suara A-Vote.',
      rawPreview: parsed.preview || truncateSafePreview(rawText)
    }
    return
  }

  manualReceiptInput.value = parsed.token
  await verifyReceiptToken(parsed.token)
}

function triggerRearCameraCapture() {
  stopCameraScanner()
  scannerError.value = null
  scannerErrorCode.value = null
  activeDiagnosticLine.value = null
  processingImageSource.value = 'capture'
  rearCameraCaptureInputRef.value?.click()
}

function triggerQrImagePicker() {
  stopCameraScanner()
  scannerError.value = null
  scannerErrorCode.value = null
  processingImageSource.value = 'upload'
  fileInputRef.value?.click()
}

async function decodeStaticImageFile(file: File): Promise<string | null> {
  // 1. Coba createImageBitmap dengan imageOrientation: 'from-image' agar rotasi EXIF foto HP selalu benar
  let bitmap: ImageBitmap | null = null
  if (import.meta.client && typeof createImageBitmap === 'function') {
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      bitmap = null
    }
  }

  let objectUrl: string | null = null
  try {
    let visualSource: CanvasImageSource
    let srcW: number
    let srcH: number

    if (bitmap) {
      visualSource = bitmap
      srcW = bitmap.width
      srcH = bitmap.height
    } else {
      objectUrl = URL.createObjectURL(file)
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const imageEl = new Image()
        imageEl.onload = () => resolve(imageEl)
        imageEl.onerror = () => reject(new Error('File gambar tidak dapat dimuat.'))
        imageEl.src = objectUrl!
      })
      if (typeof img.decode === 'function') {
        await img.decode().catch(() => {})
      }
      visualSource = img
      srcW = img.naturalWidth || img.width
      srcH = img.naturalHeight || img.height
    }

    // Pass 1: Frame penuh resolusi tinggi (aman untuk foto 12MP+)
    const fullDecode = await decodeFromVisualSource(visualSource, srcW, srcH, true, 1800)
    if (fullDecode) return fullDecode

    // Pass 2: Potongan tengah (58%) bila QR diambil agak jauh dalam foto kamera belakang beresolusi besar
    if (Math.max(srcW, srcH) > 850) {
      const cropW = Math.round(srcW * 0.58)
      const cropH = Math.round(srcH * 0.58)
      const cropX = Math.round((srcW - cropW) / 2)
      const cropY = Math.round((srcH - cropH) / 2)
      const cropCanvas = document.createElement('canvas')
      cropCanvas.width = cropW
      cropCanvas.height = cropH
      const cropCtx = cropCanvas.getContext('2d')
      if (cropCtx) {
        cropCtx.drawImage(visualSource, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH)
        const cropDecode = await decodeFromVisualSource(cropCanvas, cropW, cropH, true, 1400)
        if (cropDecode) return cropDecode
      }
    }

    // Pass 3: Fallback langsung ke Html5Qrcode scanFile pada file asli
    const decoder = await getHtml5FileDecoder()
    if (decoder) {
      try {
        const rawDecoded = await decoder.scanFile(file, false)
        if (rawDecoded) return String(rawDecoded)
      } catch {
        // Tidak terdeteksi di pass akhir
      }
    }

    return null
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close()
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl)
    }
  }
}

async function handleQrImageUpload(event: Event, sourceKind: 'capture' | 'upload' = 'upload') {
  const inputEl = event.target as HTMLInputElement | null
  const file = inputEl?.files?.[0]
  if (!file) return

  stopCameraScanner()
  scannerError.value = null
  scannerErrorCode.value = null
  activeDiagnosticLine.value = null
  processingImageSource.value = sourceKind
  isProcessingImage.value = true
  isScanLocked.value = false

  try {
    const decoded = await decodeStaticImageFile(file)

    if (!decoded) {
      verificationResult.value = {
        checked: true,
        valid: false,
        outcome: 'invalid_format',
        message: sourceKind === 'capture'
          ? 'QR Code tidak terdeteksi pada foto kamera belakang. Pastikan QR memenuhi area tengah foto, cukup cahaya, dan tidak buram.'
          : 'QR Code tidak terdeteksi pada gambar yang dipilih. Pastikan gambar jelas, terang, dan tidak terpotong.'
      }
      return
    }

    await handleDecodedQrPayload(decoded)
  } catch (err: any) {
    scannerErrorCode.value = String(err?.name || 'ImageScanError')
    scannerError.value = err?.message || 'Gagal membaca QR Code dari file gambar.'
  } finally {
    if (inputEl) {
      inputEl.value = ''
    }
    isProcessingImage.value = false
  }
}

// ─── Verification API Call ───────────────────────────────────────────────────
async function verifyReceiptToken(tokenOverride?: string, electionIdOverride?: string) {
  if (isVerifying.value) return

  const rawInput = tokenOverride ?? manualReceiptInput.value
  const parsed = extractReceiptToken(rawInput, false)

  if (!parsed.ok || !parsed.token) {
    scannerError.value = parsed.reason || 'Silakan masukkan atau scan kode bukti suara (receipt token) terlebih dahulu.'
    scannerErrorCode.value = null
    return
  }

  const token = parsed.token
  const targetElectionId = electionIdOverride !== undefined ? electionIdOverride : selectedElectionId.value

  isVerifying.value = true
  scannerError.value = null
  scannerErrorCode.value = null
  lastCheckedToken.value = token

  try {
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
        electionId: targetElectionId || undefined
      }
    })

    if (res?.valid && res?.data) {
      verificationResult.value = {
        checked: true,
        valid: true,
        outcome: 'valid',
        message: res.message,
        checkedElectionId: targetElectionId,
        data: res.data
      }
    } else {
      verificationResult.value = {
        checked: true,
        valid: false,
        outcome: 'not_found',
        message: res?.message || 'Kode bukti suara tidak ditemukan atau tidak sah.',
        checkedElectionId: targetElectionId
      }
    }
  } catch (err: any) {
    verificationResult.value = {
      checked: true,
      valid: false,
      outcome: 'error',
      message: err?.data?.message || err?.statusMessage || err?.message || 'Terjadi kesalahan sistem saat memverifikasi kode resi suara.',
      checkedElectionId: targetElectionId
    }
  } finally {
    isVerifying.value = false
  }
}

async function retryAcrossAllElections() {
  if (!lastCheckedToken.value) return
  selectedElectionId.value = ''
  await verifyReceiptToken(lastCheckedToken.value, '')
}

async function rescanQr() {
  verificationResult.value = null
  scannerError.value = null
  scannerErrorCode.value = null
  isScanLocked.value = false
  lastCheckedToken.value = ''
  if (scannerMode.value === 'camera') {
    await startCameraScanner()
  }
}

function resetVerification() {
  stopCameraScanner()
  manualReceiptInput.value = ''
  lastCheckedToken.value = ''
  verificationResult.value = null
  scannerError.value = null
  scannerErrorCode.value = null
  activeDiagnosticLine.value = null
  isScanLocked.value = false
}

// ─── Lifecycle ───────────────────────────────────────────────────────────────
onMounted(async () => {
  await Promise.all([
    fetchElections(),
    fetchActiveElection(),
    refreshAvailableCameras()
  ])
})

onBeforeUnmount(() => {
  isComponentUnmounted = true
  stopCameraScanner()
})

onUnmounted(() => {
  isComponentUnmounted = true
  stopCameraScanner()
  if (html5FileDecoder) {
    try {
      html5FileDecoder.clear()
    } catch {
      // Abaikan cleanup error
    }
    html5FileDecoder = null
  }
})
</script>

<template>
  <div class="mx-auto flex max-w-[1600px] flex-col gap-6">
    <!-- Hidden host khusus fallback file decoder agar terpisah 100% dari DOM Vue -->
    <div id="qr-file-decoder-host" class="hidden" aria-hidden="true"></div>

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
      <section class="lg:col-span-6 bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 sm:p-6 flex flex-col justify-between">
        <div>
          <!-- Header Card Scanner (Responsif Mobile 360px & Desktop) -->
          <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-4 border-b border-slate-100 mb-5">
            <div class="min-w-0">
              <h2 class="text-base font-bold text-slate-900 flex items-center gap-2">
                <span class="material-symbols-outlined text-[#582be8] shrink-0">qr_code_scanner</span>
                <span>Pindai Resi Bukti Suara</span>
              </h2>
              <p class="text-xs text-slate-500 mt-1 leading-relaxed">
                Verifikasi keabsahan bukti pencoblosan pemilih terhadap database DPT.
              </p>
            </div>

            <!-- Mode Selector Switcher -->
            <div class="grid grid-cols-2 sm:inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl w-full sm:w-auto shrink-0">
              <button
                type="button"
                @click="switchScannerMode('camera')"
                :class="[
                  'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap text-center',
                  scannerMode === 'camera'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                ]"
              >
                Kamera
              </button>
              <button
                type="button"
                @click="switchScannerMode('manual')"
                :class="[
                  'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap text-center',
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
          <div v-if="scannerError" class="mb-4 p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-start gap-2.5">
            <span class="material-symbols-outlined text-[18px] text-red-600 shrink-0 mt-0.5">error</span>
            <div class="min-w-0 flex-1 space-y-1">
              <p class="leading-relaxed">{{ scannerError }}</p>
              <span
                v-if="scannerErrorCode"
                class="inline-block px-1.5 py-0.5 rounded bg-red-100 text-red-800 font-mono text-[10px]"
              >
                {{ scannerErrorCode }}
              </span>
            </div>
          </div>

          <!-- MODE A: CAMERA SCANNER -->
          <div v-show="scannerMode === 'camera'" class="flex flex-col items-center">
            <div
              :class="[
                'w-full max-w-sm rounded-2xl overflow-hidden border border-slate-200 p-2 relative shadow-inner',
                isScanning ? 'bg-slate-900' : 'bg-slate-950'
              ]"
            >
              <div
                :class="[
                  'w-full aspect-square sm:aspect-[4/3] rounded-xl overflow-hidden relative flex items-center justify-center',
                  isScanning ? 'bg-transparent' : 'bg-slate-950'
                ]"
              >
                <video
                  ref="videoRef"
                  playsinline
                  webkit-playsinline="true"
                  muted
                  autoplay
                  class="absolute inset-0 z-10 w-full h-full object-cover"
                ></video>

                <!-- Standby Placeholder (tidak ada di DOM ketika isScanning === true) -->
                <div
                  v-if="!isScanning"
                  class="absolute inset-0 z-20 flex flex-col items-center justify-center text-center p-6 text-slate-400 bg-slate-950"
                >
                  <span
                    v-if="isStartingCamera || isProcessingImage"
                    class="material-symbols-outlined text-[44px] text-purple-400 animate-spin"
                  >
                    progress_activity
                  </span>
                  <span v-else class="material-symbols-outlined text-[48px] text-slate-600">videocam_off</span>
                  <p class="text-xs font-semibold mt-2 text-slate-200">
                    {{
                      isStartingCamera
                        ? 'Menghubungkan Kamera Belakang...'
                        : isProcessingImage
                          ? (processingImageSource === 'capture' ? 'Memproses foto QR...' : 'Membaca QR dari Gambar...')
                          : 'Kamera Scanner Nonaktif'
                    }}
                  </p>
                  <p class="text-[11px] text-slate-400 mt-1 leading-relaxed">
                    {{
                      isStartingCamera
                        ? 'Memprioritaskan lensa belakang utama dan memeriksa sinyal gambar video...'
                        : 'Gunakan Live Scanner atau ketuk Buka Kamera Belakang langsung untuk memotret QR Code resi.'
                    }}
                  </p>
                </div>

                <!-- Indikator Status & Guide saat Kamera Aktif -->
                <template v-if="isScanning">
                  <div class="absolute top-2.5 left-2.5 right-2.5 z-20 flex items-center justify-between gap-2 pointer-events-none">
                    <div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-950/80 text-white text-[11px] font-semibold border border-white/15 backdrop-blur-sm max-w-full">
                      <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"></span>
                      <span class="truncate">
                        Memindai QR...<template v-if="activeCameraLabel"> &bull; {{ activeCameraLabel }}</template>
                      </span>
                    </div>
                  </div>

                  <!-- Reticle Panduan -->
                  <div class="absolute inset-6 sm:inset-8 z-20 border-2 border-white/35 rounded-2xl pointer-events-none"></div>
                  <div class="absolute inset-x-10 top-1/2 -translate-y-1/2 z-20 h-0.5 bg-emerald-400 shadow-[0_0_8px_#34d399] animate-pulse pointer-events-none"></div>
                </template>
              </div>
            </div>

            <!-- 1 Baris Diagnostik Stream Ringkas -->
            <p
              v-if="activeDiagnosticLine"
              class="mt-2 w-full max-w-sm text-center font-mono text-[10px] text-slate-500 truncate px-2"
              :title="activeDiagnosticLine"
            >
              {{ activeDiagnosticLine }}
            </p>

            <!-- Action Controls -->
            <div class="mt-3.5 flex flex-col gap-2.5 w-full max-w-sm">
              <template v-if="!isScanning">
                <button
                  type="button"
                  :disabled="isStartingCamera || isVerifying || isProcessingImage"
                  @click="startCameraScanner()"
                  class="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#582be8] hover:bg-[#471ec7] text-white text-xs font-bold shadow-md shadow-purple-600/20 transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <span v-if="isStartingCamera" class="material-symbols-outlined text-[18px] animate-spin">progress_activity</span>
                  <span v-else class="material-symbols-outlined text-[18px]">qr_code_scanner</span>
                  {{ isStartingCamera ? 'Menghubungkan Kamera...' : 'Mulai Kamera Scanner' }}
                </button>

                <button
                  type="button"
                  :disabled="isStartingCamera || isVerifying || isProcessingImage"
                  @click="triggerRearCameraCapture"
                  class="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <span v-if="isProcessingImage && processingImageSource === 'capture'" class="material-symbols-outlined text-[18px] animate-spin">progress_activity</span>
                  <span v-else class="material-symbols-outlined text-[18px]">photo_camera</span>
                  {{ isProcessingImage && processingImageSource === 'capture' ? 'Memproses foto QR...' : 'Buka Kamera Belakang' }}
                </button>
              </template>

              <template v-else>
                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    @click="stopCameraScanner"
                    class="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-md shadow-red-600/20 transition cursor-pointer"
                  >
                    <span class="material-symbols-outlined text-[18px]">videocam_off</span>
                    Hentikan Kamera
                  </button>

                  <button
                    v-if="availableCameras.length >= 2"
                    type="button"
                    :disabled="isStartingCamera"
                    @click="switchCameraDevice"
                    title="Beralih ke lensa / kamera lainnya"
                    class="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <span class="material-symbols-outlined text-[17px]">cameraswitch</span>
                    <span>Ganti Kamera</span>
                  </button>
                </div>

                <button
                  type="button"
                  :disabled="isStartingCamera || isVerifying || isProcessingImage"
                  @click="triggerRearCameraCapture"
                  class="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  <span class="material-symbols-outlined text-[17px]">photo_camera</span>
                  <span>Buka Kamera Belakang (Foto Langsung)</span>
                </button>
              </template>

              <!-- Opsi Ganti Kamera tetap tersedia jika terdeteksi >=2 kamera meski stream sempat gagal -->
              <button
                v-if="!isScanning && availableCameras.length >= 2"
                type="button"
                :disabled="isStartingCamera || isVerifying || isProcessingImage"
                @click="switchCameraDevice"
                class="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <span class="material-symbols-outlined text-[17px]">cameraswitch</span>
                <span>Ganti Kamera / Lensa ({{ availableCameras.length }} tersedia)</span>
              </button>

              <div v-if="activeStreamNotice && isScanning" class="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800 text-center">
                {{ activeStreamNotice }}
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  :disabled="isStartingCamera || isVerifying || isProcessingImage"
                  @click="triggerQrImagePicker"
                  class="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                >
                  <span class="material-symbols-outlined text-[17px]">upload_file</span>
                  {{ isProcessingImage && processingImageSource === 'upload' ? 'Memproses...' : 'Unggah Gambar QR' }}
                </button>

                <button
                  v-if="isScanLocked || verificationResult"
                  type="button"
                  :disabled="isVerifying || isStartingCamera"
                  @click="rescanQr"
                  class="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-purple-50 hover:bg-purple-100 text-[#582be8] border border-purple-200 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                >
                  <span class="material-symbols-outlined text-[17px]">refresh</span>
                  Pindai Ulang
                </button>
              </div>

              <!-- Input Kamera Belakang Native Android (capture="environment") -->
              <input
                ref="rearCameraCaptureInputRef"
                type="file"
                accept="image/*"
                capture="environment"
                class="hidden"
                @change="(e) => handleQrImageUpload(e, 'capture')"
              />

              <!-- Input Galeri / File Gambar Biasa (tanpa capture) -->
              <input
                ref="fileInputRef"
                type="file"
                accept="image/*"
                class="hidden"
                @change="(e) => handleQrImageUpload(e, 'upload')"
              />
            </div>

            <!-- Token Terbaca Singkat -->
            <div
              v-if="lastCheckedToken"
              class="mt-3 w-full max-w-sm px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-center justify-between gap-2"
            >
              <span class="font-semibold text-slate-500 shrink-0">Token terbaca:</span>
              <span class="font-mono text-slate-800 truncate">{{ lastCheckedToken }}</span>
            </div>

            <p class="text-[11px] text-slate-400 mt-2 text-center leading-relaxed">
              Arahkan kamera ke QR Code resi (mendukung posisi normal, terbalik, maupun pantulan), atau unggah foto screenshot QR jika webcam kurang fokus.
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
                placeholder="Tempel string token HMAC-SHA256 pemilih (atau URL verifikasi QR) di sini..."
                class="w-full px-3.5 py-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 placeholder:text-slate-400 outline-none focus:border-[#582be8] focus:bg-white resize-none"
              ></textarea>
              <p class="text-[10px] text-slate-400 mt-1">
                Contoh: Token 64-karakter heksadesimal hasil submit voting di bilik suara.
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-3">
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
          <label for="verify-election-filter" class="font-semibold text-slate-600 shrink-0">Filter Agenda Pemilihan:</label>
          <select
            id="verify-election-filter"
            v-model="selectedElectionId"
            class="w-full sm:w-auto sm:max-w-[300px] px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 outline-none focus:border-[#582be8] cursor-pointer truncate"
          >
            <option value="">Semua Agenda Pemilihan</option>
            <option v-for="e in elections" :key="e.id" :value="e.id">
              {{ e.name }} ({{ e.status }}{{ e.id === activeElectionId ? ' • Aktif di Portal' : '' }})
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
          <p v-if="lastCheckedToken" class="mt-3 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-600 max-w-full truncate">
            {{ lastCheckedToken }}
          </p>
        </div>

        <!-- 2. Kondisi Sukses: RESI SAH & TERCATAT -->
        <div
          v-else-if="verificationResult?.checked && verificationResult?.outcome === 'valid' && verificationResult?.data"
          class="rounded-2xl border-2 border-emerald-500 bg-white shadow-lg overflow-hidden"
        >
          <!-- Banner Header Hijau -->
          <div class="bg-emerald-600 p-5 text-white flex flex-wrap items-center justify-between gap-3">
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

            <div class="pt-2 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                @click="resetVerification"
                class="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
              >
                Bersihkan
              </button>
              <button
                type="button"
                @click="rescanQr"
                class="px-4 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl transition cursor-pointer"
              >
                {{ scannerMode === 'camera' ? 'Pindai Ulang' : 'Pindai Resi Lainnya' }}
              </button>
            </div>
          </div>
        </div>

        <!-- 3A. Kondisi Format QR Tidak Dikenali -->
        <div
          v-else-if="verificationResult?.checked && verificationResult?.outcome === 'invalid_format'"
          class="rounded-2xl border-2 border-amber-500 bg-white shadow-lg overflow-hidden"
        >
          <div class="bg-amber-600 p-5 text-white flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center backdrop-blur-sm shrink-0">
                <span class="material-symbols-outlined text-[24px]">warning</span>
              </div>
              <div>
                <span class="text-[10px] font-mono uppercase tracking-wider text-amber-100">Validasi Format QR</span>
                <h3 class="text-base font-extrabold tracking-tight">FORMAT QR TIDAK DIKENALI</h3>
              </div>
            </div>
            <span class="px-2.5 py-1 rounded-full bg-white text-amber-800 text-[10px] font-extrabold font-mono">
              NON-TOKEN
            </span>
          </div>

          <div class="p-6 space-y-4 text-xs">
            <div class="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 leading-relaxed">
              <p class="font-bold mb-1">Keterangan:</p>
              <p>{{ verificationResult.message }}</p>
            </div>

            <div v-if="verificationResult.rawPreview">
              <span class="text-[10px] uppercase text-slate-400 font-semibold">Potongan Isi QR yang Terbaca</span>
              <p class="mt-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-[11px] text-slate-700 break-all">
                {{ verificationResult.rawPreview }}
              </p>
            </div>

            <div class="pt-2 flex justify-end">
              <button
                type="button"
                @click="rescanQr"
                class="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition cursor-pointer"
              >
                Pindai Ulang
              </button>
            </div>
          </div>
        </div>

        <!-- 3B. Kondisi Token Tidak Ditemukan atau Error Verifikasi -->
        <div
          v-else-if="verificationResult?.checked && (verificationResult?.outcome === 'not_found' || verificationResult?.outcome === 'error')"
          class="rounded-2xl border-2 border-rose-500 bg-white shadow-lg overflow-hidden"
        >
          <!-- Banner Header Merah -->
          <div class="bg-rose-600 p-5 text-white flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center backdrop-blur-sm shrink-0">
                <span class="material-symbols-outlined text-[24px]">cancel</span>
              </div>
              <div>
                <span class="text-[10px] font-mono uppercase tracking-wider text-rose-100">
                  {{ verificationResult.outcome === 'error' ? 'Kendala Koneksi / Otorisasi' : 'Audit Verifikasi Ditolak' }}
                </span>
                <h3 class="text-base font-extrabold tracking-tight">
                  {{ verificationResult.outcome === 'error' ? 'GAGAL MEMVERIFIKASI RESI' : 'TOKEN TIDAK DITEMUKAN' }}
                </h3>
              </div>
            </div>
            <span class="px-2.5 py-1 rounded-full bg-white text-rose-800 text-[10px] font-extrabold font-mono">
              {{ verificationResult.outcome === 'error' ? 'ERROR' : 'NOT FOUND' }}
            </span>
          </div>

          <div class="p-6 space-y-4 text-xs">
            <div class="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 leading-relaxed">
              <p class="font-bold mb-1">
                {{ verificationResult.outcome === 'error' ? 'Pesan Kesalahan:' : 'Penyebab Kegagalan:' }}
              </p>
              <p>{{ verificationResult?.message || 'Kode bukti suara tidak ditemukan pada daftar pemilih yang telah menggunakan hak suara.' }}</p>
            </div>

            <div v-if="lastCheckedToken">
              <span class="text-[10px] uppercase text-slate-400 font-semibold">Token yang Diperiksa</span>
              <p class="mt-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-[11px] text-slate-700 break-all">
                {{ lastCheckedToken }}
              </p>
            </div>

            <!-- Saran khusus bila Filter Agenda sedang membatasi pencarian -->
            <div
              v-if="verificationResult.outcome === 'not_found' && verificationResult.checkedElectionId"
              class="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[11px]"
            >
              <p class="leading-relaxed">
                Pencarian tadi dibatasi ke agenda <span class="font-mono font-bold">#{{ verificationResult.checkedElectionId }}</span>. Coba periksa di semua agenda pemilihan.
              </p>
              <button
                type="button"
                @click="retryAcrossAllElections"
                class="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold whitespace-nowrap cursor-pointer shrink-0 transition"
              >
                Cari di Semua Agenda
              </button>
            </div>

            <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-[11px] leading-relaxed space-y-1.5">
              <p class="font-bold text-slate-800">Kemungkinan Masalah:</p>
              <ul class="list-disc list-inside space-y-1 text-slate-500">
                <li>Resi berasal dari agenda pemilihan berbeda (ubah dropdown Filter Agenda ke <strong>Semua Agenda Pemilihan</strong>).</li>
                <li>Token hash salah ketik, terpotong saat disalin, atau tidak berasal dari sistem A-Vote.</li>
                <li>Mahasiswa terkait belum menyelesaikan proses pencoblosan di bilik suara.</li>
              </ul>
            </div>

            <div class="pt-2 flex flex-wrap justify-end gap-2">
              <button
                v-if="verificationResult.outcome === 'error' && lastCheckedToken"
                type="button"
                @click="verifyReceiptToken(lastCheckedToken)"
                class="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
              >
                Coba Verifikasi Lagi
              </button>
              <button
                type="button"
                @click="rescanQr"
                class="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition cursor-pointer"
              >
                Pindai Ulang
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
          <p class="text-xs text-slate-400 mt-1 max-w-sm leading-relaxed">
            Gunakan kamera untuk memindai QR Code pada resi mahasiswa, unggah gambar QR, atau tempel string token HMAC-SHA256 untuk memverifikasi keaslian pencoblosan.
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
