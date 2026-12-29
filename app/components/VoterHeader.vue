<script setup lang="ts">
import { computed } from 'vue'
import { useVoterSession } from '~/composables/useVoterSession'

const route = useRoute()
const { voter, logout } = useVoterSession()

const isLogoDisabled = computed(() =>
  Boolean(voter.value?.hasVoted) || route.path.startsWith('/voter/receipt')
)
</script>

<template>
  <!-- =====================================================
       HEADER
  ====================================================== -->
  <header
    class="fixed top-0 left-0 right-0 z-50 bg-white/90 backdrop-blur-xl border-b border-purple-100/60 shadow-sm"
  >
    <div
      class="h-20 max-w-[1216px] mx-auto px-4 lg:px-8 flex items-center justify-between gap-4"
    >
      <!-- Brand -->
      <div class="flex items-center gap-6">
        <div
          v-if="isLogoDisabled"
          class="flex items-center gap-2 select-none"
        >
          <img
            src="/A-voting%20logo.png"
            alt="A-Vote Logo"
            class="w-10 h-10 object-contain shrink-0"
          />

          <div class="flex flex-col">
            <span
              class="text-lg font-bold tracking-tight text-[#582be8] leading-none"
            >
              A-VOTE
            </span>

            <span
              class="text-[9px] font-mono text-slate-400 uppercase tracking-wider mt-1"
            >
              Sovereign Trust
            </span>
          </div>
        </div>
        <NuxtLink
          v-else
          :to="voter ? '/voter/pre-voting' : '/'"
          class="flex items-center gap-2"
        >
          <img
            src="/A-voting%20logo.png"
            alt="A-Vote Logo"
            class="w-10 h-10 object-contain shrink-0"
          />

          <div class="flex flex-col">
            <span
              class="text-lg font-bold tracking-tight text-[#582be8] leading-none"
            >
              A-VOTE
            </span>

            <span
              class="text-[9px] font-mono text-slate-400 uppercase tracking-wider mt-1"
            >
              Sovereign Trust
            </span>
          </div>
        </NuxtLink>

        <!-- Election Status -->
        <div
          class="hidden lg:flex items-center gap-2 pl-5 border-l border-slate-200"
        >
          <div
            class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-purple-100 text-purple-800 text-[10px] font-mono"
          >
            <span
              class="w-2 h-2 rounded-full bg-[#582be8] animate-pulse"
            ></span>

            Pemilihan Raya BEM 2026
          </div>

          <div
            class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 text-[#582be8] text-[10px] font-mono"
          >
            <i class="fa-solid fa-lock text-[10px]" aria-hidden="true"></i>

            Keamanan Suara Aktif
          </div>
        </div>
      </div>

      <!-- User -->
      <div class="flex items-center gap-3">
        <div class="hidden sm:flex flex-col text-right leading-tight">
          <span class="text-sm font-semibold text-slate-800">
            {{ voter?.name || 'Mahasiswa Pemilih' }}
          </span>

          <span class="text-[10px] font-mono text-slate-400">
            Mhs. Aktif / NIM: {{ voter?.nim || '-' }}
          </span>
        </div>

        <div
          class="w-8 h-8 rounded-full bg-[#582be8] flex items-center justify-center text-white ring-2 ring-purple-100 font-bold text-xs"
        >
          <template v-if="voter?.name">
            {{ voter.name.split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase() }}
          </template>
          <i v-else class="fa-solid fa-user text-xs" aria-hidden="true"></i>
        </div>

        <button
          type="button"
          @click="logout"
          class="inline-flex items-center justify-center p-2 rounded-lg text-red-600 hover:bg-red-100 hover:text-red-900 transition-all cursor-pointer"
          title="Keluar / Selesai"
          aria-label="Keluar / Selesai"
        >
          <i class="fa-solid fa-right-from-bracket text-[18px] w-5 h-5 inline-flex items-center justify-center" aria-hidden="true"></i>
        </button>
      </div>
    </div>
  </header>
</template>
