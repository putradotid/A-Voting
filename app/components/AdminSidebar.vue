<script setup lang="ts">
import { useRoute } from 'vue-router'
import { onMounted, onUnmounted, watch } from 'vue'
import { useElections } from '~/composables/useElections'

interface SidebarMenuItem {
  to: string
  label: string
  paths: string[]
  badgeType?: 'election-active' | 'dpt'
}

const route = useRoute()
const { activeElectionId, fetchActiveElection } = useElections()
const isMobileSidebarOpen = useState<boolean>('admin-mobile-sidebar-open', () => false)

const mainMenuItems: SidebarMenuItem[] = [
  {
    to: '/admin/dashboard',
    label: 'Dashboard',
    paths: [
      'M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z'
    ]
  },
  {
    to: '/admin/elections',
    label: 'Pemilihan',
    badgeType: 'election-active',
    paths: [
      'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4'
    ]
  },
  {
    to: '/admin/voter-list',
    label: 'Daftar Pemilih',
    badgeType: 'dpt',
    paths: [
      'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z'
    ]
  },
  {
    to: '/admin/candidates',
    label: 'Kandidat & Paslon',
    paths: [
      'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z'
    ]
  },
  {
    to: '/admin/audit',
    label: 'Audit & Rekapitulasi',
    paths: [
      'M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z'
    ]
  },
  {
    to: '/admin/verify-receipt',
    label: 'Verifikasi Resi',
    paths: [
      'M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z'
    ]
  }
]

const configMenuItems: SidebarMenuItem[] = [
  {
    to: '/admin/settings',
    label: 'Pengaturan Sistem',
    paths: [
      'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z',
      'M15 12a3 3 0 11-6 0 3 3 0 016 0z'
    ]
  }
]

let previousBodyOverflow: string | null = null
let desktopMediaQuery: MediaQueryList | null = null

function closeMobileSidebar() {
  isMobileSidebarOpen.value = false
}

function syncBodyScrollLock(locked: boolean) {
  if (!import.meta.client) return
  if (locked) {
    if (previousBodyOverflow === null) {
      previousBodyOverflow = document.body.style.overflow
    }
    document.body.style.overflow = 'hidden'
  } else if (previousBodyOverflow !== null) {
    document.body.style.overflow = previousBodyOverflow
    previousBodyOverflow = null
  }
}

function handleDocumentKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape' && isMobileSidebarOpen.value) {
    closeMobileSidebar()
  }
}

function handleDesktopMediaChange(event: MediaQueryListEvent) {
  if (event.matches && isMobileSidebarOpen.value) {
    closeMobileSidebar()
  }
}

watch(isMobileSidebarOpen, (open) => {
  syncBodyScrollLock(open)
}, { immediate: true })

watch(
  () => route.fullPath,
  () => {
    closeMobileSidebar()
  }
)

onMounted(() => {
  fetchActiveElection()
  if (import.meta.client) {
    document.addEventListener('keydown', handleDocumentKeyDown)
    desktopMediaQuery = window.matchMedia('(min-width: 768px)')
    if (desktopMediaQuery.matches && isMobileSidebarOpen.value) {
      closeMobileSidebar()
    }
    desktopMediaQuery.addEventListener('change', handleDesktopMediaChange)
  }
})

onUnmounted(() => {
  if (import.meta.client) {
    document.removeEventListener('keydown', handleDocumentKeyDown)
  }
  if (desktopMediaQuery) {
    desktopMediaQuery.removeEventListener('change', handleDesktopMediaChange)
    desktopMediaQuery = null
  }
  syncBodyScrollLock(false)
  isMobileSidebarOpen.value = false
})

const isRouteActive = (path: string) => {
  if (path === '/admin/dashboard') {
    return route.path === '/admin/dashboard'
  }
  if (path === '/admin/voter-list') {
    return route.path === '/admin/voter-list' || route.path === '/admin/voters'
  }
  return route.path.startsWith(path)
}
</script>

