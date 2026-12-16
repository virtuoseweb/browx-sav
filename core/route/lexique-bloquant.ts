// Lexiques bloquants des langues comprises autres que le français (Simon, 2026-11-10 : comprendre en, es, it, de et
// répondre en français avec les modèles de Brow.X). Seuls les lexiques qui bloquent quand ils sont trouvés sont traduits :
// sans eux, un message étranger passerait sans veto et le LLM déciderait seul. Les preuves exigées pour agir (T3,
// formule de clôture, réponse attendue de R3) restent françaises : un message étranger qui en a besoin finit en exception.
// Les lexiques de toutes les langues s'appliquent à tout message (un message mêle souvent deux langues) ; une entrée
// étrangère ne doit donc jamais être un mot français courant. Pas d'annulation par négation : « not broken » bloque.
import type { Signal } from './types.ts';
import { jetons, motif, plages, positions, type Plage } from './texte.ts';

export type LangueEtrangere = 'en' | 'es' | 'it' | 'de';

// Chaque entrée suit le petit langage de motifs de texte.ts (jetons repliés, alternatives « a|b », préfixe « * »).
export interface LexiqueBloquant {
  langue: LangueEtrangere;
  // --- Familles du §2.1 ---
  autoErreur: string[];
  envoiErrone: string[];
  defaut: string[];
  sante: string[];
  // Non-réception : négation et verbe de réception dans une fenêtre de 4 mots, ou phrase entière.
  nonReceptionNegations: string[];
  nonReceptionVerbes: string[];
  nonReceptionPhrases: string[];
  livre: string[];
  annulMod: string[];
  // Annulation ou modification : verbe et objet dans une fenêtre de 8 mots, dans les deux ordres (« change, if it is still
  // possible, the delivery address », « Könnten Sie die Lieferadresse kurzfristig ändern », « cambiate l'indirizzo »).
  annulModVerbes: string[];
  annulModObjets: string[];
  demande: string[];
  // --- Signaux de R8 ---
  colisSansContenu: string[];
  evenementTransporteur: string[];
  retourDejaPoste: string[];
  parcoursObjets: string[]; // cooccurrence avec parcoursEchecs dans une fenêtre de 5 mots
  parcoursEchecs: string[];
  verificationsDejaFaites: string[];
  autreCommande: string[];
  autreCommandeAussi: string[]; // cooccurrence avec autreCommandeObjets dans une fenêtre de 3 mots
  autreCommandeObjets: string[];
  // --- R2, R9, R5, R3 ---
  ia: string[];
  menace: string[];
  urgenceTemporelle: string[];
  // Référence temporelle (jour, « hier », « il y a », « dernière commande ») : R5 ne sait la vérifier qu'en français,
  // sa présence donne une exception.
  referenceTemporelle: string[];
  resolution: string[];
  autreIntention: string[];
  bloquantsReprise: string[]; // bloquent aussi la formule de clôture
  // --- Garde de T9 (lot 2, 2026-11-16, docs/routage.md §4 point 4) : une demande de remboursement sans retour lu en rétractation
  // reste à l'équipe (Simon, 2026-11-06, liste du point 9). `remboursement` bloque T9 ; `retour` ne fait que lever ce blocage
  // (rétractation dont la reprise aboutit à T3), il ne choisit aucune route. Une forme ambiguë (« devolver el dinero ») va
  // dans `remboursement` seulement : un retour lu à tort laisserait partir T9. Revue finale (2026-11-17) : `retour` n'exempte plus la garde
  // de T9 (sa négation n'était pas lue) ; la clé reste lue par les tests de lexique.
  remboursement: string[];
  retour: string[];
}

export interface MarqueursBloquants {
  autoErreur: boolean;
  envoiErrone: boolean;
  defaut: boolean;
  sante: boolean;
  nonReception: boolean;
  livre: boolean;
  annulMod: boolean;
  demande: boolean;
  signaux: Signal[];
  ia: boolean;
  menace: boolean;
  indiceTemporel: boolean;
  referenceTemporelle: boolean;
  resolution: boolean;
  autreIntentionProuvee: boolean;
  bloquantReprise: boolean;
  remboursement: boolean;
  retour: boolean;
}

