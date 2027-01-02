// Carte « Le service aurait… » (lib/simulation-carte.ts) : modèle de vue construit depuis des cartes synthétiques et les vrais fichiers de modèles
// (templates/). Réponse rendue, réclamation rendue, « laissée » avec sa raison, modèle pas encore ouvert, variables non lues visibles, relance en jours
// ouvrés, décision réelle (ce qui est parti), comparaison, avis de la personne. Aucun code ne passe dans un mot d'équipe.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { cartesAVerifier } from '../../store/mesure-juge.ts';
import { versionsCourantes } from '../../store/mesure-simulations.ts';
import type { CarteLue, LigneMesureSimulation } from '../../store/revue-simulations.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { explicationDe } from './explications-motifs.ts';
import { ajouterJoursOuvres, carteVue, echantillonDe } from './simulation-carte.ts';
import { CARTE, ECARTS_EQUIPE, libelleVariableCarte } from './vocabulaire-simulations.ts';
import type { CarteVue, Geste, SegmentRendu } from './simulation-carte.ts';

const md = (f: string): string => readFileSync(new URL(`../../templates/${f}`, import.meta.url), 'utf8');
const MODELES: Record<string, string | null> = {
  T1: md('client-colisee-en-attente.fr.md'), T3: md('client-retractation-retour.fr.md'), T6: md('client-livre-non-recu-numero.fr.md'), T11: md('client-colis-en-acheminement.fr.md'),
  F1: md('futurlog-ticket-reclamation.md'), F5: md('futurlog-livre-non-recu-relance.md'), T4: md('client-erreur-produit-justificatifs.fr.md'), T7: md('client-livre-non-recu-verifications.fr.md'), T66: md('client-delai-reclamation.fr.md'),
};
const texte = (segs: SegmentRendu[] | null): string => (segs ?? []).map((s) => ('texte' in s ? s.texte : s.valeur ?? `{${s.variable}}`)).join('');
const corps = (g: Geste): string => texte(g.texte?.corps ?? null);

let n = 0;
const carte = (p: Partial<CarteLue> = {}): CarteLue => ({
  cible: { genre: 'simulation', id: ++n }, filId: 'f', messageGmail: 'm', le: new Date('2026-11-13T09:00:00Z'), rang: 1, contexteEquipeRetire: false, versionRouteur: 'v1', route: 'modele_brow_x',
  routeAujourdhui: 'modele_brow_x', codeMessage: 'T1', actions: [], motif: 'modele', regle: 'R4, R13 d', urgente: false, flux: 'flux_1', intentionA: 'suivi_colis', intentionB: 'suivi_colis',
  numeroRetenu: '#15400', prenomPresent: true, variante: null, etape: 'table', signaux: [], familles: [], identiteConfirmee: true, clientConnu: null, retrouvePar: null,
  categorieFormulaire: null, sansClassifieur: false, agi: { envoye: false, ticket: false, brouillon: false }, reponseEquipeLe: new Date('2026-11-13T10:00:00Z'), reponseEquipe: true, reponseEquipeGmailId: 'f-e1',
  concordance: null, avis: [], ...p,
});
const ligneMesure = (id: number): LigneMesureSimulation => ({
  cible: { genre: 'simulation', id: 1000 + id }, filId: `f${id}`, dossierId: id, flux: 'flux_1', route: 'modele_brow_x', codeMessage: 'T1', actions: [], regle: 'R4', motif: 'm', version: 'v2', rang: 1,
  le: new Date('2026-11-14T10:00:00Z'), avis: [], concordance: null,
});
const vue = (c: CarteLue, moi = 'moi@exemple.test'): CarteVue => carteVue(c, MODELES, moi);

