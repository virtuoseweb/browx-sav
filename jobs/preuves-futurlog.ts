// PREUVES-FUTURLOG-1225 (Simon, 2026-12-25 : « quand il a une preuve, une pièce, il doit être capable de l'envoyer direct à futurlog […] et suivre le dossier ») : Futurlog
// demande des photos dans un ticket ; la cliente les a déjà envoyées, dans cette conversation ou une autre : le service les lui transmet, sans clic. Appelé par le passage
// réel, avant l'envoi des messages à Futurlog (jobs/tickets-manuels.ts, un appel, jamais rejoué). Aucun e-mail à la cliente.
//  - conversations de la même cliente, demande sur la même commande ou sans commande (store/tickets-manuels.ts filsDeLaCliente) ;
//  - chaque pièce est LUE une à une (une vidéo ou un fichier trop lourd n'empêche pas les autres) ; seules partent celles de core/ticket-service.ts preuvesAJoindre ;
//  - aucune photo du produit : rien ne part, la demande reste « À confirmer ». Attestation demandée : une personne (Futurlog veut alors aussi la pièce d'identité).
import type { FilGmail } from '../connectors/gmail.ts';
import { lire } from '../core/route/lexiques.ts';
import type { DescriptionPiece, LecturePieces, PieceLue } from '../core/route/pieces.ts';
import { PIECES_FUTURLOG_MAX } from '../core/pieces-futurlog.ts';
import type { PieceChoisie } from '../core/pieces-futurlog.ts';
import { preuveDemandee, texteDesPreuves } from '../core/preuves-futurlog.ts';
import { AUTEUR_TICKET_SERVICE, preuvesAJoindre } from '../core/ticket-service.ts';
import type { Db } from '../store/db.ts';
import { preuvesAttendues } from '../store/preuves-demandees.ts';
import { demanderTicketManuel, filsDeLaCliente } from '../store/tickets-manuels.ts';

export interface OutilsPreuves {
  boite: string;
  lireFil(id: string): Promise<Pick<FilGmail, 'messages'>>;
  lirePieces(p: DescriptionPiece[]): Promise<LecturePieces | null>; // null : lecture reportée
  compter(cle: string): void;
}
const PIECES_LUES_PAR_TICKET = 12;

export async function transmettrePreuves(db: Db, o: OutilsPreuves, maintenant: Date): Promise<void> {
  for (const t of await preuvesAttendues(db, maintenant)) {
    const non = (raison: string): void => o.compter(`preuve_demandee_${raison}`);
    const demande = preuveDemandee(t.texte);
    if (demande === null) continue;
    if (demande === 'attestation') { non('attestation'); continue; }
    const choisies: PieceChoisie[] = [];
    const lues: PieceLue[] = [];
    const vues = new Set<string>();
    let video = false;
    let sante = false;
    let reportee = false;
    for (const f of await filsDeLaCliente(db, t.dossierId)) {
      if (f.commande !== null && f.commande !== t.commande) continue;
      const fil = await o.lireFil(f.filId);
      for (const m of fil.messages) {
        if (m.de.adresse.toLowerCase() === o.boite.toLowerCase()) continue;
        if (lire(m.texte).signaux.has('sante')) sante = true;
        for (const p of m.pieces ?? []) {
          if (/^video\//i.test(p.type)) video = true;
          const cle = `${p.type}/${p.taille}`; // la même photo jointe deux fois (827)
          if (p.attachmentId === null || p.emailJoint || !/^(?:image\/(?:p?jpe?g|png)|application\/pdf)$/i.test(p.type) || vues.has(cle) || lues.length >= PIECES_LUES_PAR_TICKET) continue;
          vues.add(cle);
          const r = await o.lirePieces([{ messageId: m.id, cle: p.cle, type: p.type, taille: p.taille, attachmentId: p.attachmentId, emailJoint: p.emailJoint }]);
          if (r === null) { reportee = true; continue; }
          const l = r.lues[0];
          if (r.nonLue !== null || l === undefined) continue;
          lues.push({ ...l, rang: lues.length + 1 });
          choisies.push({ filId: f.filId, messageGmail: m.id, partie: p.cle });
        }
      }
    }
    if (sante) { non('sante'); continue; }
    if (reportee) { non('reportee'); continue; }
    const pieces = preuvesAJoindre(lues).slice(0, PIECES_FUTURLOG_MAX).map((r) => choisies[r - 1]!);
    if (pieces.length === 0) { non('sans_photo'); continue; }
    const r = await demanderTicketManuel(db, { dossierId: t.dossierId, auteur: AUTEUR_TICKET_SERVICE, ticketCible: t.ticket, texte: texteDesPreuves({ commande: t.commande, video }), pieces });
    non(r.ok ? 'transmise' : r.code);
  }
}
