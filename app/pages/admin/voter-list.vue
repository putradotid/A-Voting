<script setup lang="ts">
import {
  useStudentsMaster,
  generateRandomVoterPassword,
  isValidVoterPassword,
  normalizeStudentNim,
  isValidStudentNim,
  type StudentMaster
} from '~/composables/useStudentsMaster'

definePageMeta({
  layout: 'admin',
  middleware: 'admin-auth',
  alias: '/admin/voters'
})

const showDetailPassword = ref(false)
const isPasswordCopied = ref(false)

// ─── Master Students Firestore Integration ────────────────────────────
const {
  students,
  studentsLoading,
  studentsError,
  fetchMasterStudents,
  addStudent,
  updateStudent,
  deleteStudent
} = useStudentsMaster()

onMounted(async () => {
  await fetchMasterStudents()
})

// ─── Search & Filters State ──────────────────────────────────────────
const searchQuery = ref('')
const selectedFaculty = ref('')
const selectedYear = ref('')
const selectedAcademicStatus = ref('')
const activeStatusFilter = ref<string>('Semua')

// Dynamic Counters & Statistics
const totalCount = computed(() => students.value.length)
const verifiedCount = computed(() => students.value.filter(s => s.accountStatus === 'Aktif & Terverifikasi').length)
const needsVerifyCount = computed(() => students.value.filter(s => s.accountStatus === 'Perlu Verifikasi').length)
const inactiveCount = computed(() => students.value.filter(s => s.accountStatus === 'Nonaktif / Cuti').length)
const authReadyCount = computed(() => students.value.filter(s => isValidVoterPassword(s.password)).length)

const verifiedPct = computed(() => {
  if (totalCount.value === 0) return 0
  return Number(((verifiedCount.value / totalCount.value) * 100).toFixed(1))
})

const needsVerifyPct = computed(() => {
  if (totalCount.value === 0) return 0
  return Number(((needsVerifyCount.value / totalCount.value) * 100).toFixed(1))
})

const authReadyPct = computed(() => {
  if (totalCount.value === 0) return 0
  return Number(((authReadyCount.value / totalCount.value) * 100).toFixed(1))
})

const statusFilters = computed(() => [
  { key: 'Semua', label: 'Semua', count: totalCount.value.toLocaleString('id-ID') },
  { key: 'Aktif & Terverifikasi', label: 'Aktif & Terverifikasi', count: verifiedCount.value.toLocaleString('id-ID') },
  { key: 'Perlu Verifikasi', label: 'Perlu Verifikasi', count: needsVerifyCount.value.toLocaleString('id-ID') },
  { key: 'Nonaktif / Cuti', label: 'Nonaktif / Cuti', count: inactiveCount.value.toLocaleString('id-ID') }
])

function resetFilters() {
  searchQuery.value = ''
  selectedFaculty.value = ''
  selectedYear.value = ''
  selectedAcademicStatus.value = ''
  activeStatusFilter.value = 'Semua'
}

// ─── Filtered Students ───────────────────────────────────────────────
const filteredStudents = computed(() => {
  return students.value.filter(s => {
    // Search filter
    if (searchQuery.value.trim()) {
      const q = searchQuery.value.toLowerCase().trim()
      const matchSearch = s.name.toLowerCase().includes(q) ||
        s.nim.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q)
      if (!matchSearch) return false
    }

    // Faculty filter
    if (selectedFaculty.value && s.facultyCode !== selectedFaculty.value) {
      return false
    }

    // Year filter
    if (selectedYear.value && s.academicYear !== selectedYear.value) {
      return false
    }

    // Academic Status filter
    if (selectedAcademicStatus.value && s.academicStatus !== selectedAcademicStatus.value) {
      return false
    }

    // Status pill filter
    if (activeStatusFilter.value !== 'Semua' && s.accountStatus !== activeStatusFilter.value) {
      return false
    }

    return true
  })
})

// ─── Selection State ─────────────────────────────────────────────────
const selectedIds = ref<string[]>([])
const isAllSelected = computed(() => {
  return filteredStudents.value.length > 0 && selectedIds.value.length === filteredStudents.value.length
})

function toggleSelectAll() {
  if (isAllSelected.value) {
    selectedIds.value = []
  } else {
    selectedIds.value = filteredStudents.value.map(s => s.id)
  }
}

// ─── Toast Feedback ──────────────────────────────────────────────────
const toastMessage = ref('')
const toastType = ref<'success' | 'error' | 'info'>('success')
const showToast = ref(false)

function triggerToast(msg: string, type: 'success' | 'error' | 'info' = 'success') {
  toastMessage.value = msg
  toastType.value = type
  showToast.value = true
  setTimeout(() => {
    showToast.value = false
  }, type === 'error' ? 6000 : 3500)
}

// ─── Operation States (Refresh) ──────────────────────────────────────
const isRefreshing = ref(false)

async function handleRefresh() {
  if (isRefreshing.value) return
  isRefreshing.value = true
  try {
    await fetchMasterStudents(true)
    triggerToast('Sinkronisasi Firestore berhasil: Master data mahasiswa telah diperbarui.', 'success')
  } catch (err: any) {
    const codeStr = err.code ? `[${err.code}] ` : ''
    triggerToast(`Gagal sinkronisasi: ${codeStr}${err.message || 'Terjadi kesalahan sistem'}`, 'error')
  } finally {
    isRefreshing.value = false
  }
}

// ─── Detail Modal State ──────────────────────────────────────────────
const showDetailModal = ref(false)
const selectedStudent = ref<StudentMaster | null>(null)

function openDetailModal(student: StudentMaster) {
  selectedStudent.value = student
  showDetailPassword.value = false
  isPasswordCopied.value = false
  showDetailModal.value = true
}

function copyStudentPassword(pwd?: string) {
  if (!pwd || !import.meta.client || !navigator?.clipboard) return
  navigator.clipboard.writeText(pwd)
  isPasswordCopied.value = true
  setTimeout(() => { isPasswordCopied.value = false }, 2000)
}

// ─── Add Student Modal State ─────────────────────────────────────────
const showAddModal = ref(false)
const isSubmitting = ref(false)
const addForm = ref({
  nim: '',
  name: '',
  password: '',
  email: '',
  facultyCode: 'FT',
  major: '',
  academicYear: '2024',
  semester: 2,
  academicStatus: 'Aktif (Reguler)' as StudentMaster['academicStatus'],
  phone: ''
})
const addError = ref('')

function openAddModal() {
  addForm.value = {
    nim: '',
    name: '',
    password: generateRandomVoterPassword(),
    email: '',
    facultyCode: 'FT',
    major: '',
    academicYear: '2024',
    semester: 2,
    academicStatus: 'Aktif (Reguler)',
    phone: ''
  }
  addError.value = ''
  showAddModal.value = true
}

const facultyNames: Record<string, string> = {
  FT: 'Fakultas Teknik',
  FASILKOM: 'Fakultas Ilmu Komputer',
  FEB: 'Fakultas Ekonomika & Bisnis',
  FH: 'Fakultas Hukum',
  FPSI: 'Fakultas Psikologi',
  FK: 'Fakultas Kedokteran'
}

async function submitAddForm() {
  if (isSubmitting.value) return

  const rawNim = normalizeStudentNim(addForm.value.nim)
  const rawName = addForm.value.name.trim()

  if (!rawNim || !rawName) {
    addError.value = 'NIM dan Nama Lengkap mahasiswa wajib diisi.'
    return
  }

  if (!isValidStudentNim(rawNim)) {
    addError.value = 'Format NIM tidak valid. Gunakan kombinasi huruf dan/atau angka (4–30 karakter, cth: 23SA11A082).'
    return
  }

  // Validasi format password 6 digit angka jika diisi
  const trimmedPassword = addForm.value.password?.trim() || ''
  if (trimmedPassword && !isValidVoterPassword(trimmedPassword)) {
    addError.value = 'Password pemilih harus terdiri dari 6 digit angka (contoh: 482910).'
    return
  }

  isSubmitting.value = true
  addError.value = ''

  try {
    const initials = rawName.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase() || 'MH'

    const newStudent = await addStudent({
      nim: rawNim,
      name: rawName,
      initials,
      avatarColor: 'bg-purple-50 text-[#582be8]',
      email: addForm.value.email.trim() || `${rawNim}@student.ac.id`,
      faculty: facultyNames[addForm.value.facultyCode] || 'Fakultas Teknik',
      facultyCode: addForm.value.facultyCode,
      major: addForm.value.major.trim() || 'Teknik Informatika',
      academicYear: addForm.value.academicYear || '2024',
      semester: Number(addForm.value.semester) || 1,
      accountStatus: 'Aktif & Terverifikasi',
      academicStatus: addForm.value.academicStatus,
      authStatus: trimmedPassword ? 'Kredensial Siap' : 'Belum Digenerate',
      authNote: trimmedPassword ? 'Password 6 Digit Aktif' : 'Password Belum Diatur',
      phone: addForm.value.phone?.trim() || undefined,
      password: trimmedPassword || undefined,
      registeredAt: 'Hari ini'
    })

    showAddModal.value = false
    triggerToast(`Mahasiswa ${newStudent.name} (NIM: ${newStudent.nim}) berhasil ditambahkan ke Cloud Firestore.`)
  } catch (err: any) {
    addError.value = err.message || 'Gagal menyimpan mahasiswa ke Cloud Firestore.'
  } finally {
    isSubmitting.value = false
  }
}

