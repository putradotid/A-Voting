import { defineEventHandler, readBody, getHeader, createError } from 'h3'
import type { Firestore, Query } from 'firebase-admin/firestore'
import { getAdminAuth, getAdminFirestore } from '../../utils/firebaseAdmin'

async function deleteQueryInBatches(db: Firestore, queryRef: Query): Promise<number> {
  const CHUNK_SIZE = 400
  let deletedTotal = 0

  while (true) {
    const snap = await queryRef.select().limit(CHUNK_SIZE).get()
    if (snap.empty) break

    const batch = db.batch()
    for (const docSnap of snap.docs) {
      batch.delete(docSnap.ref)
    }
    await batch.commit()

    deletedTotal += snap.size
    if (snap.size < CHUNK_SIZE) break
  }

  return deletedTotal
}

export default defineEventHandler(async (event) => {
  try {
    // 1. Verifikasi Header Authorization (Bearer Token)
    const authHeader = getHeader(event, 'authorization') || ''
    if (!authHeader.startsWith('Bearer ')) {
      throw createError({
        statusCode: 401,
        statusMessage: 'Unauthorized',
        message: 'Header otorisasi Bearer token wajib disertakan untuk mengakses endpoint admin.'
      })
    }

    const idToken = authHeader.substring(7).trim()
    if (!idToken) {
      throw createError({
        statusCode: 401,
        statusMessage: 'Unauthorized',
        message: 'Token autentikasi admin tidak boleh kosong.'
      })
    }

    const adminAuth = getAdminAuth()
    if (!adminAuth) {
      throw createError({
        statusCode: 500,
        statusMessage: 'Internal Server Error',
        message: 'Firebase Admin Auth belum terkonfigurasi pada server.'
      })
    }

    let decodedToken
    try {
      decodedToken = await adminAuth.verifyIdToken(idToken)
    } catch {
      throw createError({
        statusCode: 401,
        statusMessage: 'Unauthorized',
        message: 'Token autentikasi admin tidak valid atau telah kedaluwarsa. Silakan login ulang.'
      })
    }

    // 2. Validasi Whitelist Email Admin
    const email = (decodedToken.email || '').toLowerCase().trim()
    const config = useRuntimeConfig()
    const rawAdminEmails = (config.public?.adminEmails || process.env.NUXT_PUBLIC_ADMIN_EMAILS || '') as string
    const adminEmails = rawAdminEmails
      .split(',')
      .map(e => e.trim().toLowerCase())
      .filter(Boolean)

    if (!email || !adminEmails.includes(email)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Forbidden',
        message: 'Akses ditolak: Akun Anda tidak memiliki otorisasi administrator PEMIRA.'
      })
    }

    // 3. Validasi Payload Request
    const body = await readBody(event).catch(() => ({}))
    const electionId = String(body?.electionId || '').trim()
    const mode = body?.mode
    const confirmText = body?.confirmText

    if (!electionId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Bad Request',
        message: 'ID agenda pemilihan (electionId) wajib disertakan.'
      })
    }

    if (mode !== 'preview' && mode !== 'delete') {
      throw createError({
        statusCode: 400,
        statusMessage: 'Bad Request',
        message: 'Mode operasi tidak valid. Gunakan mode "preview" atau "delete".'
      })
    }

    // 4. Koneksi Firestore & Validasi Eksistensi Dokumen Agenda Pemilihan
    const db = getAdminFirestore()
    if (!db) {
      throw createError({
        statusCode: 500,
        statusMessage: 'Internal Server Error',
        message: 'Layanan Cloud Firestore server belum siap atau tidak tersedia.'
      })
    }

    const electionRef = db.collection('elections').doc(electionId)
    const electionSnap = await electionRef.get()
    if (!electionSnap.exists) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Not Found',
        message: `Agenda pemilihan "${electionId}" tidak ditemukan di Cloud Firestore.`
      })
    }

    const electionData = electionSnap.data() || {}
    const title = String(electionData.name || electionData.title || electionId).trim()
    const status = String(electionData.status || 'Draft').trim()
    const activeSettingRef = db.collection('system_settings').doc('active_election')

    // 5A. Mode 'preview' (Read-Only Count Aggregation)
    if (mode === 'preview') {
      const [dptCountSnap, candCountSnap, votesCountSnap, activeSettingSnap] = await Promise.all([
        db.collection('election_dpt').where('electionId', '==', electionId).count().get(),
        db.collection('candidate_participations').where('electionId', '==', electionId).count().get(),
        db.collection('election_votes').where('electionId', '==', electionId).count().get(),
        activeSettingRef.get()
      ])

      const currentActiveId = activeSettingSnap.exists
        ? String(activeSettingSnap.data()?.activeElectionId || '').trim()
        : ''

      return {
        electionId,
        title,
        status,
        dptCount: dptCountSnap.data().count,
        candidateCount: candCountSnap.data().count,
        votesCount: votesCountSnap.data().count,
        isActiveInPortal: currentActiveId === electionId
      }
    }

    // 5B. Mode 'delete' (Cascading Clean Delete per Election, Master Tetap Aman)
    if (confirmText !== 'HAPUS') {
      throw createError({
        statusCode: 400,
        statusMessage: 'Bad Request',
        message: 'Konfirmasi penghapusan tidak valid. Ketik "HAPUS" secara persis untuk melanjutkan.'
      })
    }

    // Hapus data terkait pemilihan secara bertahap (maks. 400/batch).
    // Koleksi master_students & master_candidates TIDAK disentuh.
    const dptCount = await deleteQueryInBatches(
      db,
      db.collection('election_dpt').where('electionId', '==', electionId)
    )
    const candidateCount = await deleteQueryInBatches(
      db,
      db.collection('candidate_participations').where('electionId', '==', electionId)
    )
    const votesCount = await deleteQueryInBatches(
      db,
      db.collection('election_votes').where('electionId', '==', electionId)
    )

    let clearedActivePortal = false
    const activeSettingSnap = await activeSettingRef.get()
    if (activeSettingSnap.exists) {
      const currentActiveId = String(activeSettingSnap.data()?.activeElectionId || '').trim()
      if (currentActiveId === electionId) {
        await activeSettingRef.set(
          {
            activeElectionId: null,
            electionName: null,
            updatedAt: new Date().toISOString()
          },
          { merge: true }
        )
        clearedActivePortal = true
      }
    }

    // Terakhir, hapus dokumen utama agenda pemilihan
    await electionRef.delete()

    return {
      success: true,
      electionId,
      deleted: {
        dptCount,
        candidateCount,
        votesCount
      },
      clearedActivePortal
    }
  } catch (err: any) {
    if (err?.statusCode) {
      throw err
    }
    console.error('[API /api/admin/delete-election] Terjadi kesalahan:', err?.message || err)
    throw createError({
      statusCode: 500,
      statusMessage: 'Internal Server Error',
      message: 'Terjadi kendala pada server saat memproses penghapusan agenda pemilihan.'
    })
  }
})