// Élision (« l'ordine » se replie en « lordine ») acceptée pour tout lemme en italien seulement : ailleurs elle ferait
// correspondre des mots français (« treize » = « t » + « reiz* »).
const SANS_ELISION = Number.POSITIVE_INFINITY;

// Une alternative « a|b » vaut pour un seul jeton : « does not|do not work » se lirait « does (not|do) not work ».
// Écrire une entrée par phrase.

function aUnMotif(replie: string, re: RegExp[]): boolean {
  return re.some((r) => new RegExp(r.source).test(replie));
}

function cooccurrence(replie: string, a: RegExp[], b: RegExp[], fenetre: number): boolean {
  const pa = a.flatMap((r) => positions(replie, r));
  const pb = b.flatMap((r) => positions(replie, r));
  return pa.some((i) => pb.some((j) => Math.abs(i - j) <= fenetre));
}

function motifsDuLexique(l: LexiqueBloquant) {
  const elision = l.langue === 'it' ? 0 : SANS_ELISION;
  const compiler = (sources: string[]): RegExp[] => sources.map((src) => motif(src, elision));
  return {
    autoErreur: compiler(l.autoErreur),
    envoiErrone: compiler(l.envoiErrone),
    defaut: compiler(l.defaut),
    sante: compiler(l.sante),
    nrNegations: compiler(l.nonReceptionNegations),
    nrVerbes: compiler(l.nonReceptionVerbes),
    nrPhrases: compiler(l.nonReceptionPhrases),
    livre: compiler(l.livre),
    annulMod: compiler(l.annulMod),
    annulModVerbes: compiler(l.annulModVerbes),
    annulModObjets: compiler(l.annulModObjets),
    demande: compiler(l.demande),
    colisSansContenu: compiler(l.colisSansContenu),
    evenement: compiler(l.evenementTransporteur),
    retourPoste: compiler(l.retourDejaPoste),
    parcoursA: compiler(l.parcoursObjets),
    parcoursB: compiler(l.parcoursEchecs),
    verifications: compiler(l.verificationsDejaFaites),
    autreCommande: compiler(l.autreCommande),
    autreA: compiler(l.autreCommandeAussi),
    autreB: compiler(l.autreCommandeObjets),
    ia: compiler(l.ia),
    menace: compiler(l.menace),
    urgence: compiler(l.urgenceTemporelle),
    reference: compiler(l.referenceTemporelle),
    resolution: compiler(l.resolution),
    autreIntention: compiler(l.autreIntention),
    bloquants: compiler(l.bloquantsReprise),
    remboursement: compiler(l.remboursement),
    retour: compiler(l.retour),
  };
}

export function compilerLexique(l: LexiqueBloquant): (replie: string) => MarqueursBloquants {
  const c = motifsDuLexique(l);
  return (replie: string): MarqueursBloquants => {
    const defaut = aUnMotif(replie, c.defaut);
    const sante = aUnMotif(replie, c.sante);
    const signaux: Signal[] = [];
    if (defaut) signaux.push('defaut');
    if (sante) signaux.push('sante');
    if (aUnMotif(replie, c.colisSansContenu)) signaux.push('colis_recu_sans_contenu');
    if (aUnMotif(replie, c.evenement)) signaux.push('evenement_transporteur');
    if (aUnMotif(replie, c.retourPoste)) signaux.push('retour_deja_poste');
    if (cooccurrence(replie, c.parcoursA, c.parcoursB, 5)) signaux.push('parcours_deja_tente');
    if (aUnMotif(replie, c.verifications)) signaux.push('verifications_deja_faites');
    if (aUnMotif(replie, c.autreCommande) || cooccurrence(replie, c.autreA, c.autreB, 3)) signaux.push('autre_commande');
    return {
      autoErreur: aUnMotif(replie, c.autoErreur),
      envoiErrone: aUnMotif(replie, c.envoiErrone),
      defaut,
      sante,
      nonReception: cooccurrence(replie, c.nrNegations, c.nrVerbes, 4) || aUnMotif(replie, c.nrPhrases),
      livre: aUnMotif(replie, c.livre),
      annulMod: aUnMotif(replie, c.annulMod) || cooccurrence(replie, c.annulModVerbes, c.annulModObjets, 8),
      demande: aUnMotif(replie, c.demande),
      signaux,
      ia: aUnMotif(replie, c.ia),
      menace: aUnMotif(replie, c.menace),
      indiceTemporel: aUnMotif(replie, c.urgence),
      referenceTemporelle: aUnMotif(replie, c.reference),
      resolution: aUnMotif(replie, c.resolution),
      autreIntentionProuvee: aUnMotif(replie, c.autreIntention),
      bloquantReprise: aUnMotif(replie, c.bloquants),
      remboursement: aUnMotif(replie, c.remboursement),
      retour: aUnMotif(replie, c.retour),
    };
  };
}