// Alias untuk penyimpanan mahasiswa baru
const saveNewStudent = submitAddForm

// ─── Edit Student Modal State & Handlers ─────────────────────────────
const showEditModal = ref(false)
const isUpdating = ref(false)
const editError = ref('')
const editForm = ref({
  nim: '',
  name: '',
  password: '',
  email: '',
  facultyCode: 'FT',
  major: '',
  academicYear: '2024',
  semester: 2,
  academicStatus: 'Aktif (Reguler)' as StudentMaster['academicStatus'],
  accountStatus: 'Aktif & Terverifikasi' as StudentMaster['accountStatus'],
  statusNote: '',
  authStatus: 'Kredensial Siap' as StudentMaster['authStatus'],
  authNote: '',
  phone: ''
})

function openEditModal(student: StudentMaster) {
  editForm.value = {
    nim: student.nim,
    name: student.name,
    password: student.password || '',
    email: student.email,
    facultyCode: student.facultyCode || 'FT',
    major: student.major || '',
    academicYear: student.academicYear || '2024',
    semester: student.semester || 1,
    academicStatus: student.academicStatus || 'Aktif (Reguler)',
    accountStatus: student.accountStatus || 'Aktif & Terverifikasi',
    statusNote: student.statusNote || '',
    authStatus: student.authStatus || 'Kredensial Siap',
    authNote: student.authNote || '',
    phone: student.phone || ''
  }
  editError.value = ''
  showEditModal.value = true
}

async function submitEditForm() {
  if (isUpdating.value) return

  if (!editForm.value.name.trim()) {
    editError.value = 'Nama lengkap mahasiswa wajib diisi.'
    return
  }

  // Validasi format password 6 digit angka jika diisi
  const trimmedPassword = editForm.value.password?.trim() || ''
  if (trimmedPassword && !isValidVoterPassword(trimmedPassword)) {
    editError.value = 'Password pemilih harus terdiri dari 6 digit angka (contoh: 482910).'
    return
  }

  isUpdating.value = true
  editError.value = ''

  try {
    const rawNim = editForm.value.nim.trim()
    const rawName = editForm.value.name.trim()
    const faculty = facultyNames[editForm.value.facultyCode] || 'Fakultas Teknik'

    const resolvedAuthStatus = trimmedPassword
      ? (editForm.value.authStatus === 'Belum Digenerate' ? 'Kredensial Siap' : editForm.value.authStatus)
      : 'Belum Digenerate'
    const resolvedAuthNote = trimmedPassword
      ? (editForm.value.authNote && !editForm.value.authNote.includes('Belum') ? editForm.value.authNote.trim() : 'Password 6 Digit Aktif')
      : 'Password Belum Diatur'

    const updated = await updateStudent(rawNim, {
      name: rawName,
      password: trimmedPassword,
      email: editForm.value.email.trim() || `${rawNim}@student.ac.id`,
      faculty,
      facultyCode: editForm.value.facultyCode,
      major: editForm.value.major.trim() || 'Teknik Informatika',
      academicYear: editForm.value.academicYear || '2024',
      semester: Number(editForm.value.semester) || 1,
      academicStatus: editForm.value.academicStatus,
      accountStatus: editForm.value.accountStatus,
      statusNote: editForm.value.statusNote.trim() || undefined,
      authStatus: resolvedAuthStatus,
      authNote: resolvedAuthNote,
      phone: editForm.value.phone.trim() || undefined
    })

    if (selectedStudent.value && selectedStudent.value.nim === rawNim) {
      selectedStudent.value = updated
    }

    showEditModal.value = false
    triggerToast(`Data mahasiswa "${updated.name}" (NIM: ${updated.nim}) berhasil diperbarui.`, 'success')
  } catch (err: any) {
    editError.value = err.message || 'Gagal menyimpan pembaruan ke Cloud Firestore.'
    triggerToast(`Gagal update: ${err.message || 'Terjadi kesalahan sistem'}`, 'error')
  } finally {
    isUpdating.value = false
  }
}

// ─── Delete Student Confirmation Modal State & Handlers ──────────────
const showDeleteModal = ref(false)
const isDeleting = ref(false)
const deleteError = ref('')
const studentToDelete = ref<StudentMaster | null>(null)

function openDeleteModal(student: StudentMaster) {
  studentToDelete.value = student
  deleteError.value = ''
  showDeleteModal.value = true
}

async function confirmDeleteStudent() {
  if (isDeleting.value || !studentToDelete.value) return

  isDeleting.value = true
  deleteError.value = ''

  const target = studentToDelete.value

  try {
    await deleteStudent(target.nim)

    // Bersihkan dari selectedIds jika sebelumnya dicentang
    selectedIds.value = selectedIds.value.filter(id => id !== target.id && id !== target.nim)

    // Tutup detail modal jika sedang membuka mahasiswa yang sama
    if (selectedStudent.value?.nim === target.nim) {
      showDetailModal.value = false
      selectedStudent.value = null
    }

    showDeleteModal.value = false
    studentToDelete.value = null
    triggerToast(`Mahasiswa "${target.name}" (NIM: ${target.nim}) berhasil dihapus dari Master Data.`, 'success')
  } catch (err: any) {
    deleteError.value = err.message || 'Gagal menghapus mahasiswa dari database.'
    triggerToast(`Penghapusan ditolak: ${err.message}`, 'error')
  } finally {
    isDeleting.value = false
  }
}

async function handleResetAuth(student: StudentMaster) {
  const newPassword = generateRandomVoterPassword()
  try {
    const updated = await updateStudent(student.nim, {
      password: newPassword,
      authStatus: 'Kredensial Siap',
      authNote: 'Password 6 Digit Aktif'
    })
    if (selectedStudent.value && selectedStudent.value.nim === student.nim) {
      selectedStudent.value = updated
    }
    triggerToast(`Password baru (6 digit) untuk NIM ${student.nim}: ${newPassword}`, 'success')
  } catch (err: any) {
    triggerToast(`Gagal generate password: ${err.message || 'Terjadi kesalahan sistem'}`, 'error')
  }
}
</script>

