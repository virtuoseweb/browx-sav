'use server';
// Server Actions des campagnes SAV (lot L9, docs/application.md §3), réservées à l'administration ; chacune relit la session côté serveur (une
// action se poste sans passer par la page). Les règles sont dans lib/campagnes.ts ; ici, seulement l'appel, le lancement d'un passage et le
// résultat rendu au navigateur (jamais le texte, jamais une adresse de cliente).
// - creer : sélection recalculée, case et nombre revérifiés, campagne écrite ; `relance` : passage `campagne` lancé tout de suite.
// - traiterCible : une cible `message` (le navigateur appelle cette action en boucle, avec une barre de progression).
// - terminer : fin d'une campagne `message`, UN passage `manuels` (la campagne passe `terminee` une seule fois, sans cible restante).
// - reprendreRelance : passage `campagne` relancé pour une campagne `relance` restée en cours (formulaire de /campagnes/<id>, redirection).
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import {
  ID_CAMPAGNE, codeCritere, controlerRelanceCampagne, creerCampagne, depotCampagneReel, depotCibleReel, depotRelanceCampagneReel, terminerCampagne, traiterCibleMessage,
} from '../../../lib/campagnes.ts';
import type { CodeRefusCampagne, IssueCible } from '../../../lib/campagnes.ts';
import { jetonDeclencheur, lancerPassage } from '../../../lib/declencheur.ts';
import { depotEnvoiManuelReel, outilsEnvoiManuelReels } from '../../../lib/envoi-manuel.ts';
import { journaliserRelanceCampagne, requeteCiblesDe, validerCriteres } from '../../../../store/campagnes.ts';
import { journaliserLancementManuel, noterIssueLancement, roleDe } from '../../../../store/reglages.ts';
import type { IssueLancement, Role } from '../../../../store/reglages.ts';

async function membre(): Promise<{ adresse: string; role: Role } | null> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  return role === null ? null : { adresse, role };
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const FIL_GMAIL = /^[0-9a-f]{16}$/;

export type IssueCreation =
  | { ok: true; id: number; type: 'message'; cibles: string[] }
  | { ok: true; id: number; type: 'relance'; lancement: IssueLancement | 'jeton_absent' }
  | { ok: false; code: CodeRefusCampagne | 'connexion' };

export async function creer(f: FormData): Promise<IssueCreation> {
  const m = await membre();
  if (m === null) return { ok: false, code: 'connexion' };
  let criteres;
  try {
    criteres = validerCriteres(Object.fromEntries(['flux', 'etat', 'route', 'motif', 'exception', 'du', 'au', 'commande'].map((k) => [k, champ(f, k)])));
  } catch (e) {
    const code = codeCritere(e);
    if (code === null) throw e;
    return { ok: false, code };
  }
  const nombre = /^\d{1,3}$/.test(champ(f, 'nombre')) ? Number(champ(f, 'nombre')) : null;
  const { db } = base();
  const r = await creerCampagne(depotCampagneReel(db), {
    role: m.role, auteur: m.adresse, type: champ(f, 'type'), criteres, confirme: champ(f, 'confirme') === 'oui', nombre,
    texte: champ(f, 'type') === 'message' ? champ(f, 'texte') : null,
    reclamation: champ(f, 'type') === 'message' && champ(f, 'reclamation') === 'oui', // voie B : gardée sur la campagne, jamais reposée par cible
  });
  if (!r.ok) return r;
  if (r.type === 'message') {
    return { ok: true, id: r.id, type: 'message', cibles: (await requeteCiblesDe(db, r.id)).map((c) => c.filId) };
  }
  // Relance : l'intention est déjà journalisée (ligne `campagne`, motif « demande ») ; l'appel part une fois, son issue est notée sur la même ligne.
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) return { ok: true, id: r.id, type: 'relance', lancement: 'jeton_absent' };
  const lancement = await lancerPassage(jeton, { mode: 'campagne', campagne: r.id });
  await noterIssueLancement(db, r.journalId, lancement);
  return { ok: true, id: r.id, type: 'relance', lancement };
}

export async function traiterCible(campagneId: number, filId: string, texte: string): Promise<IssueCible | { ok: false; code: 'connexion' | 'cible_inconnue' }> {
  const m = await membre();
  if (m === null) return { ok: false, code: 'connexion' };
  if (!ID_CAMPAGNE.test(String(campagneId)) || !FIL_GMAIL.test(filId) || typeof texte !== 'string') return { ok: false, code: 'cible_inconnue' };
  const { db } = base();
  return traiterCibleMessage(depotCibleReel(db, process.env), depotEnvoiManuelReel(db), outilsEnvoiManuelReels(process.env), {
    role: m.role, auteur: m.adresse, campagneId, filId, texte,
  });
}

export type IssueFin = { ok: true; lancement: IssueLancement | 'jeton_absent' | 'deja_lance' } | { ok: false; code: CodeRefusCampagne | 'connexion' };

export async function terminer(campagneId: number): Promise<IssueFin> {
  const m = await membre();
  if (m === null) return { ok: false, code: 'connexion' };
  if (!ID_CAMPAGNE.test(String(campagneId))) return { ok: false, code: 'campagne_inconnue' };
  const { db } = base();
  const r = await terminerCampagne(depotCibleReel(db), { role: m.role, campagneId });
  if (!r.ok) return r;
  if (!r.lancer) return { ok: true, lancement: 'deja_lance' };
  // UN passage `manuels` pour toute la campagne (journalisé comme l'envoi manuel du lot L6). Sans jeton : les messages attendent le planifié.
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) return { ok: true, lancement: 'jeton_absent' };
  const id = await journaliserLancementManuel(db, { auteur: m.adresse });
  const lancement = await lancerPassage(jeton, 'manuels');
  await noterIssueLancement(db, id, lancement);
  return { ok: true, lancement };
}

// Relance du passage `campagne` (admin) : contrôles (lib/campagnes.ts), intention journalisée (`campagne`, avant = « reprise »), appel GitHub une
// fois, issue notée sur la même ligne. Le passage refait tous les contrôles avant de décider (jamais deux réponses).
export async function reprendreRelance(f: FormData): Promise<void> {
  const m = await membre();
  if (m === null) redirect('/connexion');
  const brut = champ(f, 'campagne');
  if (!ID_CAMPAGNE.test(brut)) redirect('/campagnes');
  const id = Number(brut);
  const retour = `/campagnes/${id}`;
  const { db } = base();
  const c = await controlerRelanceCampagne(depotRelanceCampagneReel(db), { role: m.role, campagneId: id });
  if (!c.ok) redirect(`${retour}?refus=${c.code}`);
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) redirect(`${retour}?refus=jeton_absent`);
  const j = await journaliserRelanceCampagne(db, { auteur: m.adresse.trim().toLowerCase(), id, restantes: c.restantes });
  const lancement = await lancerPassage(jeton, { mode: 'campagne', campagne: id });
  await noterIssueLancement(db, j, lancement);
  redirect(`${retour}?relance=${lancement}`); // hors de tout try : redirect lève NEXT_REDIRECT
}
