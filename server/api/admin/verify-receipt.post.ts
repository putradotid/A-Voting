import { defineEventHandler, readBody, getHeader, createError } from 'h3'
import { getAdminAuth, getAdminFirestore } from '../../utils/firebaseAdmin'

export default defineEventHandler(async (event) => {
  // 1. Verifikasi Header Authorization (Bearer Token)
  const authHeader = getHeader(event, 'authorization') || ''
  if (!authHeader.startsWith('Bearer ')) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'Header otorisasi Bearer token wajib disertakan untuk mengakses endpoint verifikasi admin.'
    })
  }

  const idToken = authHeader.substring(7).trim()
  if (!idToken) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'Token otorisasi kosong.'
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
  } catch (err: any) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: `Token autentikasi tidak valid atau telah kedaluwarsa: ${err.message || 'Verification failed'}`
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
      message: 'Akses ditolak: Akun Anda tidak memiliki hak otorisasi administrator PEMIRA.'
    })
  }

  // 3. Baca Body Permintaan
  const body = await readBody(event)
  const rawToken = String(body?.receiptToken || '').trim()
  const electionId = body?.electionId ? String(body.electionId).trim() : undefined

  if (!rawToken) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'Token resi (receiptToken) wajib disertakan.'
    })
  }

  // Normalisasi token jika hasil scan berupa URL berparameter
  let cleanToken = rawToken
  if (cleanToken.includes('token=')) {
    const match = cleanToken.match(/token=([a-zA-Z0-9_-]+)/)
    if (match) cleanToken = match[1]
  } else if (cleanToken.includes('hash=')) {
    const match = cleanToken.match(/hash=([a-zA-Z0-9_-]+)/)
    if (match) cleanToken = match[1]
  }

  // 4. Cari Dokumen di election_dpt
  // JANGAN PERNAH mengakses election_votes atau mengembalikan pilihan paslon (Asas Kerahasiaan LUBER)
  const db = getAdminFirestore()
  if (!db) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Internal Server Error',
      message: 'Layanan Cloud Firestore server tidak tersedia.'
    })
  }

  let dptQuery: FirebaseFirestore.Query = db.collection('election_dpt')
    .where('voterReceiptToken', '==', cleanToken)
    .where('hasVoted', '==', true)

  if (electionId) {
    dptQuery = dptQuery.where('electionId', '==', electionId)
  }

  const dptSnapshot = await dptQuery.limit(1).get()

  if (dptSnapshot.empty) {
    return {
      valid: false,
      message: 'Kode bukti suara tidak ditemukan atau tidak sah.'
    }
  }

  const dptDoc = dptSnapshot.docs[0]
  const dptData = dptDoc.data()

  // Ambil nama mahasiswa dari master_students jika ada
  let studentName = 'Mahasiswa Pemilih'
  if (dptData.nim) {
    try {
      const studentDoc = await db.collection('master_students').doc(String(dptData.nim)).get()
      if (studentDoc.exists) {
        studentName = studentDoc.data()?.name || studentName
      }
    } catch {
      // Non-blocking
    }
  }

  // Ambil judul pemilihan dari koleksi elections jika ada
  let electionTitle = dptData.electionId || 'Agenda Pemilihan'
  if (dptData.electionId) {
    try {
      const electionDoc = await db.collection('elections').doc(String(dptData.electionId)).get()
      if (electionDoc.exists) {
        const eData = electionDoc.data()
        electionTitle = eData?.name || eData?.title || electionTitle
      }
    } catch {
      // Non-blocking
    }
  }

  return {
    valid: true,
    data: {
      electionId: dptData.electionId,
      electionTitle,
      nim: dptData.nim,
      studentName,
      votedAt: dptData.votedAt || dptData.updatedAt || 'Tercatat Sah',
      receiptToken: cleanToken
    }
  }
})
