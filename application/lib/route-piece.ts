// Logique de la route GET /api/piece (lot B : voir une pièce jointe d'un e-mail), séparée de app/api/piece/route.ts pour être appelée pour de vrai
// par le spec ; la route ne branche que les dépendances réelles. Lecture seule : aucune écriture, aucune étiquette Gmail, rien de journalisé.
//
// Le client ne donne AUCUN identifiant Gmail : il donne le dossier (nombre), l'empreinte du fil et celle du message (`e:` + 16 hexa, comme les
// formulaires de la page de l'équipe) et le rang MIME de la pièce. Le serveur retrouve le fil parmi ceux du dossier (base), relit le fil dans
// Gmail, y retrouve le message par son empreinte et la pièce par son rang, puis lit le contenu avec l'attachmentId que Gmail vient de rendre
// (il change d'une lecture à l'autre : jamais pris d'un client). Un message hors d'un fil connu du dossier, ou une pièce qui n'existe pas, est 404.
// Nom, type et taille viennent des métadonnées de Gmail, jamais de la requête.
//
// Ordre : session (401) ; entrées (400) ; fils du dossier (404) ; lecture du fil ; message et pièce (404) ; taille annoncée (413, sans lire le
// contenu) ; lecture ; taille constatée (413) ; réponse aux en-têtes sûrs (lib/pieces-jointes.ts).
import type { FilGmail, PieceJointe } from '../../connectors/gmail.ts';
import { PIECE_MAX_OCTETS, empreinteId, enTetesPiece } from './pieces-jointes.ts';
import type { Lecture } from './lecture-directe.ts';

export interface DependancesPiece {
  session(): Promise<string>; // adresse de la session, '' sans session
  autorise(adresse: string): boolean;
  filsDuDossier(dossierId: number): Promise<string[]>; // fils du dossier en base (dossiers_fils) ; vide : dossier inconnu
  lireFil(filId: string): Promise<Lecture<FilGmail>>; // Gmail, lecture seule
  lirePiece(messageId: string, attachmentId: string, max: number): Promise<Lecture<Uint8Array>>; // attachments.get, lecture seule
}

const REFUS = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const refus = (etat: string, status: number): Response => Response.json({ etat }, { status, headers: REFUS });

const DOSSIER = /^\d{1,9}$/;
const EMPREINTE = /^e:[0-9a-f]{16}$/;
const PARTIE = /^(r|\d{1,4}(\.\d{1,4}){0,9})$/;

export function creerGet(d: DependancesPiece): (req: Request) => Promise<Response> {
  return async (req) => {
    const adresse = await d.session();
    if (adresse === '' || !d.autorise(adresse)) return refus('erreur', 401);
    const q = new URL(req.url).searchParams;
    const dossier = q.get('dossier') ?? '';
    const fil = q.get('fil') ?? '';
    const message = q.get('message') ?? '';
    const partie = q.get('partie') ?? '';
    if (!DOSSIER.test(dossier) || !EMPREINTE.test(fil) || !EMPREINTE.test(message) || !PARTIE.test(partie)) return refus('requete_invalide', 400);

    const filId = (await d.filsDuDossier(Number(dossier))).find((f) => `e:${empreinteId(f)}` === fil);
    if (filId === undefined) return refus('introuvable', 404);
    const lu = await d.lireFil(filId);
    if (lu.etat !== 'ok') return refus('gmail_indisponible', lu.raison === 'non_configure' ? 503 : 502);
    const m = lu.valeur.messages.find((x) => `e:${empreinteId(x.id)}` === message);
    const piece: PieceJointe | undefined = m?.pieces?.find((p) => p.cle === partie);
    if (m === undefined || piece === undefined) return refus('introuvable', 404);
    if (piece.attachmentId === null) return refus('non_telechargeable', 404);
    if (piece.taille !== null && piece.taille > PIECE_MAX_OCTETS) return refus('trop_grande', 413);

    const c = await d.lirePiece(m.id, piece.attachmentId, PIECE_MAX_OCTETS);
    if (c.etat !== 'ok') return c.statut === 413 ? refus('trop_grande', 413) : refus('gmail_indisponible', c.raison === 'non_configure' ? 503 : 502);
    if (c.valeur.byteLength > PIECE_MAX_OCTETS) return refus('trop_grande', 413);

    const { enTetes } = enTetesPiece({ nom: piece.nom, type: piece.type, octets: c.valeur, telecharger: q.get('telecharger') === '1' });
    return new Response(enMorceaux(c.valeur), { status: 200, headers: enTetes });
  };
}

// Corps rendu en flux de morceaux de 64 Ko, pas en un bloc : sur Vercel, le plafond de 4,5 Mo d'une réponse ne vaut pas pour un corps streamé
// (documentation Vercel, functions/limitations). Effet réel sur un déploiement avec une pièce de plus de 4,5 Mo : à vérifier (voir le retour du lot).
export const MORCEAU_OCTETS = 64 * 1024;
export function enMorceaux(octets: Uint8Array): ReadableStream<Uint8Array> {
  let pos = 0;
  return new ReadableStream<Uint8Array>({
    pull(controleur) {
      if (pos >= octets.byteLength) return controleur.close();
      controleur.enqueue(octets.subarray(pos, pos + MORCEAU_OCTETS));
      pos += MORCEAU_OCTETS;
    },
  });
}
