// « Voir une pièce jointe » (lot B) : route GET en lecture seule. Le proxy (proxy.ts) protège déjà /api/piece ; la logique (lib/route-piece.ts,
// appelée pour de vrai par le spec) relit la session et le rôle (401), retrouve le fil parmi ceux du dossier, le message dans le fil, la pièce
// dans le message, puis lit son contenu dans Gmail (attachments.get). Ce fichier ne branche que les dépendances réelles.
// 60 s : 25 Mo en base64 depuis Gmail dépassent le délai d'une lecture de fil.
import { eq } from 'drizzle-orm';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { lireFilBrut, lirePieceGmail } from '../../../lib/lecture-directe.ts';
import { creerGet } from '../../../lib/route-piece.ts';
import { roleDe } from '../../../../store/reglages.ts';
import { dossiersFils } from '../../../../store/schema.ts';

export const maxDuration = 60;

export const GET = creerGet({
  session: async () => (await auth())?.user?.email ?? '',
  autorise: (a) => roleDe(a, autorisee(a), process.env.ADRESSES_ADMIN) !== null,
  filsDuDossier: async (id) => (await base().db.select({ f: dossiersFils.filId }).from(dossiersFils).where(eq(dossiersFils.dossierId, id))).map((l) => l.f),
  lireFil: (filId) => lireFilBrut(process.env, filId),
  lirePiece: (messageId, attachmentId, max) => lirePieceGmail(process.env, messageId, attachmentId, max),
});
