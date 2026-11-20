// Actions préparées par le service (H12 b, lot F) : règle PURE du clic, partagée par la fiche (components/fiche-geste.tsx : le bouton n'est dessiné que
// si le clic est permis, sinon la phrase dit pourquoi) et par les actions serveur (app/(app)/remboursements/commandes-geste.ts : même règle relue juste
// avant d'écrire). Un clic compte comme « texte vu » (core/gestes.ts porteReponseGeste) : il n'est permis que si la porte de la réponse qu'il fera partir
// est ouverte À CET INSTANT et si le service sait faire l'étape jusqu'au bout (preuves du lot 0, core/gestes.ts preuvesManquantes). Sinon rien n'est
// écrit. Une fiche DÉJÀ confirmée dont la porte se ferme ensuite (pause, envois depuis l'application coupés) attend sa réouverture, puis l'exécuteur
// relit tout avant d'agir ; coupée, elle revient à confirmer si rien n'a commencé (jobs/actions.ts avancerUnGeste). La fiche le dit (porteEnCours), jamais
// « Je m'en occupe » porte fermée. Refuser, « Plus lieu d'être », « trop tard » et « Je reprends la main » ne font rien partir : toujours permis.
import { constatFerme, etapeSuivante, porteReponseGeste, preuvesManquantes } from '../../core/gestes.ts';
import type { EtapeGeste, MotifPorte, PositionGeste, TypeGeste } from '../../core/gestes.ts';
import { ErreurModele, rendreNouveauDe } from '../../core/modeles.ts';

export interface ReglagesClic {
  position: PositionGeste | null; // null : réglage illisible en base
  arret: boolean;
  envoiManuelActif: boolean;
}
export type MotifClic = MotifPorte | 'position_illisible' | 'reglages_illisibles' | 'preuve_manquante' | 'reponse_non_montree';
export type ClicPermis = { permis: true } | { permis: false; motif: MotifClic };

// `confirmer` : clic sur une fiche à confirmer (étape = première étape du geste) ; `futurlog_fait` : constat qui fait partir la suite (T58, ou
// l'annulation dans Shopify après F6). `etape` : étape lue sur la fiche.
export function clicPermis(type: TypeGeste, etape: EtapeGeste | null, clic: 'confirmer' | 'futurlog_fait', r: ReglagesClic | null): ClicPermis {
  if (r === null) return { permis: false, motif: 'reglages_illisibles' };
  if (r.position === null) return { permis: false, motif: 'position_illisible' };
  const porte = porteReponseGeste(type, r.position, { arret: r.arret, envoiManuelActif: r.envoiManuelActif, envoiActif: false, modePassage: 'manuels', disjoncteurOuvert: true }, true);
  if (!porte.ouverte) return { permis: false, motif: porte.motif };
  if (etape === null) return { permis: false, motif: 'preuve_manquante' };
  const etapes: EtapeGeste[] = [etape];
  if (clic === 'futurlog_fait') {
    // Constat qui vaudrait « texte vu » d'une réponse que la fiche ne peut pas montrer en entier (T58 sans transporteur) : fermé, motif nommé.
    const ferme = constatFerme(etape, 'futurlog_fait');
    if (ferme !== null) return { permis: false, motif: ferme };
    let suite: EtapeGeste | null;
    try {
      suite = etapeSuivante(etape, 'futurlog_fait').etape;
    } catch {
      return { permis: false, motif: 'preuve_manquante' }; // étape sans constat : rien à faire partir
    }
    if (suite !== null) etapes.push(suite);
  }
  return etapes.some((e) => preuvesManquantes(e).length > 0) ? { permis: false, motif: 'preuve_manquante' } : { permis: true };
}

