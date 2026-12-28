'use server';
// Server Actions de l'envoi manuel (docs/application.md §3, lot L6). Chacune relit la session côté serveur (une action se poste sans passer par
// la page). Les règles (texte, réglages, fil, ordre des écritures) sont dans lib/envoi-manuel.ts ; ici, seulement l'appel, le lancement d'un
// passage `manuels` (réconciliation et envois manuels seulement : aucun fil n'est décidé, aucun curseur n'avance) et la redirection. L'application n'envoie rien.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { jetonDeclencheur, lancerPassage } from '../../../../lib/declencheur.ts';
import { causeRefusEnvoi } from '../../../../lib/demandes.ts';
import { annulerEnvoiManuel, depotEnvoiManuelReel, outilsEnvoiManuelReels, preparerEnvoiManuel } from '../../../../lib/envoi-manuel.ts';
import type { DocumentJoint } from '../../../../lib/envoi-manuel.ts';
import { estAttestation, lireAttestation } from '../../../../lib/attestations.ts';
import { DOSSIER_MODELES_APP } from '../../../../lib/dossier-modeles.ts';
import type { CleAttestation } from '../../../../lib/vocabulaire-factures.ts';
import { TYPES_DOCUMENT } from '../../../../../core/facture.ts';
import type { ModeFactures, TypeDocument } from '../../../../../core/facture.ts';
import { modeFactures } from '../../../../../store/factures.ts';
import { journaliserLancementManuel, noterIssueLancement, roleDe } from '../../../../../store/reglages.ts';
import { origineEnvoi, origineReponsePrete } from '../../../../lib/proposer-base.ts';
import { gabaritReponsePrete } from '../../../../../store/reponses-pretes-lues.ts';
import { TEXTE_PREREMPLI } from '../../../../lib/libelles.ts';
import { lireReponseBase } from '../../../../../store/connaissance.ts';

async function membre(): Promise<string> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  return adresse;
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const entier = (f: FormData, nom: string): number | null => {
  const v = champ(f, nom);
  return /^\d{1,9}$/.test(v) ? Number(v) : null;
};
// Refus dans l'URL : le code, et sa cause en catégorie fermée (lib/demandes.ts causeRefusEnvoi), jamais le détail brut.
const refusUrl = (retour: string, code: string, detail: string | null): string => {
  const cause = causeRefusEnvoi(code, detail);
  return `${retour}?refus=${code}${cause === null ? '' : `&cause=${cause}`}`;
};