<template>
  <!-- ===================================================
       DESKTOP SIDEBAR (Tampil pada md ke atas / >= 768px)
  ==================================================== -->
  <aside
    class="w-64 bg-white border-r border-slate-200 flex flex-col justify-between shrink-0 hidden md:flex"
  >
    <nav
      aria-label="Menu Admin"
      class="p-4 space-y-1.5"
    >
      <div
        class="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-3 mb-2"
      >
        Main Menu
      </div>

      <NuxtLink
        v-for="item in mainMenuItems"
        :key="`desktop-${item.to}`"
        :to="item.to"
        :class="[
          'flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm transition',
          isRouteActive(item.to)
            ? 'font-semibold bg-purple-50 text-[#582be8] border border-purple-100 shadow-sm'
            : 'font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50'
        ]"
      >
        <div class="flex items-center gap-3 min-w-0">
          <svg
            :class="['w-5 h-5 shrink-0', isRouteActive(item.to) ? 'text-[#582be8]' : 'text-slate-400']"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              v-for="(d, idx) in item.paths"
              :key="idx"
              :d="d"
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
            />
          </svg>

          <span class="truncate">{{ item.label }}</span>
        </div>

        <template v-if="item.badgeType === 'election-active'">
          <span
            v-if="activeElectionId"
            class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-[#582be8] border border-purple-200 shrink-0"
            title="Terdapat agenda pemilihan aktif di portal pemilih"
          >
            1 Aktif
          </span>
          <span
            v-else
            class="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 shrink-0"
            title="Belum ada pemilihan aktif"
          >
            0 Aktif
          </span>
        </template>

        <span
          v-else-if="item.badgeType === 'dpt'"
          class="text-[11px] font-medium text-slate-400 shrink-0"
        >
          DPT
        </span>
      </NuxtLink>

      <!-- Configuration -->
      <div
        class="pt-4 text-[11px] font-bold text-slate-400 uppercase tracking-wider px-3 mb-2"
      >
        Konfigurasi
      </div>

      <NuxtLink
        v-for="item in configMenuItems"
        :key="`desktop-${item.to}`"
        :to="item.to"
        :class="[
          'flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition',
          isRouteActive(item.to)
            ? 'font-semibold bg-purple-50 text-[#582be8] border border-purple-100 shadow-sm'
            : 'font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50'
        ]"
      >
        <svg
          :class="['w-5 h-5 shrink-0', isRouteActive(item.to) ? 'text-[#582be8]' : 'text-slate-400']"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            v-for="(d, idx) in item.paths"
            :key="idx"
            :d="d"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
          />
        </svg>

        <span class="truncate">{{ item.label }}</span>
      </NuxtLink>
    </nav>

    <!-- Sidebar Footer -->
    <div
      class="p-4 border-t border-slate-100 bg-slate-50/60"
    >
      <div
        class="p-3 bg-white rounded-xl border border-slate-200 shadow-sm"
      >
        <div
          class="flex items-center gap-2 text-xs font-semibold text-slate-700"
        >
          <span
            class="w-2 h-2 rounded-full bg-emerald-500"
          ></span>

          <span>
            256-Bit SSL Enkripsi
          </span>
        </div>

        <p class="text-[11px] text-slate-500 mt-1">
          Konsensus node terverifikasi.
        </p>

        <div
          class="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400"
        >
          <span>v2.4.0-Production</span>

          <span class="font-mono text-[#582be8]">
            ONLINE
          </span>
        </div>
      </div>
    </div>
  </aside>

  <!-- ===================================================
       MOBILE SIDEBAR BACKDROP (< md / < 768px)
  ==================================================== -->
  <Transition
    enter-active-class="transition-opacity duration-200 ease-out"
    enter-from-class="opacity-0"
    enter-to-class="opacity-100"
    leave-active-class="transition-opacity duration-150 ease-in"
    leave-from-class="opacity-100"
    leave-to-class="opacity-0"
  >
    <div
      v-if="isMobileSidebarOpen"
      aria-hidden="true"
      @click="closeMobileSidebar"
      class="md:hidden fixed inset-0 z-[60] bg-slate-900/40 backdrop-blur-[1px]"
    ></div>
  </Transition>

  <!-- ===================================================
       MOBILE SIDEBAR SLIDE-IN DRAWER (< md / < 768px)
  ==================================================== -->
  <Transition
    enter-active-class="transition-transform duration-200 ease-out"
    enter-from-class="-translate-x-full"
    enter-to-class="translate-x-0"
    leave-active-class="transition-transform duration-150 ease-in"
    leave-from-class="translate-x-0"
    leave-to-class="-translate-x-full"
  >
    <aside
      v-if="isMobileSidebarOpen"
      id="admin-mobile-sidebar"
      role="dialog"
      aria-modal="true"
      aria-label="Menu Navigasi Admin"
      class="md:hidden fixed inset-y-0 left-0 z-[70] w-72 max-w-[82vw] overflow-y-auto bg-white border-r border-slate-200 shadow-2xl flex flex-col justify-between"
    >
      <div>
        <!-- Mobile Drawer Header -->
        <div class="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 sticky top-0 bg-white z-10">
          <NuxtLink
            to="/admin/dashboard"
            @click="closeMobileSidebar"
            class="flex items-center gap-2.5 min-w-0"
          >
            <img
              src="/A-voting%20logo.png"
              alt="A-Vote Logo"
              class="w-8 h-8 object-contain shrink-0"
            />
            <div class="flex items-center gap-2 min-w-0">
              <span class="text-lg font-bold tracking-tight text-[#582be8] whitespace-nowrap">
                A-Vote
              </span>
              <span class="text-[11px] px-2 py-0.5 rounded-md font-semibold bg-purple-50 text-purple-700 border border-purple-200">
                Admin
              </span>
            </div>
          </NuxtLink>

          <button
            type="button"
            @click="closeMobileSidebar"
            aria-label="Tutup menu navigasi"
            title="Tutup"
            class="inline-flex items-center justify-center w-10 h-10 -mr-1 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer shrink-0"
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
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <nav
          aria-label="Menu Admin Mobile"
          class="p-4 space-y-1.5"
        >
          <div
            class="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-3 mb-2"
          >
            Main Menu
          </div>

          <NuxtLink
            v-for="item in mainMenuItems"
            :key="`mobile-${item.to}`"
            :to="item.to"
            @click="closeMobileSidebar"
            :class="[
              'flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm transition',
              isRouteActive(item.to)
                ? 'font-semibold bg-purple-50 text-[#582be8] border border-purple-100 shadow-sm'
                : 'font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            ]"
          >
            <div class="flex items-center gap-3 min-w-0">
              <svg
                :class="['w-5 h-5 shrink-0', isRouteActive(item.to) ? 'text-[#582be8]' : 'text-slate-400']"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  v-for="(d, idx) in item.paths"
                  :key="idx"
                  :d="d"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                />
              </svg>

              <span class="truncate">{{ item.label }}</span>
            </div>

            <template v-if="item.badgeType === 'election-active'">
              <span
                v-if="activeElectionId"
                class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-[#582be8] border border-purple-200 shrink-0"
                title="Terdapat agenda pemilihan aktif di portal pemilih"
              >
                1 Aktif
              </span>
              <span
                v-else
                class="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 shrink-0"
                title="Belum ada pemilihan aktif"
              >
                0 Aktif
              </span>
            </template>

            <span
              v-else-if="item.badgeType === 'dpt'"
              class="text-[11px] font-medium text-slate-400 shrink-0"
            >
              DPT
            </span>
          </NuxtLink>

          <!-- Configuration -->
          <div
            class="pt-4 text-[11px] font-bold text-slate-400 uppercase tracking-wider px-3 mb-2"
          >
            Konfigurasi
          </div>

          <NuxtLink
            v-for="item in configMenuItems"
            :key="`mobile-${item.to}`"
            :to="item.to"
            @click="closeMobileSidebar"
            :class="[
              'flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition',
              isRouteActive(item.to)
                ? 'font-semibold bg-purple-50 text-[#582be8] border border-purple-100 shadow-sm'
                : 'font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            ]"
          >
            <svg
              :class="['w-5 h-5 shrink-0', isRouteActive(item.to) ? 'text-[#582be8]' : 'text-slate-400']"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                v-for="(d, idx) in item.paths"
                :key="idx"
                :d="d"
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
              />
            </svg>

            <span class="truncate">{{ item.label }}</span>
          </NuxtLink>
        </nav>
      </div>

      <!-- Sidebar Footer -->
      <div
        class="p-4 border-t border-slate-100 bg-slate-50/60"
      >
        <div
          class="p-3 bg-white rounded-xl border border-slate-200 shadow-sm"
        >
          <div
            class="flex items-center gap-2 text-xs font-semibold text-slate-700"
          >
            <span
              class="w-2 h-2 rounded-full bg-emerald-500"
            ></span>

            <span>
              256-Bit SSL Enkripsi
            </span>
          </div>

          <p class="text-[11px] text-slate-500 mt-1">
            Konsensus node terverifikasi.
          </p>

          <div
            class="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400"
          >
            <span>v2.4.0-Production</span>

            <span class="font-mono text-[#582be8]">
              ONLINE
            </span>
          </div>
        </div>
      </div>
    </aside>
  </Transition>
</template>
