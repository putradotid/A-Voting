<script setup lang="ts">
import { useRoute } from 'vue-router'
import { onMounted, onUnmounted, watch } from 'vue'
import { useElections } from '~/composables/useElections'

interface SidebarMenuItem {
  to: string
  label: string
  icon: string
  badgeType?: 'election-active' | 'dpt'
}

const route = useRoute()
const { activeElectionId, fetchActiveElection } = useElections()
const isMobileSidebarOpen = useState<boolean>('admin-mobile-sidebar-open', () => false)

const mainMenuItems: SidebarMenuItem[] = [
  {
    to: '/admin/dashboard',
    label: 'Dashboard',
    icon: 'fa-solid fa-gauge-high'
  },
  {
    to: '/admin/elections',
    label: 'Pemilihan',
    badgeType: 'election-active',
    icon: 'fa-solid fa-check-to-slot'
  },
  {
    to: '/admin/voter-list',
    label: 'Daftar Pemilih',
    badgeType: 'dpt',
    icon: 'fa-solid fa-users'
  },
  {
    to: '/admin/candidates',
    label: 'Kandidat & Paslon',
    icon: 'fa-solid fa-user-tie'
  },
  {
    to: '/admin/audit',
    label: 'Audit & Rekapitulasi',
    icon: 'fa-solid fa-chart-column'
  },
  {
    to: '/admin/verify-receipt',
    label: 'Verifikasi Resi',
    icon: 'fa-solid fa-qrcode'
  }
]

const configMenuItems: SidebarMenuItem[] = [
  {
    to: '/admin/settings',
    label: 'Pengaturan Sistem',
    icon: 'fa-solid fa-gear'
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
          <i
            :class="[item.icon, 'w-5 text-center text-base shrink-0', isRouteActive(item.to) ? 'text-[#582be8]' : 'text-slate-400']"
            aria-hidden="true"
          ></i>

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
        <i
          :class="[item.icon, 'w-5 text-center text-base shrink-0', isRouteActive(item.to) ? 'text-[#582be8]' : 'text-slate-400']"
          aria-hidden="true"
        ></i>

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
            <i class="fa-solid fa-xmark text-lg" aria-hidden="true"></i>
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
              <i
                :class="[item.icon, 'w-5 text-center text-base shrink-0', isRouteActive(item.to) ? 'text-[#582be8]' : 'text-slate-400']"
                aria-hidden="true"
              ></i>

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
            <i
              :class="[item.icon, 'w-5 text-center text-base shrink-0', isRouteActive(item.to) ? 'text-[#582be8]' : 'text-slate-400']"
              aria-hidden="true"
            ></i>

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