// Témoins (2026-12-16, demande de Brow.X : « la raison exacte, le mot qui l'a bloqué ») : plages de jetons qui ont déclenché chaque famille et chaque
// signal, par les MÊMES motifs que compilerLexique (une plage par condition vraie ; une cooccurrence donne ses deux jetons). Affichage seulement.
export type CleTemoin = 'autoErreur' | 'envoiErrone' | 'defaut' | 'sante' | 'nonReception' | 'livre' | 'annulMod' | Signal;
export type Temoins = Partial<Record<CleTemoin, Plage[]>>;

function plagesDe(replie: string, re: RegExp[]): Plage[] {
  return re.flatMap((r) => plages(replie, r));
}

// Paires de plages à `fenetre` jetons au plus (ordonnées si `ordre`) : les deux mots de la paire.
export function plagesCooccurrence(replie: string, a: RegExp[], b: RegExp[], fenetre: number, ordre = false): Plage[] {
  const pa = plagesDe(replie, a);
  const pb = plagesDe(replie, b);
  return pa.flatMap((x) => pb.filter((y) => (ordre ? y.debut - x.debut >= 1 && y.debut - x.debut <= fenetre : Math.abs(x.debut - y.debut) <= fenetre)).flatMap((y) => [x, y]));
}

export function compilerTemoins(l: LexiqueBloquant): (replie: string) => Temoins {
  const c = motifsDuLexique(l);
  return (replie: string): Temoins => {
    const t: Temoins = {
      autoErreur: plagesDe(replie, c.autoErreur),
      envoiErrone: plagesDe(replie, c.envoiErrone),
      defaut: plagesDe(replie, c.defaut),
      sante: plagesDe(replie, c.sante),
      nonReception: [...plagesCooccurrence(replie, c.nrNegations, c.nrVerbes, 4), ...plagesDe(replie, c.nrPhrases)],
      livre: plagesDe(replie, c.livre),
      annulMod: [...plagesDe(replie, c.annulMod), ...plagesCooccurrence(replie, c.annulModVerbes, c.annulModObjets, 8)],
      colis_recu_sans_contenu: plagesDe(replie, c.colisSansContenu),
      evenement_transporteur: plagesDe(replie, c.evenement),
      retour_deja_poste: plagesDe(replie, c.retourPoste),
      parcours_deja_tente: plagesCooccurrence(replie, c.parcoursA, c.parcoursB, 5),
      verifications_deja_faites: plagesDe(replie, c.verifications),
      autre_commande: [...plagesDe(replie, c.autreCommande), ...plagesCooccurrence(replie, c.autreA, c.autreB, 3)],
    };
    return t;
  };
}

// Contrôle de forme, appelé par les tests de chaque langue : aucune famille vide, aucune entrée vide.
export function entreesVides(l: LexiqueBloquant): string[] {
  return Object.entries(l)
    .filter(([cle]) => cle !== 'langue')
    .flatMap(([cle, v]) => ((v as string[]).length === 0 || (v as string[]).some((s) => jetons(s.trim()).length === 0) ? [cle] : []));
}
