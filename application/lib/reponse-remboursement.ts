// REMBOURSER-ET-PREVENIR-1225 (Simon, 2026-12-25) : la réponse à la cliente, montrée AVANT « Je valide », préparée au clic par le chemin ordinaire des réponses de l'équipe
// (lib/envoi-manuel.ts : conversation relue, brouillon Gmail, jamais deux réponses) et liée à la fiche. Elle attend : le passage ne l'envoie qu'une fois le remboursement fait et
// relu dans Shopify au même montant (core/remboursement.ts suiteReponse), que le service ou une personne l'ait fait. Rien de lié : la personne écrit elle-même, comme avant.
import type { Db } from '../../store/db.ts';
import { contenuActif } from '../../store/modeles.ts';
import { reponsesDesFiches } from '../../store/envois-manuels.ts';
import type { FicheLue } from '../../store/remboursements.ts';
import { rendreNouveauDe } from '../../core/modeles.ts';
import { euros } from '../../core/remboursement.ts';
import { conversationsDesDemandes } from './conversations-demandes.ts';
import { valeurFil } from './demandes-base.ts';
import { DOSSIER_MODELES_APP } from './dossier-modeles.ts';
import { annulerEnvoiManuel, depotEnvoiManuelReel, outilsEnvoiManuelReels, preparerEnvoiManuel } from './envoi-manuel.ts';

// Montant pas encore saisi : le mot tient sa place dans le texte et le formulaire le remplace à chaque frappe ; un texte qui le porte encore ne part jamais.
export const MONTANT_A_VENIR = '[montant]';
export interface ReponseProposee { fil: string; vu: number | null; vuFil: number | null; texte: string }
export interface ReponseDeFiche { proposee: ReponseProposee | null; liee: 'en_attente' | 'partie' | null }

// Texte de Brow.X « Remboursement effectué » (T41), modifiable dans Réponses types ; illisible : null, la personne écrit elle-même.
export async function texteRemboursement(db: Pick<Db, 'select'>, commande: string, centimes: number | null): Promise<string | null> {
  try {
    const md = await contenuActif(db, 'T41' as never, DOSSIER_MODELES_APP);
    const temoin = '0,00 €'; // le rendu contrôle le format d'un montant : un témoin, remplacé ensuite par le mot
    const rendu = rendreNouveauDe('T41' as never, md, { prenom: null, numero_commande: commande, objet_remboursement: `sur votre commande n° ${commande}`, montant_rembourse: centimes === null ? temoin : euros(centimes) } as never).corps;
    return centimes === null ? rendu.split(temoin).join(MONTANT_A_VENIR) : rendu;
  } catch {
    return null;
  }
}

// `sauf` : fiches dont l'exécuteur envoie déjà la confirmation (T53, T63) : jamais deux e-mails pour un remboursement.
export async function reponsesDeRemboursement(db: Db, fiches: readonly FicheLue[], boite: string | null, sauf: ReadonlySet<number>): Promise<Map<number, ReponseDeFiche>> {
  const m = new Map<number, ReponseDeFiche>();
  const reelles = fiches.filter((f) => !f.simulee);
  const liees = await reponsesDesFiches(db, reelles.map((f) => f.id)).catch(() => new Map()); // table absente (migration 0107 pas encore passée) : aucune
  const aProposer = reelles.filter((f) => f.etat === 'a_valider' && !sauf.has(f.id));
  const conversations = await conversationsDesDemandes(db, aProposer.map((f) => f.dossierId), boite).catch(() => new Map());
  for (const f of reelles) {
    const l = liees.get(f.id);
    const c = aProposer.includes(f) ? conversations.get(f.dossierId) : undefined;
    // Sans montant et sans règle à saisir ici, rien à annoncer : la somme relue ne pourrait pas être comparée.
    const texte = c?.filId == null || (f.montantProposeCentimes === null && f.regle !== 'sans_regle') ? null : await texteRemboursement(db, f.commande, f.montantProposeCentimes);
    m.set(f.id, {
      proposee: c?.filId == null || texte === null ? null : { fil: valeurFil(c.filId), vu: c.vu, vuFil: c.vuFil, texte },
      liee: l === undefined ? null : l.statut === 'envoye' ? 'partie' : l.statut === 'annule' || l.statut === 'echec' ? null : 'en_attente',
    });
  }
  return m;
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const instant = (v: string): number | undefined => (/^\d{1,15}$/.test(v) ? Number(v) : undefined);

// Au clic « Je valide », la fiche déjà validée : prépare la réponse vue. `non_demandee` : case décochée, ou fiche sans conversation.
export async function preparerReponseFiche(db: Db, f: FormData, d: { auteur: string; ficheId: number; dossierId: number }): Promise<'prete' | 'refusee' | 'non_demandee'> {
  if (champ(f, 'prevenir') !== 'oui' || champ(f, 'reponse_fil') === '') return 'non_demandee';
  const texte = champ(f, 'reponse_texte');
  if (texte.includes(MONTANT_A_VENIR)) return 'refusee';
  const vu = instant(champ(f, 'reponse_vu'));
  const vuFil = instant(champ(f, 'reponse_vu_fil'));
  const issue = await preparerEnvoiManuel(depotEnvoiManuelReel(db), outilsEnvoiManuelReels(process.env), {
    auteur: d.auteur, dossierId: d.dossierId, filId: champ(f, 'reponse_fil'), texte, ficheId: d.ficheId, ...(vu === undefined ? {} : { vu }), ...(vuFil === undefined ? {} : { vuFil }),
  }).catch(() => null);
  return issue?.issue === 'accepte' ? 'prete' : 'refusee';
}

// Validation annulée, fiche refusée ou close : la réponse qui l'annonçait n'a plus lieu d'être (au mieux ; sinon le passage l'annule, avec une exception).
export async function annulerReponseFiche(db: Db, d: { auteur: string; ficheId: number }): Promise<void> {
  try {
    const l = (await reponsesDesFiches(db, [d.ficheId])).get(d.ficheId);
    if (l === undefined || l.statut !== 'planifie' || l.dossierId === null) return;
    await annulerEnvoiManuel(depotEnvoiManuelReel(db), outilsEnvoiManuelReels(process.env), { auteur: d.auteur, dossierId: l.dossierId, id: l.id });
  } catch { /* le passage suivant tranche (suiteReponse : remboursement_abandonne) */ }
}
// Une réponse attend ce remboursement : « Je l'ai fait dans Shopify » lance un passage tout de suite.
export const reponseEnAttente = async (db: Pick<Db, 'select'>, ficheId: number): Promise<boolean> =>
  (await reponsesDesFiches(db, [ficheId]).catch(() => new Map())).get(ficheId)?.statut === 'planifie';
