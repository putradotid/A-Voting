/**
 * Pemetaan nama ikon Material Symbols Outlined (data legacy/konfigurasi)
 * ke class Font Awesome 6 Free standar.
 */

export const DEFAULT_FA_ICON = 'fa-solid fa-check-to-slot'

export const MATERIAL_TO_FA_MAP: Readonly<Record<string, string>> = {
  // Pemilihan & Pemungutan Suara
  ballot: 'fa-solid fa-check-to-slot',
  how_to_vote: 'fa-solid fa-check-to-slot',
  how_to_reg: 'fa-solid fa-user-check',
  fact_check: 'fa-solid fa-list-check',
  done_all: 'fa-solid fa-check',
  check: 'fa-solid fa-check',
  check_circle: 'fa-solid fa-circle-check',
  task_alt: 'fa-solid fa-circle-check',

  // Organisasi, Kampus & Kandidat
  groups: 'fa-solid fa-users',
  group: 'fa-solid fa-users',
  group_off: 'fa-solid fa-users-slash',
  person: 'fa-solid fa-user',
  person_add: 'fa-solid fa-user-plus',
  person_remove: 'fa-solid fa-user-minus',
  person_search: 'fa-solid fa-user',
  school: 'fa-solid fa-graduation-cap',
  account_balance: 'fa-solid fa-landmark',
  corporate_fare: 'fa-solid fa-building',
  campaign: 'fa-solid fa-bullhorn',
  badge: 'fa-solid fa-id-badge',

  // Keamanan, Verifikasi & Resi
  verified: 'fa-solid fa-circle-check',
  verified_user: 'fa-solid fa-shield-halved',
  shield: 'fa-solid fa-shield-halved',
  shield_lock: 'fa-solid fa-shield-halved',
  security: 'fa-solid fa-shield-halved',
  lock: 'fa-solid fa-lock',
  lock_clock: 'fa-solid fa-clock',
  lock_reset: 'fa-solid fa-key',
  enhanced_encryption: 'fa-solid fa-lock',
  policy: 'fa-solid fa-shield-halved',
  gavel: 'fa-solid fa-gavel',
  qr_code_scanner: 'fa-solid fa-qrcode',
  receipt_long: 'fa-solid fa-receipt',

  // Navigasi, Statistik & Sistem
  dashboard: 'fa-solid fa-gauge-high',
  settings: 'fa-solid fa-gear',
  tune: 'fa-solid fa-sliders',
  monitoring: 'fa-solid fa-chart-column',
  query_stats: 'fa-solid fa-chart-column',
  pie_chart: 'fa-solid fa-chart-pie',
  timeline: 'fa-solid fa-timeline',
  schedule: 'fa-solid fa-clock',
  event: 'fa-solid fa-calendar-days',
  history: 'fa-solid fa-clock-rotate-left',
  info: 'fa-solid fa-circle-info',
  warning: 'fa-solid fa-triangle-exclamation',
  error: 'fa-solid fa-circle-exclamation',
  block: 'fa-solid fa-ban',
  cancel: 'fa-solid fa-circle-xmark',
  close: 'fa-solid fa-xmark',
}

/**
 * Mengonversi nama ikon Material Symbols Outlined (atau string FA yang sudah ada)
 * menjadi class Font Awesome 6 Free yang valid.
 */
export function mapMaterialIconToFa(
  iconName?: string | null,
  fallback: string = DEFAULT_FA_ICON,
): string {
  const normalized = typeof iconName === 'string' ? iconName.trim() : ''
  if (!normalized) return fallback
  if (normalized.startsWith('fa-')) return normalized

  return MATERIAL_TO_FA_MAP[normalized] ?? fallback
}