<template>
  <div class="w-full antialiased">
    <!-- ══════════════════════════════════════════════════════════════════
         PAGE HEADER: MASTER DATA MAHASISWA
    ═══════════════════════════════════════════════════════════════════ -->
    <section class="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-6">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2.5">
          <h1 class="text-2xl lg:text-3xl font-extrabold text-slate-900 tracking-tight">
            Master Data Mahasiswa
          </h1>
          <span class="px-2.5 py-0.5 rounded-full bg-purple-50 text-[#582be8] font-mono text-[10px] font-semibold">
            Cloud Firestore
          </span>
        </div>

        <p class="text-sm text-slate-500 mt-1.5 max-w-2xl leading-relaxed">
          Kelola data induk mahasiswa aktif, kelengkapan password 6 digit, dan kesiapan kredensial NIM untuk penetapan DPT
          tiap pemilihan.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2.5 shrink-0">
        <button type="button" :disabled="isRefreshing || studentsLoading" @click="handleRefresh"
          class="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 shadow-sm transition whitespace-nowrap disabled:opacity-50 cursor-pointer">
          <i :class="['fa-solid fa-rotate text-sm', (isRefreshing || studentsLoading) ? 'fa-spin' : '']"
            aria-hidden="true"></i>
          <span>Sinkronisasi Firestore</span>
        </button>

        <button type="button" @click="openAddModal"
          class="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-md shadow-purple-600/25 transition whitespace-nowrap cursor-pointer">
          <i class="fa-solid fa-user-plus text-sm" aria-hidden="true"></i>
          <span>Tambah Mahasiswa</span>
        </button>
      </div>
    </section>

    <div class="flex flex-col gap-5">

    <!-- ══════════════════════════════════════════════════════════════════
         STATISTICS CARDS: MASTER DATA METRICS (NO ELECTION VOTING METRICS)
    ═══════════════════════════════════════════════════════════════════ -->
    <section class="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
      <!-- 1. Total Mahasiswa Terdaftar -->
      <div
        class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-purple-200 hover:shadow transition flex flex-col justify-between">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">Total Mahasiswa
              Terdaftar</p>
            <div class="mt-1.5 flex items-baseline gap-1.5">
              <span class="text-2xl sm:text-[26px] font-extrabold text-[#582be8]">{{ totalCount.toLocaleString('id-ID')
                }}</span>
              <span class="text-xs text-slate-500">Mahasiswa</span>
            </div>
          </div>
          <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-[#582be8]">
            <i class="fa-solid fa-graduation-cap text-base" aria-hidden="true"></i>
          </div>
        </div>
        <div class="mt-3 flex flex-col gap-1 border-t border-slate-100 pt-2.5 text-xs">
          <span class="flex items-center gap-1.5 font-semibold text-[#582be8] min-w-0">
            <i class="fa-solid fa-database text-xs shrink-0" aria-hidden="true"></i>
            <span class="truncate">Firestore: master_students</span>
          </span>
          <span class="font-mono text-[10px] text-slate-500">Master Data Kampus</span>
        </div>
      </div>

      <!-- 2. Akun Terverifikasi & Aktif -->
      <div
        class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-emerald-200 hover:shadow transition flex flex-col justify-between">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">Akun Terverifikasi
              &amp; Aktif</p>
            <div class="mt-1.5 flex items-baseline gap-1.5">
              <span class="text-2xl sm:text-[26px] font-extrabold text-emerald-600">{{
                verifiedCount.toLocaleString('id-ID') }}</span>
              <span class="text-xs text-emerald-700">Akun Valid</span>
            </div>
          </div>
          <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <i class="fa-solid fa-shield-halved text-base" aria-hidden="true"></i>
          </div>
        </div>
        <div class="mt-3 flex flex-col gap-1.5 border-t border-slate-100 pt-2.5">
          <div class="flex items-center justify-between gap-2 font-mono text-[10px]">
            <span class="font-semibold text-emerald-700 truncate">{{ verifiedPct }}% Identitas Valid</span>
            <span class="text-slate-400 shrink-0">Target 100%</span>
          </div>
          <div class="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div class="h-full rounded-full bg-emerald-500 transition-all duration-500"
              :style="{ width: `${verifiedPct}%` }"></div>
          </div>
        </div>
      </div>

      <!-- 3. Perlu Verifikasi Data / Pending -->
      <div
        class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-amber-200 hover:shadow transition flex flex-col justify-between">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">Perlu Verifikasi Data
            </p>
            <div class="mt-1.5 flex items-baseline gap-1.5">
              <span class="text-2xl sm:text-[26px] font-extrabold text-amber-600">{{
                needsVerifyCount.toLocaleString('id-ID') }}</span>
              <span class="text-xs text-amber-700">Mahasiswa</span>
            </div>
          </div>
          <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
            <i class="fa-solid fa-clipboard-list text-base" aria-hidden="true"></i>
          </div>
        </div>
        <div class="mt-3 flex flex-col gap-1 border-t border-slate-100 pt-2.5 text-xs">
          <span class="font-mono text-[10px] font-semibold text-amber-700">{{ needsVerifyPct }}% Data Belum
            Lengkap</span>
          <span class="font-mono text-[10px] text-slate-500">Perlu Dilengkapi</span>
        </div>
      </div>

      <!-- 4. Kesiapan Kredensial Autentikasi -->
      <div
        class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-blue-200 hover:shadow transition flex flex-col justify-between">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">Kesiapan Kredensial
              Login</p>
            <div class="mt-1.5 flex items-baseline gap-1.5">
              <span class="text-2xl sm:text-[26px] font-extrabold text-blue-600">{{
                authReadyCount.toLocaleString('id-ID') }}</span>
              <span class="text-xs text-slate-500">Kredensial</span>
            </div>
          </div>
          <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <i class="fa-solid fa-key text-base" aria-hidden="true"></i>
          </div>
        </div>
        <div class="mt-3 flex flex-col gap-1 border-t border-slate-100 pt-2.5 text-xs">
          <span class="font-mono text-[10px] font-semibold text-emerald-700">{{ authReadyPct }}% Siap Digunakan</span>
          <span class="font-mono text-[10px] text-slate-500">NIM &amp; Password 6 Digit (DPT)</span>
        </div>
      </div>
    </section>

    <!-- ══════════════════════════════════════════════════════════════════
         FILTERS & SEARCH SECTION
    ═══════════════════════════════════════════════════════════════════ -->
    <section class="space-y-3">
      <div class="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
        <!-- Status Pills Filter -->
        <div class="flex flex-wrap items-center gap-2">
          <button v-for="sf in statusFilters" :key="sf.key" type="button" @click="activeStatusFilter = sf.key" :class="[
            'rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer',
            activeStatusFilter === sf.key
              ? 'bg-[#582be8] text-white shadow-sm shadow-purple-600/25'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          ]">
            {{ sf.label }} ({{ sf.count }})
          </button>
        </div>

        <!-- Sync Indicator -->
        <div
          class="flex items-center gap-2 rounded-xl bg-white border border-slate-200 px-3 py-1.5 text-xs text-slate-600 shadow-sm self-start xl:self-auto">
          <span class="h-2 w-2 animate-pulse rounded-full bg-emerald-500"></span>
          Terhubung ke Cloud Firestore
        </div>
      </div>

      <!-- Search & Dropdown Row -->
      <div
        class="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm xl:flex-row xl:items-center">
        <div class="relative min-w-0 flex-1">
          <span class="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
            <i class="fa-solid fa-magnifying-glass text-sm" aria-hidden="true"></i>
          </span>
          <input v-model="searchQuery" type="text"
            placeholder="Cari berdasarkan NIM, nama mahasiswa, atau email kampus..."
            class="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#582be8] focus:bg-white" />
        </div>

        <div class="flex flex-wrap gap-2.5">
          <!-- Dropdown Fakultas -->
          <select v-model="selectedFaculty"
            class="min-w-[160px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 outline-none focus:border-[#582be8] cursor-pointer shadow-sm">
            <option value="">Semua Fakultas</option>
            <option value="FT">Teknik (FT)</option>
            <option value="FASILKOM">Ilmu Komputer (Fasilkom)</option>
            <option value="FEB">Ekonomi &amp; Bisnis (FEB)</option>
            <option value="FH">Hukum (FH)</option>
            <option value="FPSI">Psikologi (FPsi)</option>
            <option value="FK">Kedokteran (FK)</option>
          </select>

          <!-- Dropdown Angkatan -->
          <select v-model="selectedYear"
            class="min-w-[140px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 outline-none focus:border-[#582be8] cursor-pointer shadow-sm">
            <option value="">Semua Angkatan</option>
            <option value="2024">Angkatan 2024</option>
            <option value="2023">Angkatan 2023</option>
            <option value="2022">Angkatan 2022</option>
            <option value="2021">Angkatan 2021</option>
          </select>

          <!-- Dropdown Status Akademik (Replaces deceptive global election dropdown) -->
          <select v-model="selectedAcademicStatus"
            class="min-w-[170px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 outline-none focus:border-[#582be8] cursor-pointer shadow-sm">
            <option value="">Semua Status Akademik</option>
            <option value="Aktif (Reguler)">Aktif (Reguler)</option>
            <option value="Aktif (Transfer)">Aktif (Transfer)</option>
            <option value="Cuti Akademik">Cuti Akademik</option>
          </select>

          <!-- Reset Filter -->
          <button type="button" @click="resetFilters" title="Reset Parameter Filter" aria-label="Reset Parameter Filter"
            class="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800 shadow-sm cursor-pointer">
            <i class="fa-solid fa-filter-circle-xmark text-base" aria-hidden="true"></i>
          </button>
        </div>
      </div>
    </section>

    <!-- Error State Banner -->
    <div v-if="studentsError"
      class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-800">
      <div class="flex items-center gap-2.5">
        <i class="fa-solid fa-circle-exclamation text-rose-600 text-base shrink-0" aria-hidden="true"></i>
        <div>
          <p class="font-bold">Gagal memuat Master Data Mahasiswa dari Cloud Firestore</p>
          <p class="text-rose-600 mt-0.5">{{ studentsError }}</p>
        </div>
      </div>
      <button type="button" @click="handleRefresh"
        class="shrink-0 px-3.5 py-1.5 font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition cursor-pointer">
        Coba Lagi
      </button>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════
         MASTER DATA TABLE: PURE STUDENT DATA (NO GLOBAL VOTING STATUS)
    ═══════════════════════════════════════════════════════════════════ -->
    <section class="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div class="overflow-x-auto">
        <table class="w-full border-collapse text-left">
          <thead>
            <tr
              class="bg-slate-50 font-semibold text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
              <th class="w-10 px-2.5 py-3 text-center">
                <input type="checkbox" :checked="isAllSelected" @change="toggleSelectAll"
                  class="h-4 w-4 rounded border-slate-300 text-[#582be8] focus:ring-[#582be8]/20 cursor-pointer" />
              </th>
              <th class="whitespace-nowrap px-3 py-3">Identitas Mahasiswa</th>
              <th class="whitespace-nowrap px-3 py-3">Fakultas &amp; Program Studi</th>
              <th class="whitespace-nowrap px-3 py-3">Angkatan / Sem</th>
              <th class="whitespace-nowrap px-3 py-3">Status Akun &amp; Identitas</th>
              <th class="whitespace-nowrap px-3 py-3">Status Akademik</th>
              <th class="whitespace-nowrap px-3 py-3">Autentikasi Kredensial</th>
              <th class="px-3 py-3 text-center">Aksi</th>
            </tr>
          </thead>

          <tbody class="divide-y divide-slate-100 text-xs sm:text-sm">
            <!-- Loading Skeleton Rows -->
            <tr v-if="studentsLoading" v-for="i in 5" :key="`skeleton-${i}`" class="animate-pulse">
              <td class="px-2.5 py-2.5 text-center">
                <div class="h-4 w-4 bg-slate-200 rounded mx-auto"></div>
              </td>
              <td class="px-3 py-2.5">
                <div class="flex items-center gap-3">
                  <div class="h-9 w-9 bg-slate-200 rounded-full shrink-0"></div>
                  <div class="space-y-1.5 flex-1">
                    <div class="h-3.5 bg-slate-200 rounded w-36"></div>
                    <div class="h-2.5 bg-slate-200 rounded w-24"></div>
                  </div>
                </div>
              </td>
              <td class="px-3 py-2.5">
                <div class="h-3.5 bg-slate-200 rounded w-32 mb-1"></div>
                <div class="h-2.5 bg-slate-200 rounded w-24"></div>
              </td>
              <td class="px-3 py-2.5">
                <div class="h-5 bg-slate-200 rounded w-24"></div>
              </td>
              <td class="px-3 py-2.5">
                <div class="h-5 bg-slate-200 rounded w-28"></div>
              </td>
              <td class="px-3 py-2.5">
                <div class="h-5 bg-slate-200 rounded w-24"></div>
              </td>
              <td class="px-3 py-2.5">
                <div class="h-3.5 bg-slate-200 rounded w-24 mb-1"></div>
                <div class="h-2.5 bg-slate-200 rounded w-16"></div>
              </td>
              <td class="px-3 py-2.5 text-center">
                <div class="h-7 w-14 bg-slate-200 rounded mx-auto"></div>
              </td>
            </tr>

            <!-- Firestore Empty State (No Students in Database) -->
            <tr v-else-if="students.length === 0">
              <td colspan="8" class="text-center py-12 px-4">
                <div class="max-w-md mx-auto space-y-3">
                  <div
                    class="w-12 h-12 rounded-2xl bg-purple-50 text-[#582be8] flex items-center justify-center mx-auto">
                    <i class="fa-solid fa-database text-xl" aria-hidden="true"></i>
                  </div>
                  <div>
                    <h4 class="text-sm font-bold text-slate-800">Koleksi Master Data Mahasiswa Masih Kosong</h4>
                    <p class="text-xs text-slate-500 mt-1 leading-relaxed">
                      Belum ada data mahasiswa di koleksi <code
                        class="font-mono text-[#582be8] bg-purple-50 px-1 py-0.5 rounded">master_students</code> Cloud
                      Firestore. Silakan tambahkan data mahasiswa secara manual melalui tombol di bawah.
                    </p>
                  </div>
                  <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <button type="button" @click="openAddModal"
                      class="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] rounded-xl shadow-md shadow-purple-600/25 transition cursor-pointer">
                      <i class="fa-solid fa-user-plus text-sm" aria-hidden="true"></i>
                      Tambah Mahasiswa
                    </button>
                  </div>
                </div>
              </td>
            </tr>

            <!-- Filter Empty State (Students exist in Firestore, but none match current filter) -->
            <tr v-else-if="filteredStudents.length === 0">
              <td colspan="8" class="text-center py-10 text-slate-500">
                <i class="fa-solid fa-magnifying-glass text-3xl text-slate-300" aria-hidden="true"></i>
                <p class="text-sm font-semibold text-slate-700 mt-2">Tidak ada data mahasiswa yang sesuai dengan filter.
                </p>
                <button type="button" @click="resetFilters"
                  class="mt-3 text-xs font-semibold text-[#582be8] hover:underline cursor-pointer">
                  Reset Semua Filter
                </button>
              </td>
            </tr>

            <!-- Actual Table Rows -->
            <tr v-else v-for="student in filteredStudents" :key="student.id"
              class="transition-colors hover:bg-slate-50/70">
              <!-- Checkbox -->
              <td class="px-2.5 py-2.5 text-center">
                <input type="checkbox" :value="student.id" v-model="selectedIds"
                  class="h-4 w-4 rounded border-slate-300 text-[#582be8] focus:ring-[#582be8]/20 cursor-pointer" />
              </td>

              <!-- Identitas Mahasiswa (Nama, NIM, Email) -->
              <td class="whitespace-nowrap px-3 py-2.5">
                <div class="flex items-center gap-3">
                  <div
                    :class="['flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold', student.avatarColor]">
                    {{ student.initials }}
                  </div>
                  <div>
                    <p class="font-semibold text-slate-900">{{ student.name }}</p>
                    <p class="mt-0.5 font-mono text-[10px] text-[#582be8] font-semibold">NIM {{ student.nim }}</p>
                    <p class="text-xs text-slate-500">{{ student.email }}</p>
                  </div>
                </div>
              </td>

              <!-- Fakultas & Program Studi -->
              <td class="whitespace-nowrap px-3 py-2.5">
                <p class="font-medium text-slate-900">{{ student.faculty }} ({{ student.facultyCode }})</p>
                <p class="text-xs text-slate-500">{{ student.major }}</p>
              </td>

              <!-- Angkatan / Semester -->
              <td class="whitespace-nowrap px-3 py-2.5">
                <span class="rounded-md bg-slate-100 px-2.5 py-1 font-mono text-[10px] font-semibold text-slate-600">
                  {{ student.academicYear }} / Sem {{ student.semester }}
                </span>
              </td>

              <!-- Status Akun & Identitas (Independent from individual election voting) -->
              <td class="whitespace-nowrap px-3 py-2.5">
                <span v-if="student.accountStatus === 'Aktif & Terverifikasi'"
                  class="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800">
                  <i class="fa-solid fa-circle-check text-xs text-emerald-600" aria-hidden="true"></i>
                  Aktif &amp; Terverifikasi
                </span>
                <span v-else-if="student.accountStatus === 'Perlu Verifikasi'"
                  class="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                  <i class="fa-solid fa-clock text-xs text-amber-600" aria-hidden="true"></i>
                  Perlu Verifikasi
                </span>
                <span v-else
                  class="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-rose-800">
                  <i class="fa-solid fa-ban text-xs text-rose-600" aria-hidden="true"></i>
                  Nonaktif / Cuti
                </span>
                <p v-if="student.statusNote" class="mt-1 font-mono text-[10px] text-slate-500">
                  {{ student.statusNote }}
                </p>
              </td>

              <!-- Status Akademik (Replaces deceptive global voting participation tags) -->
              <td class="whitespace-nowrap px-3 py-2.5">
                <span :class="[
                  'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md font-mono text-[10px] font-semibold',
                  student.academicStatus === 'Cuti Akademik'
                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                    : 'bg-purple-50 text-[#582be8] border border-purple-100'
                ]">
                  <span
                    :class="['w-1.5 h-1.5 rounded-full', student.academicStatus === 'Cuti Akademik' ? 'bg-amber-500' : 'bg-[#582be8]']"></span>
                  {{ student.academicStatus }}
                </span>
              </td>

              <!-- Autentikasi Kredensial -->
              <td class="whitespace-nowrap px-3 py-2.5">
                <p :class="[
                  'flex items-center gap-1.5 font-mono text-[10px] font-semibold',
                  isValidVoterPassword(student.password)
                    ? 'text-emerald-800'
                    : student.authStatus === 'Ditangguhkan'
                      ? 'text-amber-700'
                      : 'text-rose-700'
                ]">
                  <span :class="[
                    'h-2 w-2 rounded-full',
                    isValidVoterPassword(student.password)
                      ? 'bg-emerald-500'
                      : student.authStatus === 'Ditangguhkan'
                        ? 'bg-amber-500'
                        : 'bg-rose-500'
                  ]"></span>
                  {{ isValidVoterPassword(student.password) ? 'Password Siap' : 'Password Belum Diatur' }}
                </p>
                <p class="mt-1 font-mono text-[10px] text-slate-500">
                  {{ isValidVoterPassword(student.password) ? '•••••• (6 Digit)' : 'Klik ikon kunci untuk generate' }}
                </p>
              </td>

              <!-- Aksi -->
              <td class="px-3 py-2.5 text-center">
                <div class="inline-flex items-center gap-1">
                  <button type="button" @click="openDetailModal(student)" title="Detail Mahasiswa"
                    aria-label="Detail Mahasiswa"
                    class="rounded-lg p-1.5 text-slate-500 transition hover:bg-purple-50 hover:text-[#582be8] cursor-pointer">
                    <i class="fa-solid fa-id-badge text-sm" aria-hidden="true"></i>
                  </button>
                  <button type="button" @click="openEditModal(student)" title="Edit Data Mahasiswa"
                    aria-label="Edit Data Mahasiswa"
                    class="rounded-lg p-1.5 text-slate-500 transition hover:bg-blue-50 hover:text-blue-600 cursor-pointer">
                    <i class="fa-solid fa-pen-to-square text-sm" aria-hidden="true"></i>
                  </button>
                  <button type="button" @click="handleResetAuth(student)" title="Reset Kredensial Autentikasi"
                    aria-label="Reset Kredensial Autentikasi"
                    class="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 cursor-pointer">
                    <i class="fa-solid fa-unlock-keyhole text-sm" aria-hidden="true"></i>
                  </button>
                  <button type="button" @click="openDeleteModal(student)" title="Hapus Mahasiswa"
                    aria-label="Hapus Mahasiswa"
                    class="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-50 hover:text-rose-600 cursor-pointer">
                    <i class="fa-solid fa-trash text-sm" aria-hidden="true"></i>
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Table Footer / Pagination -->
      <div class="flex flex-col items-center justify-between gap-4 border-t border-slate-100 bg-white p-4 sm:flex-row">
        <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>Menampilkan <strong class="text-slate-900 font-semibold">{{ filteredStudents.length > 0 ? 1 : 0 }} - {{
            filteredStudents.length }}</strong> dari <strong class="text-slate-900 font-semibold">{{
                totalCount.toLocaleString('id-ID') }}</strong> mahasiswa terdaftar</span>
          <span class="text-slate-300">|</span>
          <span class="font-mono text-[10px] text-slate-400">Master Data Kampus</span>
        </div>

        <nav aria-label="Navigasi Halaman Master Data" class="flex items-center gap-1.5">
          <button type="button" disabled
            class="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-500 opacity-40 cursor-not-allowed">
            <i class="fa-solid fa-chevron-left text-xs" aria-hidden="true"></i>
            Sebelumnya
          </button>
          <button type="button"
            class="flex h-8 w-8 items-center justify-center rounded-xl bg-[#582be8] font-mono text-xs font-bold text-white shadow-sm shadow-purple-600/25">1</button>
          <button type="button"
            class="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white font-mono text-xs font-semibold text-slate-700 transition hover:bg-slate-50 cursor-pointer">2</button>
          <button type="button"
            class="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white font-mono text-xs font-semibold text-slate-700 transition hover:bg-slate-50 cursor-pointer">3</button>
          <span class="px-1 text-xs text-slate-400">...</span>
          <button type="button"
            class="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white font-mono text-xs font-semibold text-slate-700 transition hover:bg-slate-50 cursor-pointer">485</button>
          <button type="button"
            class="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 cursor-pointer">
            Selanjutnya
            <i class="fa-solid fa-chevron-right text-xs" aria-hidden="true"></i>
          </button>
        </nav>
      </div>
    </section>

    <!-- ══════════════════════════════════════════════════════════════════
         INFORMATION CARDS: MASTER DATA & INDEPENDENT DPT ARCHITECTURE
    ═══════════════════════════════════════════════════════════════════ -->
    <section class="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <!-- Card 1: Konsep Pemisahan Master Data & DPT Per Pemilihan -->
      <div
        class="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm hover:border-purple-200 transition lg:col-span-2">
        <div>
          <div class="mb-3 flex items-center gap-2.5 text-[#582be8]">
            <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-50">
              <i class="fa-solid fa-database text-lg" aria-hidden="true"></i>
            </div>
            <h2 class="text-base sm:text-lg font-bold text-slate-900">
              Arsitektur Data: Master Mahasiswa &amp; DPT Independen
            </h2>
          </div>

          <p class="mb-5 text-xs sm:text-sm leading-relaxed text-slate-500">
            Sistem A-Voting memisahkan basis data induk mahasiswa dari penetapan hak suara per agenda. Mahasiswa
            didaftarkan satu kali sebagai Master Data, dan dapat memiliki hak suara pada beberapa pemilihan berbeda
            secara independen.
          </p>

          <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div class="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
              <i class="fa-solid fa-id-badge mt-0.5 shrink-0 text-base text-[#582be8]" aria-hidden="true"></i>
              <div>
                <h3 class="text-xs sm:text-sm font-bold text-slate-900">1 Master Data = Multi Pemilihan</h3>
                <p class="mt-1 text-xs leading-5 text-slate-500">
                  Satu mahasiswa dapat terdaftar sekaligus pada Pemilihan BEM Universitas, DPM Fakultas, dan Himpunan
                  Jurusan sesuai ruang lingkupnya.
                </p>
              </div>
            </div>

            <div class="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
              <i class="fa-solid fa-check-to-slot mt-0.5 shrink-0 text-base text-emerald-600" aria-hidden="true"></i>
              <div>
                <h3 class="text-xs sm:text-sm font-bold text-slate-900">Isolasi Status Penggunaan Hak Suara</h3>
                <p class="mt-1 text-xs leading-5 text-slate-500">
                  Status sudah/belum memilih dicatat khusus per masing-masing agenda pemilihan pada tab Pemilih (DPT),
                  bukan sebagai status global mahasiswa.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div
          class="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 font-mono text-[10px] text-slate-500">
          <span>Standar Tata Kelola Data A-Voting</span>
          <span class="font-semibold text-[#582be8] bg-purple-50 px-2.5 py-0.5 rounded-md">Master Data Management
            (MDM)</span>
        </div>
      </div>

      <!-- Card 2: Panduan Format Impor Data -->
      <div
        class="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm hover:border-purple-200 transition">
        <div>
          <div class="mb-3 flex items-center gap-2.5 text-[#582be8]">
            <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-50">
              <i class="fa-solid fa-cloud-arrow-up text-lg" aria-hidden="true"></i>
            </div>
            <h2 class="text-base sm:text-lg font-bold text-slate-900">
              Panduan Format Master Data
            </h2>
          </div>

          <p class="mb-4 text-xs leading-5 text-slate-500">
            Unggah berkas spreadsheet dari Siakad Kampus dengan format kolom terstandarisasi untuk sinkronisasi master
            data mahasiswa secara terpadu.
          </p>

          <div
            class="space-y-2.5 rounded-xl border border-slate-100 bg-slate-50/80 p-3.5 font-mono text-[10px] text-slate-600">
            <div class="flex justify-between gap-2">
              <span class="text-slate-500">Kolom 1</span>
              <span class="text-right font-semibold text-slate-900">NIM (Huruf/Angka, cth: 23SA11A082)</span>
            </div>
            <div class="flex justify-between gap-2">
              <span class="text-slate-500">Kolom 2</span>
              <span class="text-right font-semibold text-slate-900">Nama Lengkap</span>
            </div>
            <div class="flex justify-between gap-2">
              <span class="text-slate-500">Kolom 3</span>
              <span class="text-right font-semibold text-slate-900">Email Kampus</span>
            </div>
            <div class="flex justify-between gap-2">
              <span class="text-slate-500">Kolom 4</span>
              <span class="text-right font-semibold text-slate-900">Fakultas &amp; Program Studi</span>
            </div>
            <div class="flex justify-between gap-2">
              <span class="text-slate-500">Kolom 5</span>
              <span class="text-right font-semibold text-slate-900">Angkatan &amp; Semester</span>
            </div>
          </div>
        </div>

        <div class="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
          <button type="button" @click="triggerToast('Mengunduh template master data mahasiswa .XLSX...')"
            class="inline-flex items-center gap-1.5 text-xs font-semibold text-[#582be8] hover:text-[#471ec7] hover:underline transition cursor-pointer">
            <i class="fa-solid fa-download text-sm" aria-hidden="true"></i>
            Unduh Template .XLSX
          </button>
          <span class="font-mono text-[10px] text-slate-400">Ukuran Maks: 15MB</span>
        </div>
      </div>
    </section>

    <!-- ══════════════════════════════════════════════════════════════════
         MODAL: DETAIL MAHASISWA
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div v-if="showDetailModal && selectedStudent" class="fixed inset-0 z-50 flex items-center justify-center p-4">
          <!-- Backdrop -->
          <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" @click="showDetailModal = false"></div>

          <!-- Modal Body -->
          <div
            class="relative bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto border border-slate-200">
            <div
              class="sticky top-0 bg-white border-b border-slate-100 px-6 py-4 rounded-t-2xl flex items-center justify-between z-10">
              <div class="flex items-center gap-3">
                <div
                  class="w-10 h-10 rounded-xl bg-purple-50 text-[#582be8] flex items-center justify-center font-bold">
                  {{ selectedStudent.initials }}
                </div>
                <div>
                  <h3 class="text-base font-bold text-slate-900">Profil Master Mahasiswa</h3>
                  <p class="font-mono text-[11px] text-slate-400">NIM {{ selectedStudent.nim }}</p>
                </div>
              </div>
              <button @click="showDetailModal = false" aria-label="Tutup modal detail"
                class="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer">
                <i class="fa-solid fa-xmark text-base w-5 h-5 inline-flex items-center justify-center"
                  aria-hidden="true"></i>
              </button>
            </div>

            <div class="p-6 space-y-4">
              <!-- Nama & Status -->
              <div class="flex items-center justify-between">
                <div>
                  <h4 class="text-base font-bold text-slate-900">{{ selectedStudent.name }}</h4>
                  <p class="text-xs text-slate-500 mt-0.5">{{ selectedStudent.email }}</p>
                </div>
                <span
                  class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                  <span class="w-2 h-2 rounded-full bg-emerald-500"></span>
                  {{ selectedStudent.accountStatus }}
                </span>
              </div>

              <!-- Grid Detail Data -->
              <div class="grid grid-cols-2 gap-3 pt-2">
                <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <span class="text-[10px] font-mono uppercase text-slate-400 font-semibold">Fakultas</span>
                  <p class="text-xs font-bold text-slate-800 mt-0.5">{{ selectedStudent.faculty }}</p>
                </div>
                <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <span class="text-[10px] font-mono uppercase text-slate-400 font-semibold">Program Studi</span>
                  <p class="text-xs font-bold text-slate-800 mt-0.5">{{ selectedStudent.major }}</p>
                </div>
                <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <span class="text-[10px] font-mono uppercase text-slate-400 font-semibold">Angkatan / Semester</span>
                  <p class="text-xs font-bold text-slate-800 mt-0.5">{{ selectedStudent.academicYear }} (Semester {{
                    selectedStudent.semester }})</p>
                </div>
                <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <span class="text-[10px] font-mono uppercase text-slate-400 font-semibold">Status Akademik</span>
                  <p class="text-xs font-bold text-[#582be8] mt-0.5">{{ selectedStudent.academicStatus }}</p>
                </div>
              </div>

              <!-- Info Kredensial -->
              <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
                <div class="flex items-center justify-between text-xs">
                  <span class="text-slate-500 font-medium">Status Autentikasi:</span>
                  <span class="font-bold text-emerald-700">
                    {{ isValidVoterPassword(selectedStudent.password) ? 'Password 6 Digit Aktif' : 'Belum Diatur' }}
                  </span>
                </div>
                <div class="flex items-center justify-between text-xs gap-2">
                  <span class="text-slate-500 font-medium">Password Login (6 Digit):</span>
                  <div class="flex items-center gap-1.5">
                    <span class="font-mono font-bold text-slate-900 tracking-widest">
                      {{ isValidVoterPassword(selectedStudent.password) ? (showDetailPassword ? selectedStudent.password : '••••••') : '-' }}
                    </span>
                    <button
                      v-if="isValidVoterPassword(selectedStudent.password)"
                      type="button"
                      @click="showDetailPassword = !showDetailPassword"
                      class="px-2 py-0.5 text-[10px] font-semibold bg-white border border-slate-200 rounded-md text-slate-600 hover:text-[#582be8] cursor-pointer"
                    >
                      {{ showDetailPassword ? 'Tutup' : 'Lihat' }}
                    </button>
                    <button
                      v-if="isValidVoterPassword(selectedStudent.password)"
                      type="button"
                      @click="copyStudentPassword(selectedStudent.password)"
                      class="px-2 py-0.5 text-[10px] font-semibold bg-white border border-slate-200 rounded-md text-slate-600 hover:text-[#582be8] cursor-pointer"
                    >
                      {{ isPasswordCopied ? 'Tersalin' : 'Salin' }}
                    </button>
                    <button
                      type="button"
                      @click="handleResetAuth(selectedStudent)"
                      class="px-2 py-0.5 text-[10px] font-semibold bg-purple-50 border border-purple-200 rounded-md text-[#582be8] hover:bg-purple-100 cursor-pointer"
                    >
                      Acak Baru
                    </button>
                  </div>
                </div>
                <div class="flex items-center justify-between text-xs">
                  <span class="text-slate-500 font-medium">No. Telepon / Kontak:</span>
                  <span class="font-mono text-slate-800">{{ selectedStudent.phone || '-' }}</span>
                </div>
                <div class="flex items-center justify-between text-xs">
                  <span class="text-slate-500 font-medium">Terdaftar di Master Data:</span>
                  <span class="text-slate-800">{{ selectedStudent.registeredAt }}</span>
                </div>
              </div>

              <!-- Hak Suara Info Note -->
              <div
                class="p-3.5 rounded-xl bg-purple-50 border border-purple-100 text-xs text-purple-900 flex items-start gap-2.5">
                <i class="fa-solid fa-circle-info text-base text-[#582be8] shrink-0 mt-0.5" aria-hidden="true"></i>
                <p class="leading-relaxed">
                  Penetapan hak suara mahasiswa ini dan catatan voting dilakukan secara terpisah di masing-masing agenda
                  pemilihan pada panel <strong>Kelola &amp; Monitoring &gt; Pemilih (DPT)</strong>.
                </p>
              </div>
            </div>

            <div
              class="sticky bottom-0 bg-white border-t border-slate-100 px-6 py-4 rounded-b-2xl flex items-center justify-between gap-3 z-10">
              <button type="button" @click="openDeleteModal(selectedStudent!); showDetailModal = false"
                class="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-xl transition cursor-pointer">
                <i class="fa-solid fa-trash text-sm" aria-hidden="true"></i>
                Hapus
              </button>

              <div class="flex items-center gap-2">
                <button type="button" @click="openEditModal(selectedStudent!); showDetailModal = false"
                  class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl transition cursor-pointer">
                  <i class="fa-solid fa-pen-to-square text-sm" aria-hidden="true"></i>
                  Edit Data
                </button>
                <button type="button" @click="showDetailModal = false"
                  class="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition cursor-pointer">
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ══════════════════════════════════════════════════════════════════
         MODAL: TAMBAH MAHASISWA
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div v-if="showAddModal" class="fixed inset-0 z-50 flex items-center justify-center p-4">
          <!-- Backdrop -->
          <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" @click="showAddModal = false"></div>

          <!-- Modal Body -->
          <div
            class="relative bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto border border-slate-200">
            <div
              class="sticky top-0 bg-white border-b border-slate-100 px-6 py-4 rounded-t-2xl flex items-center justify-between z-10">
              <div class="flex items-center gap-2.5">
                <div class="w-9 h-9 rounded-xl bg-purple-50 text-[#582be8] flex items-center justify-center">
                  <i class="fa-solid fa-user-plus text-base" aria-hidden="true"></i>
                </div>
                <div>
                  <h3 class="text-base font-bold text-slate-900">Tambah Mahasiswa Baru</h3>
                  <p class="font-mono text-[10px] text-slate-400">Pendaftaran Master Data Sivitas</p>
                </div>
              </div>
              <button @click="showAddModal = false" aria-label="Tutup modal tambah"
                class="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer">
                <i class="fa-solid fa-xmark text-base w-5 h-5 inline-flex items-center justify-center"
                  aria-hidden="true"></i>
              </button>
            </div>

            <div class="p-6 space-y-4 text-xs">
              <div v-if="addError" class="p-3 bg-red-50 text-red-700 border border-red-200 rounded-xl text-xs">
                {{ addError }}
              </div>

              <!-- NIM & Nama -->
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Nomor Induk Mahasiswa (NIM) <span
                    class="text-red-500">*</span></label>
                <input v-model="addForm.nim" type="text" placeholder="Contoh: 23SA11A082"
                  @input="addForm.nim = addForm.nim.toUpperCase().replace(/\s+/g, '')"
                  class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#582be8] focus:bg-white uppercase font-mono" />
              </div>

              <div>
                <label class="block font-semibold text-slate-700 mb-1">Nama Lengkap Mahasiswa <span
                    class="text-red-500">*</span></label>
                <input v-model="addForm.name" type="text" placeholder="Contoh: Sarah Azhari"
                  class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#582be8] focus:bg-white" />
              </div>

              <!-- Password Login 6 Digit (Kredensial Bilik Suara) -->
              <div>
                <div class="flex items-center justify-between mb-1">
                  <label class="block font-semibold text-slate-700">Password Login (6 Digit Angka)</label>
                  <span class="font-mono text-[10px] text-slate-400">6 Digit (100000–999999)</span>
                </div>
                <div class="flex items-center gap-2">
                  <input v-model="addForm.password" type="text" maxlength="6" inputmode="numeric"
                    placeholder="Contoh: 482910"
                    @input="addForm.password = addForm.password.replace(/\D/g, '').slice(0, 6)"
                    class="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 font-mono tracking-widest focus:outline-none focus:border-[#582be8] focus:bg-white text-xs" />
                  <button type="button" @click="addForm.password = generateRandomVoterPassword()"
                    class="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-[#582be8] bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-xl whitespace-nowrap transition cursor-pointer">
                    <i class="fa-solid fa-shuffle text-xs" aria-hidden="true"></i>
                    Acak 6 Digit
                  </button>
                </div>
                <p class="mt-1 text-[10px] text-slate-400">Digunakan sebagai kredensial verifikasi identitas saat login
                  pemilih bersama NIM.</p>
              </div>

              <!-- Email Kampus -->
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Email Kampus (Siakad)</label>
                <input v-model="addForm.email" type="email" placeholder="Contoh: sarah.a@student.ac.id"
                  class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#582be8] focus:bg-white" />
              </div>

              <!-- Nomor WhatsApp / HP -->
              <div>
                <div class="flex items-center justify-between mb-1">
                  <label class="block font-semibold text-slate-700">Nomor WhatsApp / HP</label>
                  <span class="font-mono text-[10px] text-slate-400">Opsional</span>
                </div>
                <input v-model="addForm.phone" type="tel" placeholder="081234567890"
                  class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#582be8] focus:bg-white" />
              </div>

              <!-- Fakultas & Prodi -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Fakultas</label>
                  <select v-model="addForm.facultyCode"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-[#582be8] cursor-pointer">
                    <option value="FT">Teknik (FT)</option>
                    <option value="FASILKOM">Ilmu Komputer (Fasilkom)</option>
                    <option value="FEB">Ekonomi &amp; Bisnis (FEB)</option>
                    <option value="FH">Hukum (FH)</option>
                    <option value="FPSI">Psikologi (FPsi)</option>
                    <option value="FK">Kedokteran (FK)</option>
                  </select>
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Program Studi</label>
                  <input v-model="addForm.major" type="text" placeholder="Contoh: S1 Informatika"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#582be8] focus:bg-white" />
                </div>
              </div>

              <!-- Angkatan & Semester -->
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Angkatan</label>
                  <input v-model="addForm.academicYear" type="text" placeholder="2024"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-[#582be8]" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Semester</label>
                  <input v-model.number="addForm.semester" type="number" min="1" max="14"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-[#582be8]" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Status Akademik</label>
                  <select v-model="addForm.academicStatus"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-[#582be8] cursor-pointer">
                    <option value="Aktif (Reguler)">Aktif (Reguler)</option>
                    <option value="Aktif (Transfer)">Aktif (Transfer)</option>
                    <option value="Cuti Akademik">Cuti Akademik</option>
                  </select>
                </div>
              </div>
            </div>

            <div
              class="sticky bottom-0 bg-white border-t border-slate-100 px-6 py-4 rounded-b-2xl flex items-center justify-end gap-3 z-10">
              <button type="button" :disabled="isSubmitting" @click="showAddModal = false"
                class="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition cursor-pointer">
                Batal
              </button>
              <button type="button" :disabled="isSubmitting" @click="submitAddForm"
                class="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#582be8] hover:bg-[#471ec7] disabled:opacity-60 disabled:cursor-not-allowed rounded-xl shadow-md shadow-purple-600/25 transition cursor-pointer">
                <i v-if="isSubmitting" class="fa-solid fa-spinner fa-spin text-xs" aria-hidden="true"></i>
                {{ isSubmitting ? 'Menyimpan...' : 'Simpan Mahasiswa' }}
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ══════════════════════════════════════════════════════════════════
         MODAL: EDIT MAHASISWA
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div v-if="showEditModal" class="fixed inset-0 z-50 flex items-center justify-center p-4">
          <!-- Backdrop -->
          <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" @click="showEditModal = false"></div>

          <!-- Modal Body -->
          <div
            class="relative bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto border border-slate-200">
            <div
              class="sticky top-0 bg-white border-b border-slate-100 px-6 py-4 rounded-t-2xl flex items-center justify-between z-10">
              <div class="flex items-center gap-2.5">
                <div class="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <i class="fa-solid fa-pen-to-square text-base" aria-hidden="true"></i>
                </div>
                <div>
                  <h3 class="text-base font-bold text-slate-900">Ubah Data Mahasiswa</h3>
                  <p class="font-mono text-[10px] text-slate-400">Pembaruan Master Data Firestore</p>
                </div>
              </div>
              <button @click="showEditModal = false" aria-label="Tutup modal edit"
                class="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer">
                <i class="fa-solid fa-xmark text-base w-5 h-5 inline-flex items-center justify-center"
                  aria-hidden="true"></i>
              </button>
            </div>

            <div class="p-6 space-y-4 text-xs">
              <div v-if="editError" class="p-3 bg-red-50 text-red-700 border border-red-200 rounded-xl text-xs">
                {{ editError }}
              </div>

              <!-- NIM (Read-Only) -->
              <div>
                <div class="flex items-center justify-between mb-1">
                  <label class="block font-semibold text-slate-700">Nomor Induk Mahasiswa (NIM)</label>
                  <span class="font-mono text-[10px] text-slate-400 flex items-center gap-1">
                    <i class="fa-solid fa-lock text-[11px]" aria-hidden="true"></i>
                    Document ID Permanen
                  </span>
                </div>
                <input :value="editForm.nim" disabled type="text"
                  class="w-full px-3.5 py-2.5 bg-slate-100 border border-slate-200 rounded-xl text-slate-500 font-mono cursor-not-allowed opacity-80" />
                <p class="mt-1 text-[10px] text-slate-400">NIM merupakan Document ID di Cloud Firestore dan tidak dapat
                  diubah melalui proses edit biasa.</p>
              </div>

              <!-- Nama Lengkap -->
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Nama Lengkap Mahasiswa <span
                    class="text-red-500">*</span></label>
                <input v-model="editForm.name" type="text" placeholder="Nama Lengkap"
                  class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#582be8] focus:bg-white" />
              </div>

              <!-- Password Login 6 Digit (Kredensial Bilik Suara) -->
              <div>
                <div class="flex items-center justify-between mb-1">
                  <label class="block font-semibold text-slate-700">Password Login (6 Digit Angka)</label>
                  <span class="font-mono text-[10px] text-slate-400">6 Digit (100000–999999)</span>
                </div>
                <div class="flex items-center gap-2">
                  <input v-model="editForm.password" type="text" maxlength="6" inputmode="numeric"
                    placeholder="Klik Acak 6 Digit untuk membuat password"
                    @input="editForm.password = editForm.password.replace(/\D/g, '').slice(0, 6)"
                    class="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 font-mono tracking-widest focus:outline-none focus:border-[#582be8] focus:bg-white text-xs" />
                  <button type="button" @click="editForm.password = generateRandomVoterPassword()"
                    class="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-[#582be8] bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-xl whitespace-nowrap transition cursor-pointer">
                    <i class="fa-solid fa-shuffle text-xs" aria-hidden="true"></i>
                    Acak 6 Digit
                  </button>
                </div>
                <p class="mt-1 text-[10px] text-slate-400">Digunakan sebagai kredensial verifikasi identitas saat login
                  pemilih bersama NIM.</p>
              </div>

              <!-- Email Kampus -->
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Email Kampus</label>
                <input v-model="editForm.email" type="email" placeholder="Email Kampus"
                  class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#582be8] focus:bg-white" />
              </div>

              <!-- Fakultas & Prodi -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Fakultas</label>
                  <select v-model="editForm.facultyCode"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-[#582be8] cursor-pointer">
                    <option value="FT">Teknik (FT)</option>
                    <option value="FASILKOM">Ilmu Komputer (Fasilkom)</option>
                    <option value="FEB">Ekonomi &amp; Bisnis (FEB)</option>
                    <option value="FH">Hukum (FH)</option>
                    <option value="FPSI">Psikologi (FPsi)</option>
                    <option value="FK">Kedokteran (FK)</option>
                  </select>
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Program Studi</label>
                  <input v-model="editForm.major" type="text" placeholder="Contoh: S1 Informatika"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#582be8] focus:bg-white" />
                </div>
              </div>

              <!-- Angkatan & Semester -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Angkatan</label>
                  <input v-model="editForm.academicYear" type="text" placeholder="2024"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-[#582be8]" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Semester</label>
                  <input v-model.number="editForm.semester" type="number" min="1" max="14"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-[#582be8]" />
                </div>
              </div>

              <!-- Status Akademik & Status Akun -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Status Akademik</label>
                  <select v-model="editForm.academicStatus"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-[#582be8] cursor-pointer">
                    <option value="Aktif (Reguler)">Aktif (Reguler)</option>
                    <option value="Aktif (Transfer)">Aktif (Transfer)</option>
                    <option value="Cuti Akademik">Cuti Akademik</option>
                  </select>
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Status Akun</label>
                  <select v-model="editForm.accountStatus"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-[#582be8] cursor-pointer">
                    <option value="Aktif & Terverifikasi">Aktif &amp; Terverifikasi</option>
                    <option value="Perlu Verifikasi">Perlu Verifikasi</option>
                    <option value="Nonaktif / Cuti">Nonaktif / Cuti</option>
                  </select>
                </div>
              </div>

              <!-- Status Autentikasi & Telepon -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Status Autentikasi</label>
                  <select v-model="editForm.authStatus"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-[#582be8] cursor-pointer">
                    <option value="Kredensial Siap">Kredensial Siap</option>
                    <option value="OTP / SSO Aktif">OTP / SSO Aktif</option>
                    <option value="Belum Digenerate">Belum Digenerate</option>
                    <option value="Ditangguhkan">Ditangguhkan</option>
                  </select>
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">No. Telepon / Kontak</label>
                  <input v-model="editForm.phone" type="text" placeholder="Contoh: 0812-3456-7890"
                    class="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#582be8] focus:bg-white" />
                </div>
              </div>
            </div>

            <div
              class="sticky bottom-0 bg-white border-t border-slate-100 px-6 py-4 rounded-b-2xl flex items-center justify-end gap-3 z-10">
              <button type="button" :disabled="isUpdating" @click="showEditModal = false"
                class="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition cursor-pointer">
                Batal
              </button>
              <button type="button" :disabled="isUpdating" @click="submitEditForm"
                class="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed rounded-xl shadow-md shadow-blue-600/25 transition cursor-pointer">
                <i v-if="isUpdating" class="fa-solid fa-spinner fa-spin text-xs" aria-hidden="true"></i>
                {{ isUpdating ? 'Menyimpan...' : 'Simpan Perubahan' }}
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ══════════════════════════════════════════════════════════════════
         MODAL: KONFIRMASI HAPUS MAHASISWA
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div v-if="showDeleteModal && studentToDelete" class="fixed inset-0 z-50 flex items-center justify-center p-4">
          <!-- Backdrop -->
          <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" @click="showDeleteModal = false"></div>

          <!-- Modal Body -->
          <div
            class="relative bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto border border-rose-200">
            <div
              class="sticky top-0 bg-rose-50/70 border-b border-rose-100 px-6 py-4 rounded-t-2xl flex items-center justify-between z-10">
              <div class="flex items-center gap-2.5">
                <div class="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <i class="fa-solid fa-triangle-exclamation text-base" aria-hidden="true"></i>
                </div>
                <div>
                  <h3 class="text-base font-bold text-slate-900">Konfirmasi Hapus Mahasiswa</h3>
                  <p class="font-mono text-[10px] text-rose-600">Tindakan Permanen &amp; Validasi Relasi</p>
                </div>
              </div>
              <button @click="showDeleteModal = false" aria-label="Tutup modal hapus"
                class="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-white/80 transition cursor-pointer">
                <i class="fa-solid fa-xmark text-base w-5 h-5 inline-flex items-center justify-center"
                  aria-hidden="true"></i>
              </button>
            </div>

            <div class="p-6 space-y-4 text-xs">
              <div v-if="deleteError"
                class="p-3 bg-red-50 text-red-700 border border-red-200 rounded-xl leading-relaxed">
                <div class="flex items-start gap-2">
                  <i class="fa-solid fa-circle-exclamation text-sm text-red-600 shrink-0 mt-0.5" aria-hidden="true"></i>
                  <div>
                    <p class="font-semibold">Penghapusan Ditolak Sistem</p>
                    <p class="mt-0.5 text-[11px]">{{ deleteError }}</p>
                  </div>
                </div>
              </div>

              <p class="text-slate-600 leading-relaxed">
                Apakah Anda yakin ingin menghapus data mahasiswa ini dari master data sivitas Cloud Firestore?
              </p>

              <!-- Kartu Informasi Mahasiswa -->
              <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div class="flex items-center gap-3">
                  <div
                    :class="['w-10 h-10 rounded-full font-bold flex items-center justify-center text-sm', studentToDelete.avatarColor]">
                    {{ studentToDelete.initials }}
                  </div>
                  <div>
                    <h4 class="font-bold text-slate-900">{{ studentToDelete.name }}</h4>
                    <p class="font-mono text-[11px] text-[#582be8] font-semibold">NIM {{ studentToDelete.nim }}</p>
                  </div>
                </div>

                <div class="border-t border-slate-200 pt-2 text-[11px] text-slate-500 space-y-1">
                  <div class="flex justify-between">
                    <span>Program Studi:</span>
                    <strong class="text-slate-800">{{ studentToDelete.major }}</strong>
                  </div>
                  <div class="flex justify-between">
                    <span>Fakultas:</span>
                    <strong class="text-slate-800">{{ studentToDelete.faculty }}</strong>
                  </div>
                  <div class="flex justify-between">
                    <span>Status Akademik:</span>
                    <span class="font-semibold text-slate-700">{{ studentToDelete.academicStatus }}</span>
                  </div>
                </div>
              </div>

              <!-- Peringatan Integritas DPT -->
              <div
                class="p-3 bg-amber-50 text-amber-800 border border-amber-200 rounded-xl text-[11px] flex items-start gap-2">
                <i class="fa-solid fa-file-shield text-sm text-amber-600 shrink-0 mt-0.5" aria-hidden="true"></i>
                <p class="leading-relaxed">
                  Sistem memeriksa relasi DPT secara otomatis. Jika mahasiswa sudah didaftarkan pada pemilihan apa pun
                  di koleksi <code>election_dpt</code>, penghapusan akan <strong>ditolak</strong> untuk mencegah
                  kerusakan integritas suara.
                </p>
              </div>
            </div>

            <div
              class="sticky bottom-0 bg-white border-t border-slate-100 px-6 py-4 rounded-b-2xl flex items-center justify-end gap-3 z-10">
              <button type="button" :disabled="isDeleting" @click="showDeleteModal = false"
                class="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition cursor-pointer">
                Batal
              </button>
              <button type="button" :disabled="isDeleting" @click="confirmDeleteStudent"
                class="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-60 disabled:cursor-not-allowed rounded-xl shadow-md shadow-rose-600/25 transition cursor-pointer">
                <i v-if="isDeleting" class="fa-solid fa-spinner fa-spin text-xs" aria-hidden="true"></i>
                {{ isDeleting ? 'Menghapus...' : 'Ya, Hapus Dokumen' }}
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ══════════════════════════════════════════════════════════════════
         TOAST FEEDBACK
    ═══════════════════════════════════════════════════════════════════ -->
    <Teleport to="body">
      <Transition name="toast-fade">
        <div v-if="showToast" :class="[
          'fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-xl text-xs max-w-md transition-all',
          toastType === 'error'
            ? 'bg-rose-950 text-rose-100 border border-rose-800 shadow-rose-950/40'
            : toastType === 'info'
              ? 'bg-blue-950 text-blue-100 border border-blue-800'
              : 'bg-slate-900 text-white'
        ]">
          <i :class="[
            'text-base shrink-0',
            toastType === 'error'
              ? 'fa-solid fa-circle-exclamation text-rose-400'
              : toastType === 'info'
                ? 'fa-solid fa-circle-info text-blue-400'
                : 'fa-solid fa-circle-check text-emerald-400'
          ]" aria-hidden="true"></i>
          <span class="leading-relaxed">{{ toastMessage }}</span>
        </div>
      </Transition>
    </Teleport>
    </div>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Manrope:wght@500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap');

/* Modal Transitions */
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

/* Toast Transitions */
.toast-fade-enter-active,
.toast-fade-leave-active {
  transition: all 0.2s ease;
}

.toast-fade-enter-from,
.toast-fade-leave-to {
  opacity: 0;
  transform: translateY(10px);
}
</style>