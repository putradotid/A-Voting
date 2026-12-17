import { getAdminFirestore } from '../../utils/firebaseAdmin'
import { getVoterSessionFromCookie } from '../../utils/voterSession'
import { resolveActiveElectionId } from '../../utils/activeElection'

export default defineEventHandler(async (event) => {
  const session = getVoterSessionFromCookie(event)
  if (!session) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sesi pemilih tidak valid atau telah kedaluwarsa.'
    })
  }

  const db = getAdminFirestore()
  if (!db) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Database server belum siap.'
    })
  }

  const activeElectionId = await resolveActiveElectionId(db)
  if (!activeElectionId || activeElectionId !== session.electionId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Agenda pemilihan aktif tidak sesuai dengan sesi pemilih.'
    })
  }

  try {
    const [snap, electionSnap] = await Promise.all([
      db.collection('candidate_participations')
        .where('electionId', '==', activeElectionId)
        .where('isInBallot', '==', true)
        .where('status', '==', 'Terverifikasi KPU')
        .get(),
      db.collection('elections').doc(activeElectionId).get()
    ])

    const masterIds = Array.from(
      new Set(
        snap.docs
          .map(doc => String(doc.data().candidateId || '').trim())
          .filter(Boolean)
      )
    )
    const masterMap = new Map<string, Record<string, any>>()
    if (masterIds.length > 0) {
      const masterSnaps = await db.getAll(
        ...masterIds.map(id => db.collection('master_candidates').doc(id))
      )
      for (const mSnap of masterSnaps) {
        if (mSnap.exists) {
          masterMap.set(mSnap.id, mSnap.data() || {})
        }
      }
    }

    const mapPerson = (raw: any) => {
      if (!raw || typeof raw !== 'object') {
        return { name: '-', nim: '-', prodi: '-' }
      }
      return {
        name: String(raw.name || '-').trim() || '-',
        nim: String(raw.nim || '-').trim() || '-',
        prodi: String(raw.prodi || raw.major || '-').trim() || '-'
      }
    }

    const candidates = snap.docs.map(doc => {
      const d = doc.data()
      const candidateId = String(d.candidateId || '').trim()
      const master = candidateId ? masterMap.get(candidateId) : undefined

      const rawKetua = d.leadCandidate || d.ketua || d.chairman || master?.leadCandidate
      const rawWakil = d.viceCandidate || d.wakil || d.viceChairman || master?.viceCandidate
      const explicitType = d.type || master?.type
      const candidateType: 'pair' | 'single' =
        explicitType === 'single'
          ? 'single'
          : explicitType === 'pair'
            ? 'pair'
            : rawWakil && rawWakil.name && rawWakil.name !== '-'
              ? 'pair'
              : 'single'

      return {
        id: doc.id,
        number: String(d.ballotNumber || '').padStart(2, '0'),
        type: candidateType,
        title: String(d.name || master?.name || `Kandidat #${d.ballotNumber || doc.id}`).trim(),
        fullName: String(d.fullName || master?.fullName || d.name || master?.name || '').trim(),
        facultyBadge: String(d.facultyBadge || master?.leadCandidate?.faculty || 'Paslon Resmi').trim(),
        photo: String(d.photo || master?.photo || '').trim(),
        tagline: String(d.tagline || master?.tagline || '').trim(),
        visi: String(d.visi || master?.visi || '').trim(),
        misi: Array.isArray(d.misi) ? d.misi : (Array.isArray(master?.misi) ? master.misi : []),
        programKerja: Array.isArray(d.programKerja) ? d.programKerja : (Array.isArray(master?.programKerja) ? master.programKerja : []),
        ketua: mapPerson(rawKetua),
        wakil: candidateType === 'single' ? { name: '-', nim: '-', prodi: '-' } : mapPerson(rawWakil)
      }
    }).sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))

    const electionData = electionSnap.exists ? electionSnap.data() || {} : {}

    return {
      success: true,
      electionId: activeElectionId,
      election: {
        id: activeElectionId,
        name: String(electionData.name || electionData.title || session.electionName || 'Pemilihan Raya Mahasiswa').trim(),
        startDate: String(electionData.startDate || '').trim(),
        endDate: String(electionData.endDate || '').trim(),
        status: String(electionData.status || '').trim()
      },
      candidates
    }
  } catch (err: any) {
    console.error('[API /api/voter/candidates] Gagal membaca kandidat dari Firestore:', err.message || err)
    throw createError({
      statusCode: 500,
      statusMessage: 'Gagal memuat data kandidat pemilihan dari server.'
    })
  }
})