describe('réponse rendue', () => {
  it('T1 : la phrase d\'action, le texte du modèle, le prénom non lu visible, rien n\'est parti', () => {
    const v = vue(carte());
    assert.equal(v.headline, 'Le service aurait répondu : colis en attente chez le transporteur.');
    assert.equal(v.laissee, false);
    assert.equal(v.gestes.length, 1);
    const g = v.gestes[0]!;
    assert.match(corps(g), /^Bonjour \{prenom\},\n\nMerci pour votre message\./);
    const prenom = g.texte!.corps.find((s) => 'variable' in s && s.variable === 'prenom');
    assert.deepEqual(prenom, { variable: 'prenom', libelle: prenom && 'libelle' in prenom ? prenom.libelle : '', valeur: null });
    assert.equal(g.texte!.objet, null, 'réponse dans le fil : pas d\'objet propre');
    assert.equal(v.sortie, 'Rien n’est parti : c’est une simulation.');
    assert.equal(v.titre, 'Ce que le service aurait fait');
  });
  it('T66 (point d\'avancement d\'une réclamation, hors des réponses attendues d\'un avis) : une réponse rendue, en mots d\'équipe, sans code', () => {
    const v = vue(carte({ codeMessage: 'T66', flux: 'flux_1', variante: 'F1' }));
    assert.equal(v.headline, 'Le service aurait répondu : réclamation en cours : point d’avancement.');
    assert.equal(v.gestes.length, 1);
    assert.equal(v.gestes[0]!.genre, 'reponse');
    assert.match(corps(v.gestes[0]!), /^Bonjour \{prenom\},/);
    assert.deepEqual(trouverMotsInterdits(v.headline).map((m) => m.mot), []);
  });
  it('sans prénom utilisable : « Bonjour, » (même règle que l\'envoi)', () => {
    const g = vue(carte({ prenomPresent: false })).gestes[0]!;
    assert.match(corps(g), /^Bonjour,\n\nMerci/);
    assert.ok(!g.texte!.corps.some((s) => 'variable' in s && s.variable === 'prenom'));
  });
  it('le n° de commande retenu est posé, un n° invalide reste une variable non lue (jamais inventé)', () => {
    const t3 = vue(carte({ codeMessage: 'T3', flux: 'flux_2', numeroRetenu: '#15400' })).gestes[0]!;
    assert.match(corps(t3), /#15400/);
    const sans = vue(carte({ codeMessage: 'T3', numeroRetenu: 'x<script>' })).gestes[0]!;
    assert.doesNotMatch(corps(sans), /script/);
    assert.match(corps(sans), /\{numero_commande\}/);
  });
  it('T3 sans n° : la phrase de la variante remplace la ligne du n° (comme core/modeles.ts)', () => {
    const g = vue(carte({ codeMessage: 'T3', variante: 'sans_numero', numeroRetenu: null })).gestes[0]!;
    assert.doesNotMatch(corps(g), /\{numero_commande\}/);
  });
  it('T11 : le lien de suivi, que la base ne garde pas, reste visible comme non lu', () => {
    const g = vue(carte({ codeMessage: 'T11' })).gestes[0]!;
    const lien = g.texte!.corps.find((s) => 'variable' in s && s.variable === 'lien_suivi');
    assert.ok(lien && 'valeur' in lien && lien.valeur === null);
  });
  it('pièces jointes : T4 et T7 le disent, T7 selon le transporteur (non lu)', () => {
    assert.match(vue(carte({ codeMessage: 'T4' })).gestes[0]!.texte!.pieces[0]!, /attestation/);
    assert.match(vue(carte({ codeMessage: 'T7' })).gestes[0]!.texte!.pieces[0]!, /selon le transporteur/);
  });
  it('modèle illisible : dit qu\'il l\'est, aucun texte supposé', () => {
    const v = carteVue(carte({ codeMessage: 'T1' }), { T1: null }, 'moi@exemple.test');
    assert.equal(v.gestes[0]!.illisible, true);
    assert.equal(v.gestes[0]!.texte, null);
    assert.equal(carteVue(carte({ codeMessage: 'T1' }), { T1: 'pas de bloc de code' }, 'moi@exemple.test').gestes[0]!.illisible, true);
  });
});

describe('réclamation Futurlog et relance', () => {
  const f1 = carte({ route: 'flux_1_A2', routeAujourdhui: 'flux_1_A2', codeMessage: null, actions: ['F1'] });
  it('F1 : le sujet et la description rendus, le n° de commande sans # ; le n° de suivi non lu', () => {
    const v = vue(f1);
    assert.equal(v.headline, 'Le service aurait ouvert une réclamation chez Futurlog : colis immobile.');
    const g = v.gestes[0]!;
    assert.equal(g.genre, 'reclamation');
    assert.equal(texte(g.texte!.objet), '15400 - Où est le colis ?');
    assert.match(corps(g), /FAIRE UNE RECLAMATION/);
    assert.match(corps(g), /Numéro de commande : 15400\nN° de suivi : \{tracking_number\}/);
  });
  // Décision de Brow.X du 2026-11-30 (remplace H10 c) : relance par le service tous les 5 jours sans réponse ; la carte ne promet aucune date.
  it('réclamation : relance de Futurlog par le service tous les 5 jours (2026-11-30), aucune date ; seulement avec une réclamation', () => {
    assert.match(vue(f1).relance ?? '', /^Relance de Futurlog par le service/);
    assert.match(vue(f1).relance ?? '', /tous les 5 jours/);
    assert.match(vue(f1).relance ?? '', /revient à l’équipe/);
    assert.doesNotMatch(vue(f1).relance ?? '', /Aucune relance planifiée/, 'H10 c remplacé');
    assert.doesNotMatch(vue(f1).relance ?? '', /clic|bouton/, 'aucun bouton ne relance Futurlog : la carte ne le promet pas');
    assert.doesNotMatch(vue(f1).relance ?? '', /novembre|jours ouvrés/);
    assert.equal(vue(carte()).relance, null);
  });
  it('ajouterJoursOuvres : week-end et jour férié sautés (10 novembre 2026, mardi + 1 = mercredi 11 férié, donc jeudi 12)', () => {
    const j = (d: Date) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(d);
    assert.equal(j(ajouterJoursOuvres(new Date('2026-11-13T09:00:00Z'), 4)), '2026-11-19');
    assert.equal(j(ajouterJoursOuvres(new Date('2026-11-10T09:00:00Z'), 1)), '2026-11-12');
  });
  it('F5 : la relance reprend l\'objet en tête du message', () => {
    const g = vue(carte({ route: 'flux_4', routeAujourdhui: 'flux_4', codeMessage: null, actions: ['F5'] })).gestes[0]!;
    assert.equal(g.genre, 'relance');
    assert.equal(g.texte!.objet, null);
  });
});

describe('laissée, rien, décision réelle', () => {
  it('exception : « il vous l\'aurait laissée », la raison en mots d\'équipe, l\'étape où il s\'est arrêté, aucun geste', () => {
    const v = vue(carte({ route: 'exception', routeAujourdhui: 'exception', codeMessage: null, motif: 'texte_a_lire_pieces', regle: 'R12 e, R2.2', etape: 'piece_jointe' }));
    assert.equal(v.headline, 'Le service vous l’aurait laissée.');
    assert.equal(v.laissee, true);
    assert.deepEqual(v.gestes, []);
    assert.ok(v.pourquoi.includes('Je vous la laisse : photos à regarder.'));
    assert.equal(v.arret, explicationDe('texte_a_lire_pieces')!.arret); // POURQUOI-1216 : la cause exacte, plus l'étape seule
    assert.ok(v.pourquoi.some((p) => p === 'Texte lu et pièces jointes.'));
  });
  it('motif inconnu : aucun mot inventé et aucun code affiché', () => {
    const v = vue(carte({ route: 'exception', routeAujourdhui: 'exception', codeMessage: null, motif: 'motif_jamais_vu', regle: 'R99', etape: 'etape_jamais_vue' }));
    assert.equal(v.arret, null);
    assert.deepEqual(v.pourquoi, []);
  });
  it('modèle pas encore ouvert (T2, T4, T9... bloqués aujourd\'hui) : laissée, avec ce qu\'il aurait préparé une fois autorisé', () => {
    const v = vue(carte({ route: 'flux_2', routeAujourdhui: 'exception', codeMessage: 'T4', motif: 'm' }));
    assert.equal(v.laissee, true);
    assert.equal(v.gestesSiAutorise, true);
    assert.equal(v.gestes.length, 1);
    assert.ok(v.pourquoi.some((p) => /pas encore ouvert/.test(p)));
  });
  it('aucune action : « n\'aurait rien fait »', () => {
    const v = vue(carte({ route: 'aucune_action', routeAujourdhui: 'aucune_action', codeMessage: null, motif: 'cloture_formule' }));
    assert.equal(v.headline, 'Le service n’aurait rien fait.');
    assert.equal(v.rien, true);
  });
  it('rang 2 et plus : « simulé sans vos réponses précédentes » ; rang 1 : non', () => {
    assert.equal(vue(carte({ rang: 2, contexteEquipeRetire: true })).sansReponsesPrecedentes, true);
    assert.equal(vue(carte({ rang: 2, contexteEquipeRetire: true })).rangPhrase, 'Réponse n° 2 de votre équipe');
    assert.equal(vue(carte({ rang: 1 })).sansReponsesPrecedentes, false);
  });
  it('rang ouvert (rang 2 sans réponse de l\u2019équipe) : jamais « Réponse n° 2 de votre équipe »', () => {
    const v = vue(carte({ rang: 2, contexteEquipeRetire: true, reponseEquipeLe: null }));
    assert.equal(v.rangPhrase, 'Dernier message de la cliente, pas encore de réponse de votre équipe');
    assert.equal(vue(carte({ rang: 2, contexteEquipeRetire: true, reponseEquipeLe: new Date('2026-11-13T09:00:00Z') })).rangPhrase, 'Réponse n° 2 de votre équipe');
  });
  it('décision réelle : verbes au passé, ce qui est vraiment parti, pas de mention de simulation', () => {
    const d = carte({ cible: { genre: 'decision', id: 7 }, rang: null, agi: { envoye: true, ticket: true, brouillon: false }, route: 'flux_1_A2', routeAujourdhui: 'flux_1_A2', codeMessage: 'T2', actions: ['F1'] });
    const v = vue(d);
    assert.equal(v.titre, 'Ce que le service a décidé');
    assert.match(v.headline, /^Le service a répondu/);
    assert.equal(v.sortie, 'Une réponse est partie à la cliente. Une réclamation a été ouverte chez Futurlog.');
    assert.equal(v.sansReponsesPrecedentes, false);
    assert.equal(v.cle, 'decision-7');
    assert.equal(vue(carte({ cible: { genre: 'decision', id: 8 }, agi: { envoye: false, ticket: false, brouillon: false } })).sortie, 'Rien n’est parti : le service a observé.');
  });
});

describe('faits, comparaison, avis', () => {
  it('faits : sujet des deux lecteurs, n° retenu, identité, signal ; ni code ni texte', () => {
    const v = vue(carte({ signaux: ['defaut'], familles: ['livreNonRecu'], identiteConfirmee: false, numeroRetenu: null }));
    assert.ok(v.faits.includes('Sujet lu par les deux lecteurs : suivi de colis.'));
    assert.ok(v.faits.includes('Aucun n° de commande retenu.'));
    assert.ok(v.faits.includes('Identité de la cliente non confirmée.'));
    assert.ok(v.faits.includes('Signal dans le message : défaut signalé.'));
    assert.ok(v.faits.includes('Le message parle aussi de livré non reçu.'));
  });
  it('lot L0 : aucun n° cité mais une commande unique retrouvée par l\'adresse : la carte le dit, jamais « Aucun n° de commande retenu »', () => {
    const v = vue(carte({ numeroRetenu: null, retrouvePar: 'adresse', commandesRetrouvees: ['#15300'] }));
    assert.ok(v.faits.includes('Commande retrouvée par l’adresse e-mail : n° #15300.'));
    assert.ok(!v.faits.includes('Aucun n° de commande retenu.'));
    for (const p of [{ retrouvePar: 'adresse', commandesRetrouvees: ['#15300', '#15301'] }, { retrouvePar: 'nom', commandesRetrouvees: ['#15300'] }, { retrouvePar: 'adresse', commandesRetrouvees: [] }, { retrouvePar: null }]) {
      assert.ok(vue(carte({ numeroRetenu: null, ...p })).faits.includes('Aucun n° de commande retenu.'), JSON.stringify(p));
    }
    assert.ok(vue(carte({ numeroRetenu: '#15400', retrouvePar: 'adresse', commandesRetrouvees: ['#15300'] })).faits.includes('N° de commande retenu : #15400.'));
  });
  it('lectures divergentes : les deux sujets nommés', () => {
    assert.ok(vue(carte({ intentionA: 'suivi_colis', intentionB: 'facture' })).faits.some((f) => /deux sujets/.test(f)));
  });
  const conc = (ecart: 'concordant' | 'ticket_en_trop', processusEquipe: string | null = 'suivi_info') =>
    ({ processusEquipe, intentionTraitee: 'suivi_colis', confiance: 'haute', verdictJuge: 'meme_processus', ecart, reponseEquipeLe: null, jugeLe: new Date(), gravite: null, causeGravite: null, courante: true });
  // Revue UX : « vous avez fait X / le service aurait fait Y / écart », jamais l'écart seul.
  it('comparaison : ce qu\'a fait l\'équipe (processus du juge, en mots), ce que le service aurait fait, l\'écart ; rien sans concordance écrite', () => {
    assert.equal(vue(carte()).comparaison, null);
    const v = vue(carte({ codeMessage: 'T1', actions: ['F1'], concordance: conc('ticket_en_trop') }));
    assert.deepEqual(v.comparaison, {
      equipe: 'Votre équipe a donné des nouvelles du colis.', service: 'Le service aurait répondu : colis en attente chez le transporteur.',
      ecart: 'Le service aurait ouvert une réclamation que votre équipe ne semble pas avoir ouverte (déduit : Futurlog ne se lit pas).', controle: null,
    });
    assert.equal(vue(carte({ concordance: conc('concordant', null) })).comparaison!.equipe, 'Ce que votre équipe a fait n’a pas pu être lu.');
  });
  // Juge v2 (H12 e, lot J5 partiel) : phrase de contrôle sous l'écart, selon la gravité et l'avis.
  it('contrôle : grave sans avis demande un avis ; grave avec avis, rien ; bénigne le dit ; rien pour même issue, laissé, non comparable', () => {
    const g = (gravite: string, avis: unknown[] = [], cause = gravite === 'divergence_benigne' ? 'question_de_plus' : 'reponse_a_cote') =>
      vue(carte({ codeMessage: 'T1', concordance: { ...conc('concordant'), gravite: gravite as never, causeGravite: cause as never }, avis: avis as never })).comparaison!.controle;
    assert.equal(g('divergence_grave'), CARTE.controleGrave);
    assert.equal(g('divergence_grave', [{ auteur: 'autre@b.test', verdict: 'juste', attendu: null, note: null, modifieLe: new Date() }]), null);
    assert.equal(g('divergence_benigne'), CARTE.controleBenigne);
    for (const c of ['accuse_de_plus', 'etape_de_plus', 'autre_question', 'question_de_plus']) assert.equal(g('divergence_benigne', [], c), CARTE.controleBenigne, c);
    // Couple non classé ou à revoir : la mesure n'établit pas qu'il est sans gravité.
    for (const c of ['non_classee', 'equipe_a_demande']) assert.equal(g('divergence_benigne', [], c), null, c);
    for (const x of ['meme_issue', 'issue_compatible', 'laisse', 'non_comparable']) assert.equal(g(x), null, x);
    for (const p of [CARTE.controleGrave, CARTE.controleBenigne]) assert.deepEqual(trouverMotsInterdits(p).map((m) => m.mot), [], p);
  });
  // Une demande ouverte depuis « À vérifier » dit quelle étape juger : l'étape de l'échantillon de la semaine (même source que cartesAVerifier).
  it('échantillon de la semaine : seule l\'étape tirée est marquée, tant qu\'elle n\'a pas d\'avis ; jamais une grave, une autre étape ni une version ancienne du juge', () => {
    const lignes = Array.from({ length: 8 }, (_, i) => ({ ...ligneMesure(i + 1), concordance: { ...conc('concordant'), versionJuge: 'jv2', gravite: 'meme_issue' as const, causeGravite: 'meme_code' as const, jugeLe: new Date('2026-11-10T10:00:00Z') } }));
    const cartes = cartesAVerifier(lignes, versionsCourantes(lignes), 'jv2', '2026-S47');
    assert.equal(cartes.length, 5);
    const marquees = echantillonDe(cartes);
    assert.deepEqual([...marquees].sort(), cartes.map((x) => `${x.cible.genre}-${x.cible.id}`).sort(), 'exactement les cartes de l\'échantillon');
    assert.equal(echantillonDe([{ cible: { genre: 'simulation', id: 9 }, raison: 'grave' }]).size, 0, 'une grave n\'est pas de l\'échantillon');
    const v = (id: number, o: Partial<CarteLue> = {}, courante = true, ech: ReadonlySet<string> = marquees) =>
      carteVue(carte({ cible: { genre: 'simulation', id }, codeMessage: 'T1', concordance: { ...conc('concordant'), gravite: 'meme_issue' as never, causeGravite: 'meme_code' as never, courante }, ...o }), MODELES, 'moi@exemple.test', false, ech).comparaison!.controle;
    const tiree = cartes[0]!.cible.id;
    const autre = lignes.map((l) => l.cible.id).find((id) => !cartes.some((x) => x.cible.id === id))!;
    assert.equal(v(tiree), CARTE.controleEchantillon, 'l\'étape tirée est marquée');
    assert.equal(v(autre), null, 'une autre étape de la même demande ne l\'est pas');
    assert.equal(v(tiree, { avis: [{ auteur: 'autre@b.test', verdict: 'juste', attendu: null, note: null, modifieLe: new Date() }] as never }), null, 'un avis donné : plus marquée');
    assert.equal(v(tiree, {}, false), null, 'ancienne version du juge : hors de la mesure');
    assert.equal(v(tiree, {}, true, new Set()), null, 'sans échantillon passé : aucune marque');
    assert.deepEqual(trouverMotsInterdits(CARTE.controleEchantillon).map((m) => m.mot), []);
  });
  // Juge v2 : la ligne « Écart » découle de la gravité ; jamais « la même chose » au-dessus de « aurait sans doute fait autrement » ou d'une petite différence.
  it('contrôle : grave ou bénigne, la ligne « Écart » ne dit jamais « la même chose » ; une carte jugée par une ancienne version du juge n\'a pas de phrase de contrôle', () => {
    const avec = (gravite: string, cause: string, p: Partial<CarteLue> = {}, courante = true) =>
      vue(carte({ codeMessage: 'T1', ...p, concordance: { ...conc('concordant'), gravite: gravite as never, causeGravite: cause as never, courante } })).comparaison!;
    for (const [gravite, cause, controle] of [['divergence_grave', 'reponse_a_cote', CARTE.controleGrave], ['divergence_benigne', 'question_de_plus', CARTE.controleBenigne]] as const) {
      const c = avec(gravite, cause);
      assert.equal(c.ecart, ECARTS_EQUIPE.autre_reponse, gravite);
      assert.notEqual(c.ecart, ECARTS_EQUIPE.concordant);
      assert.equal(c.controle, controle);
      const bloquee = avec(gravite, cause, { route: 'modele_brow_x', routeAujourdhui: 'exception' });
      assert.equal(bloquee.ecart, ECARTS_EQUIPE.autre_reponse, `${gravite}, type pas encore ouvert`);
    }
    for (const g of ['meme_issue', 'issue_compatible']) assert.equal(avec(g, 'meme_code').ecart, ECARTS_EQUIPE.concordant, g);
    assert.equal(vue(carte({ codeMessage: 'T1', concordance: conc('concordant') })).comparaison!.ecart, ECARTS_EQUIPE.concordant, 'jugement v1 : écart inchangé');
    const ancienne = avec('divergence_grave', 'reponse_a_cote', {}, false);
    assert.equal(ancienne.controle, null, 'ancienne version du juge : hors de la mesure, aucun avis demandé');
    assert.equal(avec('divergence_benigne', 'question_de_plus', {}, false).controle, null);
  });
  // Revue UX : le juge compare la route prévue ; un type pas encore ouvert ne dit jamais « votre équipe a fait la même chose » sous « laissée ».
  it('type pas encore ouvert jugé concordant : l\'écart parle du geste préparé, jamais de « la même chose »', () => {
    const v = vue(carte({ route: 'flux_3', routeAujourdhui: 'exception', codeMessage: 'T4', concordance: conc('concordant', 'justificatifs_produit') }));
    assert.equal(v.headline, 'Le service vous l’aurait laissée.');
    assert.equal(v.comparaison!.ecart, 'Votre équipe a fait ce que le service aurait préparé une fois ce type de réponse ouvert.');
    assert.match(v.comparaison!.service, /^Le service vous l’aurait laissée\. Une fois ce type de réponse ouvert : le service aurait répondu : erreur de produit : justificatifs\.$/);
  });
  // Revue UX : les règles réelles du routeur s'écrivent en « § » ; une carte qui répond garde un « Pourquoi ».
  it('pourquoi d\'une carte qui répond : la raison (motif) et les sections § des règles réelles du routeur', () => {
    const v = vue(carte({ codeMessage: 'T1', actions: ['F1'], motif: 'colis_immobile_reclamation', regle: '§3.1 ligne C, F1 puis T2' }));
    assert.deepEqual(v.pourquoi, [
      'Le colis ne bouge plus depuis plusieurs jours : réclamation chez Futurlog, puis réponse à la cliente.', 'Choix de la réponse selon le sujet lu et l’état réel de la commande.',
    ]);
    const w = vue(carte({ codeMessage: 'T11', motif: 'colis_en_acheminement', regle: '§3.1 B, T11 (2026-11-15)' }));
    assert.equal(w.pourquoi.length, 2);
    assert.deepEqual(vue(carte({ codeMessage: 'T9', motif: 't9_precision', regle: '§4 point 4, §5.3 T9' })).pourquoi, [
      'Le message n’est pas clair : la réponse demande une précision.', 'Information manquante ou cas non prouvé : ce qu’il faut obtenir avant d’agir.', 'Contrôles propres au geste prévu.',
    ]);
  });
  it('réclamation : titre « réclamation envoyée à Futurlog », libellé jamais doublé (« N° de suivi : lu à l\'envoi ») ; date de la réponse de l\'équipe gardée', () => {
    const v = vue(carte({ codeMessage: null, route: 'flux_1_A2', routeAujourdhui: 'flux_1_A2', actions: ['F1'] }));
    const g = v.gestes.find((x) => x.genre === 'reclamation')!;
    assert.equal(g.titreTexte, 'Réclamation telle qu’elle serait envoyée à Futurlog');
    const suivi = g.texte!.corps.find((s) => 'variable' in s && s.variable === 'tracking_number');
    assert.deepEqual(suivi, { variable: 'tracking_number', libelle: '', valeur: null });
    assert.equal(vue(carte()).gestes[0]!.titreTexte, 'Message tel qu’il serait envoyé à la cliente');
    assert.equal(vue(carte()).reponseLe?.toISOString(), '2026-11-13T10:00:00.000Z');
  });
  it('avis : le mien à part, les autres comptés', () => {
    const c = carte({ avis: [
      { auteur: 'moi@exemple.test', verdict: 'a_corriger', attendu: 'F2', note: 'trop tôt', modifieLe: new Date() },
      { auteur: 'cindy@exemple.test', verdict: 'juste', attendu: null, note: null, modifieLe: new Date() },
    ] });
    const v = vue(c);
    assert.equal(v.avis.mon?.verdict, 'a_corriger');
    assert.equal(v.avis.mon?.attendu, 'F2');
    assert.equal(v.avis.autres, 1);
    assert.equal(vue(c, 'autre@exemple.test').avis.mon, null);
  });
});

describe('mots d\'équipe de la carte', () => {
  it('aucun mot interdit dans une phrase de la carte (hors texte rendu, qui est celui du message)', () => {
    const cas = [
      carte(), carte({ route: 'exception', routeAujourdhui: 'exception', codeMessage: null, motif: 'texte_a_lire_pieces', etape: 'table', signaux: ['sante'], familles: ['envoiErrone'] }),
      carte({ route: 'flux_1_A2', routeAujourdhui: 'flux_1_A2', codeMessage: null, actions: ['F1', 'rattachement_pieces'] }), carte({ route: 'aucune_action', routeAujourdhui: 'aucune_action', codeMessage: null }),
      carte({ route: 'flux_2', routeAujourdhui: 'exception', codeMessage: 'T4' }), carte({ cible: { genre: 'decision', id: 3 }, agi: { envoye: true, ticket: true, brouillon: true } }),
      carte({ motif: 'colis_immobile_reclamation', regle: '§3.1 ligne C, F1 puis T2', actions: ['F1'], concordance: { processusEquipe: 'enquete_transporteur', intentionTraitee: null, confiance: null, verdictJuge: 'processus_different', ecart: 'autre_reponse', reponseEquipeLe: null, jugeLe: new Date(), gravite: null, causeGravite: null, courante: true } }),
      carte({ rang: 2, contexteEquipeRetire: true, concordance: { processusEquipe: null, intentionTraitee: null, confiance: null, verdictJuge: 'processus_different', ecart: 'ticket_manquant', reponseEquipeLe: null, jugeLe: new Date(), gravite: null, causeGravite: null, courante: true } }),
    ];
    for (const c of cas) {
      const v = vue(c);
      const phrases = [v.titre, v.rangPhrase ?? '', v.headline, v.relance ?? '', v.sortie, ...Object.values(v.comparaison ?? {}).map((x) => x ?? ''), v.arret ?? '', ...v.pourquoi, ...v.faits, ...v.gestes.flatMap((g) => [g.phrase, g.titreTexte])];
      for (const p of phrases) assert.deepEqual(trouverMotsInterdits(p).map((m) => m.mot), [], p);
    }
  });
});

describe('libellés des variables non lues (affichés dans le message simulé, hors de la garde des mots)', () => {
  it('chaque variable des modèles de templates/ a un libellé d\'équipe écrit, sans repli technique ni mot interdit', () => {
    const noms = new Set<string>();
    for (const f of readdirSync(new URL('../../templates/', import.meta.url)).filter((x) => x.endsWith('.md'))) {
      for (const m of md(f).matchAll(/\{([a-z_]+)\}/g)) noms.add(m[1]!);
    }
    assert.ok(noms.size >= 15, `variables lues : ${noms.size}`);
    for (const nom of noms) {
      const l = libelleVariableCarte(nom);
      assert.ok(l !== null, `libellé absent : ${nom}`);
      assert.doesNotMatch(l, /_|\{|\}/, nom);
      assert.deepEqual(trouverMotsInterdits(l).map((m) => m.mot), [], `${nom} : ${l}`);
    }
  });
  it('une variable inconnue n\'affiche jamais son nom : un libellé neutre', () => {
    const v = carteVue(carte(), { T1: '```\nBonjour {prenom},\n\nVoici {variable_jamais_vue}.\n```' }, 'moi@exemple.test');
    const inconnue = v.gestes[0]!.texte!.corps.find((s) => 'variable' in s && s.variable === 'variable_jamais_vue');
    assert.ok(inconnue && 'libelle' in inconnue && inconnue.libelle === 'information du message');
    assert.deepEqual(trouverMotsInterdits('information du message').map((m) => m.mot), []);
  });
  it('un libellé non lu est affiché avec « lu à l\'envoi », jamais le nom de la variable', () => {
    const g = vue(carte({ codeMessage: 'T11' })).gestes[0]!;
    for (const s of g.texte!.corps) if ('variable' in s) assert.ok(s.libelle !== s.variable && !/_/.test(s.libelle), s.variable);
  });
});

describe('lot L3 : ce qui manque pour que le service réponde seul, et les étapes non simulées', () => {
  const laissee = (p: Partial<CarteLue> = {}): CarteLue => carte({ route: 'exception', routeAujourdhui: 'exception', codeMessage: null, ...p });
  const f1 = carte({ route: 'flux_1_A2', routeAujourdhui: 'flux_1_A2', codeMessage: null, actions: ['F1'] });
  it('une demande laissée dit en clair ce qui manque, jamais un code ; une demande qui répond ne dit rien', () => {
    // POURQUOI-1216 : ce qui manque vient de la cause exacte (lib/explications-motifs.ts), plus du regroupement large.
    for (const m of ['intention_facture_sans_flux', 'classification_absente', 'veto_t9_signal']) assert.equal(vue(laissee({ motif: m })).manque, explicationDe(m)!.manque, m);
    assert.equal(vue(carte()).manque, null);
    for (const m of ['intention_facture_sans_flux', 'classification_absente', 'veto_t9_signal', 'veto_t9_vocabulaire', 'menace', 'mixed', 'retractation_retour', 'piece_jointe_inattendue', 'motif_inconnu']) {
      assert.deepEqual(trouverMotsInterdits(vue(laissee({ motif: m })).manque ?? '').map((x) => x.mot), [], m);
    }
  });
  it('une réponse prévue mais pas encore ouverte : « pas encore ouverte au service », pas « aucun modèle »', () => {
    assert.equal(vue(laissee({ route: 'modele_brow_x', codeMessage: 'T1', motif: 't9_precision' })).manque, 'Cette réponse type n’est pas encore ouverte au service');
  });
  it('une réclamation Futurlog : la réponse de Futurlog est « non simulée » ; une rétractation : la solution finale l\'est aussi', () => {
    assert.deepEqual(vue(f1).nonSimule, ['Non simulé : la réponse de Futurlog.']);
    const t3 = vue(carte({ codeMessage: 'T3', route: 'flux_2', routeAujourdhui: 'flux_2' }));
    assert.deepEqual(t3.nonSimule, ['Non simulé : la solution finale (remboursement, échange ou renvoi). Elle est décidée par votre équipe.']);
    assert.deepEqual(vue(carte()).nonSimule, []);
    for (const v of [vue(f1), t3]) for (const n of v.nonSimule) assert.deepEqual(trouverMotsInterdits(n).map((x) => x.mot), [], n);
  });
});

describe('carte laissée sur une conversation reprise dans Gmail (dossier 54)', () => {
  it('ne dit « avant ma lecture » que si aucune décision antérieure du fil n’a lu le message', () => {
    const c = carte({ cible: { genre: 'decision', id: 9001 }, route: 'exception', routeAujourdhui: 'exception', motif: 'fil_humain', codeMessage: null });
    const premiere = carteVue(c, MODELES, 'moi@exemple.test', false).pourquoi.join(' ');
    const apres = carteVue(c, MODELES, 'moi@exemple.test', true).pourquoi.join(' ');
    assert.match(premiere, /avant ma lecture/);
    assert.doesNotMatch(apres, /avant ma lecture/);
    assert.match(apres, /a écrit après votre réponse dans Gmail/);
  });
});

describe('carte d’une décision réelle : jamais « Non simulé »', () => {
  it('une réclamation ouverte pour de vrai ne dit ni « Non simulé : la réponse de Futurlog » ni la relance simulée ; la même carte simulée les dit', () => {
    const p = { route: 'flux_1_C' as const, routeAujourdhui: 'flux_1_C' as const, codeMessage: null, actions: ['F1'] as CarteLue['actions'], motif: 'colis_immobile_reclamation' };
    const reelle = carteVue(carte({ ...p, cible: { genre: 'decision', id: 9002 } }), MODELES, 'moi@exemple.test');
    const simulee = carteVue(carte(p), MODELES, 'moi@exemple.test');
    assert.deepEqual([reelle.nonSimule, reelle.relance], [[], null]);
    assert.ok(simulee.nonSimule.length > 0 && simulee.relance !== null);
  });
});

describe('chemin de décision (CHEMIN-DECISION-1215)', () => {
  it('nomme le sujet et qui a tranché : règles écrites, IA qui choisit un modèle, agent IA, correction', () => {
    assert.equal(vue(carte()).chemin, 'Sujet « Suivi de colis ». Les règles écrites de ce sujet, sans IA.');
    assert.match(vue(carte({ codeMessage: 'T20', etape: 'moteur_choix' })).chemin, /^Sujet « Question produit »\. L’IA a choisi la réponse/);
    assert.match(vue(carte({ route: 'exception', routeAujourdhui: 'exception', codeMessage: null, etape: 'recours_equipe' })).chemin, /^L’agent IA, en dernier recours/);
    assert.match(vue(carte({ regle: 'consigne 4' })).chemin, /Votre correction n° 4/);
    assert.equal(vue(carte({ route: 'exception', routeAujourdhui: 'exception', codeMessage: null, etape: null })).chemin, 'Les règles générales du service (sécurité, attente, cas à ne pas traiter seul).');
  });
});

describe('POURQUOI-1216 : la cause exacte remplace les étiquettes trop larges (dossier 652)', () => {
  it('message à plusieurs demandes, sujet « point relais » lu par les deux lecteurs : ni « ne s’accordent pas », ni l’étape seule, et le parcours manquant est dit', () => {
    const v = vue(carte({ route: 'exception', routeAujourdhui: 'exception', motif: 'mixed', regle: '§2 étape 7, R1', etape: 'classification', intentionA: 'point_relais', intentionB: 'point_relais', codeMessage: null, actions: [] }));
    assert.ok(v.laissee);
    assert.match(v.arret!, /plusieurs demandes/);
    assert.doesNotMatch(`${v.arret} ${v.manque}`, /ne s’accordent pas|Lecture du sujet par les deux lecteurs/);
    assert.match(v.manque!, /pas encore de parcours pour «\s?point relais\s?»/);
    assert.ok(v.automatiser !== null && v.automatiser.length > 0);
  });
  it('sujet sans parcours : la phrase du parcours manquant n’est pas répétée', () => {
    const v = vue(carte({ route: 'exception', routeAujourdhui: 'exception', motif: 'intention_point_relais_sans_flux', regle: '§3.1', etape: 'table', intentionA: 'point_relais', intentionB: 'point_relais', codeMessage: null, actions: [] }));
    assert.doesNotMatch(v.manque!, /Et même sans cela/);
  });
  it('vrai désaccord des lecteurs : dit comme tel', () => {
    const v = vue(carte({ route: 'exception', routeAujourdhui: 'exception', motif: 'divergence_ab', regle: '§2 étape 7', etape: 'classification', intentionA: 'suivi_colis', intentionB: 'point_relais', codeMessage: null, actions: [] }));
    assert.match(v.arret!, /ne lisent pas la même demande/);
    assert.doesNotMatch(v.manque!, /Et même sans cela/);
  });
  it('pièce jointe non demandée, texte qui laisse aussi la demande : la raison du texte est dite ; texte sans phrase ou absent : rien', () => {
    const base = { route: 'exception', routeAujourdhui: 'exception', motif: 'piece_jointe_inattendue', regle: 'R2.2', etape: 'pieces', codeMessage: null, actions: [] };
    const v = vue(carte({ ...base, texteDerrierePiece: 'divergence_ab' }));
    assert.match(v.manque!, /Et même sans la pièce jointe, le texte seul l’aurait arrêté : .*ne lisent pas la même demande/);
    assert.deepEqual(trouverMotsInterdits(v.manque!).map((m) => m.mot), []);
    assert.doesNotMatch(vue(carte({ ...base, texteDerrierePiece: 'motif_jamais_vu' })).manque!, /Et même sans la pièce/);
    assert.doesNotMatch(vue(carte({ ...base, texteDerrierePiece: null })).manque!, /Et même sans la pièce/);
    assert.doesNotMatch(vue(carte({ ...base, motif: 'mixed', texteDerrierePiece: 'divergence_ab' })).manque!, /Et même sans la pièce/);
  });
});