// Porte d'une fiche déjà confirmée (`confirme`) ou d'un constat posé et pas encore traité, À L'AFFICHAGE, sans les preuves (le clic est déjà donné) :
// ce que l'exécuteur relira au passage. `envoiManuel` : faux pour un constat (jobs/actions.ts avancerUnGeste le traite avant la porte de la réponse,
// seuls la pause et la position l'arrêtent).
export function porteEnCours(type: TypeGeste, r: ReglagesClic | null, envoiManuel: boolean): ClicPermis {
  if (r === null) return { permis: false, motif: 'reglages_illisibles' };
  if (r.position === null) return { permis: false, motif: 'position_illisible' };
  if (r.position === 'coupe') return { permis: false, motif: 'position_coupee' };
  if (r.arret) return { permis: false, motif: 'arret' };
  if (!envoiManuel) return { permis: true };
  const porte = porteReponseGeste(type, r.position, { arret: r.arret, envoiManuelActif: r.envoiManuelActif, envoiActif: false, modePassage: 'manuels', disjoncteurOuvert: true }, true);
  return porte.ouverte ? { permis: true } : { permis: false, motif: porte.motif };
}

// Ce que la fiche dit selon son état (lib/gestes-page.ts) : à confirmer → règle du clic ; en attente sans constat → constat « Futurlog a fait » ;
// confirmée → porte de la réponse à l'affichage ; constat posé pas encore traité → pause et position seulement ; simulée ou close → rien.
export function clicDeFiche(
  g: { type: TypeGeste; etape: EtapeGeste | null; etat: string; constat: string | null; simule: boolean }, r: ReglagesClic | null,
): ClicPermis | null {
  if (g.simule) return null;
  if (g.etat === 'a_confirmer') return clicPermis(g.type, g.etape, 'confirmer', r);
  if (g.etat === 'attente_futurlog' && g.constat === null) return clicPermis(g.type, g.etape, 'futurlog_fait', r);
  if (g.etat === 'confirme') return porteEnCours(g.type, r, true);
  if (g.etat === 'attente_futurlog') return porteEnCours(g.type, r, false);
  return null;
}

// Réponse à la cliente que la fiche montre AVANT le clic qui la fait partir (le clic vaut « texte vu »). Annulation à l'état 1 : aucune (T53 n'est pas
// encore planifiée, H12-T53-PLANIFICATION : la fiche de remboursement la montre comme modèle) ; changement d'adresse : T58, jamais rendable sur l'écran
// (transporteur inconnu), donc le constat qui la ferait partir est fermé (core/gestes.ts constatFerme).
export type QuandPart = 'clic' | 'constat' | 'remboursement';
export interface ReponseAttendue { code: 'T54' | 'T58' | 'T47' | 'T53'; quand: QuandPart }
export function reponseDeFiche(g: { type: TypeGeste; voie: string; etat: string; constat: string | null; simule: boolean }): ReponseAttendue | null {
  if (g.simule) return null;
  if (g.etat === 'a_confirmer' && g.voie === 'ticket_f6') return { code: 'T54', quand: 'clic' };
  if (g.etat === 'a_confirmer' && g.voie === 'ordercreate') return { code: 'T47', quand: 'clic' };
  if (g.etat === 'attente_futurlog' && g.constat === null && g.type === 'adresse') return { code: 'T58', quand: 'constat' };
  return null;
}

// Texte rendu comme l'exécuteur le rendra (jobs/actions.ts : version active du modèle, n° de commande, transporteur relu), sans le prénom (gardé
// haché seulement ; ajouté à l'envoi quand il est sûr). `transporteur` : T58 sans transporteur connu à l'état 1 (suite H12-T58-TRANSPORTEUR).
export type ReponseRendue = { etat: 'ok'; texte: string; quand: QuandPart } | { etat: 'transporteur' | 'illisible'; quand: QuandPart };
export async function rendreReponseGeste(
  r: ReponseAttendue, commande: string, source: (code: ReponseAttendue['code']) => Promise<string>, montant: string | null = null,
): Promise<ReponseRendue> {
  try {
    const md = await source(r.code);
    const texte = rendreNouveauDe(r.code, md, { prenom: null, numero_commande: commande, transporteur: null, montant_rembourse: montant }).corps;
    return { etat: 'ok', texte, quand: r.quand };
  } catch (e) {
    if (e instanceof ErreurModele && r.code === 'T58' && e.code === 'variable_manquante') return { etat: 'transporteur', quand: r.quand };
    return { etat: 'illisible', quand: r.quand };
  }
}