// FACTURES-1219 : documents cochés dans « Joindre une facture ou un document » ; la correction ne vaut que pour la facture et le reçu.
function documentsJoints(f: FormData, mode: ModeFactures): DocumentJoint[] {
  const numero = champ(f, 'doc_commande').trim().toUpperCase();
  const types = f.getAll('doc_types').filter((t): t is TypeDocument => typeof t === 'string' && (TYPES_DOCUMENT as readonly string[]).includes(t));
  if (types.length === 0 || !/^#?[A-Z0-9-]{1,20}$/.test(numero)) return [];
  const court = (nom: string, max: number): string | null => champ(f, nom).trim().slice(0, max) || null;
  const correction = { nom: court('fac_nom', 120), societe: court('fac_societe', 120), adresse: court('fac_adresse', 300), tva: court('fac_tva', 40), remarque: court('fac_remarque', 300) };
  return [...new Set(types)].map((type) => ({ numero: numero.startsWith('#') ? numero : `#${numero}`, type, correction: type === 'facture' || type === 'recu' ? correction : {}, mode }));
}

// Un champ sans choix poste un fichier vide et sans nom : ignoré.
const fichiersChoisis = (f: FormData): Promise<{ nom: string; contenu: Uint8Array }[]> =>
  Promise.all(f.getAll('fichiers').filter((v): v is File => v instanceof File && v.name !== '').map(async (v) => ({ nom: v.name, contenu: new Uint8Array(await v.arrayBuffer()) })));

export async function repondre(f: FormData): Promise<void> {
  const auteur = await membre();
  const dossierId = entier(f, 'dossier');
  if (dossierId === null) redirect('/dossiers');
  const retour = `/dossiers/${dossierId}`;
  const { db } = base();
  // Lot K6 : origine recalculée ici contre le gabarit gardé de la ligne proposée (même dossier, non simulée) ; le formulaire ne poste qu'un id.
  const base_ = await origineEnvoi((id) => lireReponseBase(db, id), champ(f, 'proposition_base'), dossierId, champ(f, 'texte')).catch(() => 'humain' as const);
  // REPONSE-PRETE-1216 : envoi parti de la réponse préparée (telle quelle ou retouchée), recalculé contre son gabarit gardé.
  const origine = base_ !== 'humain' ? base_
    : await origineReponsePrete((id) => gabaritReponsePrete(db, id), champ(f, 'reponse_prete'), dossierId, champ(f, 'texte'), TEXTE_PREREMPLI).catch(() => 'humain' as const);
  const reels = outilsEnvoiManuelReels(process.env);
  const outils = reels === null ? null : { ...reels, attestationPdf: (cle: CleAttestation) => lireAttestation(cle, DOSSIER_MODELES_APP) };
  const issue = await preparerEnvoiManuel(depotEnvoiManuelReel(db), outils, {
    auteur, dossierId, filId: champ(f, 'fil'), texte: champ(f, 'texte'), origine, documents: documentsJoints(f, await modeFactures(db).catch((): ModeFactures => 'simple')),
    attestations: [...new Set(f.getAll('attestations').filter(estAttestation))],
    // DOCUMENTS-EQUIPE-1228 : fichiers choisis (contrôlés de nouveau par preparerEnvoiManuel) et documents de la liste de l'équipe, par leur numéro.
    fichiers: await fichiersChoisis(f),
    documentsEquipe: f.getAll('documents_equipe').filter((v): v is string => typeof v === 'string' && /^\d{1,9}$/.test(v)).map(Number),
    // Date du dernier message de la cliente que la page montrait (contre-revue U4) : un message d'elle plus récent refuse l'envoi.
    ...(/^\d{1,15}$/.test(champ(f, 'vu')) ? { vu: Number(champ(f, 'vu')) } : {}),
    // SUITE-EQUIPE-1221 : dernier message du fil que la page montrait ; notre réponse déjà partie, le message devient une suite.
    ...(/^\d{1,15}$/.test(champ(f, 'vu_fil')) ? { vuFil: Number(champ(f, 'vu_fil')) } : {}),
  });
  if (issue.issue === 'refus') redirect(refusUrl(retour, issue.code, issue.detail));
  revalidatePath('/', 'layout'); // la barre d'état et les pastilles du menu (layout) se relisent : sans cela, elles gardent l'état d'avant jusqu'au rechargement (lot L13) (la pastille Exceptions compte une suite planifiée)
  // Demande acceptée : un passage est lancé tout de suite ; sans jeton, la ligne attend le prochain passage planifié.
  const jeton = jetonDeclencheur(process.env);
  const depart = `&depart=${issue.departAu}`;
  // A-CONFIRMER-1225 : une réponse écrite depuis « À confirmer » y revient ; un refus mène toujours à la demande, qui dit sa cause.
  const partie = (etat: string): string => (champ(f, 'retour') === 'a-confirmer' ? `/remboursements?envoi=${etat}` : `${retour}?manuel=${etat}${depart}`);
  if (jeton === null) redirect(partie('attente_planifie'));
  const id = await journaliserLancementManuel(db, { auteur });
  const lancement = await lancerPassage(jeton, 'manuels');
  await noterIssueLancement(db, id, lancement);
  redirect(partie(lancement === 'accepte' ? 'planifie' : 'attente_planifie')); // hors de tout try : redirect lève NEXT_REDIRECT
}

export async function annuler(f: FormData): Promise<void> {
  const auteur = await membre();
  const dossierId = entier(f, 'dossier');
  const id = entier(f, 'id');
  if (dossierId === null) redirect('/dossiers');
  const retour = `/dossiers/${dossierId}`;
  if (id === null) redirect(`${retour}?refus=ligne_inconnue`);
  const issue = await annulerEnvoiManuel(depotEnvoiManuelReel(base().db), outilsEnvoiManuelReels(process.env), { auteur, dossierId, id });
  revalidatePath('/', 'layout'); // la barre d'état et les pastilles du menu (layout) se relisent : sans cela, elles gardent l'état d'avant jusqu'au rechargement (lot L13)
  // Déjà annulée (double clic, une autre équipière) : « déjà annulée », la vérité relue ; partie ou en train de partir : le refus et sa cause.
  redirect(issue.issue === 'refus' ? refusUrl(retour, issue.code, issue.detail) : `${retour}?manuel=annule${issue.deja === true ? '&deja=1' : ''}`);
}
