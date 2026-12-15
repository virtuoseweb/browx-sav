// État du service et compteurs du menu (lib/etat-service.ts) : valeur illisible, arrêt, disjoncteurs, compteur « ? » ou absent à zéro ; phrase
// d'état du lot U1 (table de vérité du §2 de docs/ux-equipe.md), confirmée contre le moteur.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ReglagesLus } from '../../store/tableau.ts';
import { FLUX, modeEffectif } from '../../store/db.ts';
import type { EtatDisjoncteur, ReglagesEcriture } from '../../store/db.ts';
import { MODES_PASSAGE } from '../../store/schema.ts';
import type { ModePassage } from '../../store/schema.ts';
import { compteurAffiche, compteurRemboursements, etatDuSujet, listeSujets, marquesEtat, modeDuSujet, phraseEtat } from './etat-service.ts';
import type { EntreeEtat } from './etat-service.ts';
import { PHRASES_ETAT } from './vocabulaire-equipe.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';

// jobs/actions.ts chargé par une adresse calculée : node --test l'exécute, mais tsc (application/) ne suit pas ce module du moteur, dont les types
// postgres viennent du node_modules de la racine (il est vérifié par le tsc de la racine).
const { reglagesOuverts } = await import(new URL('../../jobs/actions.ts', import.meta.url).href) as { reglagesOuverts: (r: ReglagesEcriture) => boolean };

const base = (): ReglagesLus => ({
  arret: { valeur: false }, envoiActif: { valeur: false }, plafond: { valeur: 50 }, modeCron: { valeur: 'ombre' },
  flux: [{ flux: 'flux_1', mode: { valeur: 'ombre' }, disjoncteur: { valeur: 'ferme' } }, { flux: 'precision', mode: { valeur: 'ombre' }, disjoncteur: { valeur: 'ferme' } }],
});

describe('état du service', () => {
  it('en marche : trois marques, aucune en famille échec, aucun disjoncteur écrit', () => {
    const m = marquesEtat(base());
    assert.deepEqual(m.map((x) => `${x.nom} : ${x.texte}`), ['Arrêt : non', 'Envoi réel : coupé', 'Mode : ombre']);
    assert.ok(m.every((x) => x.famille !== 'etat-echec'));
  });

  it('arrêt actif : famille échec ; valeur illisible : « illisible » en échec, avec le détail', () => {
    const r = base();
    r.arret = { valeur: true };
    r.envoiActif = { illisible: 'valeur « peut-être »' };
    const [arret, envoi] = marquesEtat(r);
    assert.deepEqual([arret!.texte, arret!.famille], ['oui', 'etat-echec']);
    assert.deepEqual([envoi!.texte, envoi!.famille, envoi!.detail], ['illisible', 'etat-echec', 'valeur « peut-être »']);
  });

  it('disjoncteur ouvert ou illisible : une marque de plus, en famille échec, nommée en clair', () => {
    const r = base();
    r.flux[0]!.disjoncteur = { valeur: 'ouvert' };
    r.flux[1]!.disjoncteur = { illisible: 'deux lignes' };
    const d = marquesEtat(r).slice(3);
    assert.deepEqual(d.map((x) => [x.nom, x.texte, x.famille]), [['Disjoncteur Suivi de colis', 'ouvert', 'etat-echec'], ['Disjoncteur Précision', 'illisible', 'etat-echec']]);
  });
});

describe('compteurs du menu', () => {
  it('zéro : rien ; lecture en échec ou valeur illisible : « ? » en famille échec, jamais un zéro supposé', () => {
    assert.equal(compteurAffiche({ urgentes: 0, alertes: 0 }, 'urgentes'), null);
    assert.deepEqual(compteurAffiche(null, 'alertes'), { texte: '?', libelle: 'compteur illisible', famille: 'etat-echec' });
    assert.equal(compteurAffiche({ urgentes: Number.NaN, alertes: 0 }, 'urgentes')!.texte, '?');
  });

  it('nombre et phrase accordés, famille échec (urgentes) ou attention (alertes)', () => {
    assert.deepEqual(compteurAffiche({ urgentes: 2, alertes: 0 }, 'urgentes'), { texte: '2', libelle: '2 exceptions urgentes sur 7 jours', famille: 'etat-echec' });
    assert.deepEqual(compteurAffiche({ urgentes: 0, alertes: 1 }, 'alertes'), { texte: '1', libelle: '1 alerte non acquittée', famille: 'etat-attention' });
  });
});

// --- Phrase d'état (lot U1, docs/ux-equipe.md §2, table de vérité) ---

// Tous les sujets lus (FLUX du moteur), en observation, disjoncteurs fermés ; envoi réel coupé ; vos envois ouverts, départ immédiat, jeton présent.
const reglagesLus = (o: { cron?: ModePassage; modes?: Record<string, ModePassage>; envoi?: boolean; ouverts?: string[] } = {}): ReglagesLus => ({
  arret: { valeur: false }, envoiActif: { valeur: o.envoi ?? false }, plafond: { valeur: 50 }, modeCron: { valeur: o.cron ?? 'envoi' },
  flux: FLUX.map((f) => ({ flux: f, mode: { valeur: o.modes?.[f] ?? 'ombre' }, disjoncteur: { valeur: (o.ouverts ?? []).includes(f) ? 'ouvert' : 'ferme' } })),
});
const entree = (r: ReglagesLus | null = reglagesLus(), e: Partial<EntreeEtat> = {}): EntreeEtat => ({
  reglages: r, envoiManuelActif: { valeur: true }, jeton: true, departImmediat: true, ...e,
});

describe('phrase d\'état : table de vérité, ligne par ligne', () => {
  it('arrêt actif : « En pause, rien ne part », quel que soit le reste (même une autre valeur illisible)', () => {
    const r = reglagesLus({ modes: { flux_1: 'envoi' }, envoi: true });
    r.arret = { valeur: true };
    r.modeCron = { illisible: 'x' };
    const p = phraseEtat(entree(r, { envoiManuelActif: { illisible: 'y' } }));
    assert.deepEqual([p.cas, p.courte, p.longue, p.arretActif, p.famille], ['pause', PHRASES_ETAT.pause.courte, [PHRASES_ETAT.pause.longue], true, 'etat-echec']);
  });

  it('j\'observe partout, vos envois ouverts, départ immédiat et jeton présent : « dans quelques minutes »', () => {
    const p = phraseEtat(entree());
    assert.equal(p.courte, 'Je trie, vos réponses partent');
    assert.deepEqual(p.longue, ['Je lis et je trie vos e-mails. Je ne réponds pas encore seule. Vos réponses partent dans quelques minutes.']);
    assert.equal(p.famille, 'etat-ombre');
    assert.ok(p.sujets.every((s) => s.etat === 'observe'));
  });

  it('j\'observe, vos envois ouverts, sans jeton OU départ non immédiat : la tournée de 11 h ou de 19 h 30', () => {
    for (const e of [{ jeton: false }, { departImmediat: false }, { jeton: false, departImmediat: false }]) {
      const p = phraseEtat(entree(reglagesLus(), e));
      assert.equal(p.courte, PHRASES_ETAT.observeDepartTournee.courte, JSON.stringify(e));
      assert.deepEqual(p.longue, [PHRASES_ETAT.observeDepartTournee.longue], JSON.stringify(e));
    }
  });

  it('j\'observe, vos envois coupés : « Je trie, rien ne part »', () => {
    const p = phraseEtat(entree(reglagesLus(), { envoiManuelActif: { valeur: false } }));
    assert.deepEqual([p.courte, p.longue], [PHRASES_ETAT.observeEnvoiCoupe.courte, [PHRASES_ETAT.observeEnvoiCoupe.longue]]);
  });

  it('je prépare (au moins un sujet), puis la ligne « vos réponses » selon vos envois', () => {
    const r = reglagesLus({ modes: { flux_2: 'brouillon' } });
    const ouvert = phraseEtat(entree(r));
    assert.equal(ouvert.courte, 'Je prépare des réponses d’essai');
    assert.equal(ouvert.famille, 'etat-brouillon');
    assert.deepEqual(ouvert.longue, [
      'Je prépare pour essai les réponses aux demandes de rétractation : vous les voyez en brouillon dans Gmail, adressées à la boîte SAV. Elles ne partent jamais vers la cliente.',
      'Vos réponses partent dans quelques minutes.',
    ]);
    assert.equal(phraseEtat(entree(r, { envoiManuelActif: { valeur: false } })).longue.at(-1), 'Vos réponses ne partent pas encore : Simon peut ouvrir vos envois.');
    assert.equal(phraseEtat(entree(r, { jeton: false })).longue.at(-1), 'Vos réponses partent avec la tournée de 11 h ou de 19 h 30.');
  });

  it('je réponds seule (au moins un sujet) : sujets cités d\'après les modes lus, jamais en dur', () => {
    const colis = phraseEtat(entree(reglagesLus({ modes: { flux_1: 'envoi' }, envoi: true })));
    assert.equal(colis.courte, 'Je réponds aux demandes simples');
    assert.equal(colis.famille, 'etat-envoi');
    assert.equal(colis.longue[0], 'Je réponds seule au suivi de colis. Je vous laisse les autres demandes.');
    // Un autre sujet en réponse seule : la phrase ne cite pas le suivi de colis.
    const retractation = phraseEtat(entree(reglagesLus({ modes: { flux_2: 'envoi' }, envoi: true })));
    assert.equal(retractation.longue[0], 'Je réponds seule aux demandes de rétractation. Je vous laisse les autres demandes.');
    assert.ok(!retractation.longue.join(' ').includes('suivi de colis'));
    const trois = phraseEtat(entree(reglagesLus({ modes: { flux_1: 'envoi', flux_4: 'envoi', precision: 'envoi' }, envoi: true })));
    assert.equal(trois.longue[0], 'Je réponds seule au suivi de colis, aux colis livrés non reçus et aux messages à préciser. Je vous laisse les autres demandes.');
  });

  it('répond seule et prépare à la fois : la phrase courte dit ce que le service fait seul, la longue dit les deux', () => {
    const p = phraseEtat(entree(reglagesLus({ modes: { flux_1: 'envoi', flux_3: 'brouillon' }, envoi: true })));
    assert.equal(p.courte, 'Je réponds aux demandes simples');
    assert.deepEqual(p.longue.slice(0, 2), [
      'Je réponds seule au suivi de colis. Je vous laisse les autres demandes.',
      'Je prépare pour essai les réponses aux erreurs de produit : vous les voyez en brouillon dans Gmail, adressées à la boîte SAV. Elles ne partent jamais vers la cliente.',
    ]);
  });

  it('un sujet en pause (disjoncteur ouvert) : « , un sujet en pause », la cause n\'est pas affirmée', () => {
    const p = phraseEtat(entree(reglagesLus({ modes: { flux_1: 'envoi', flux_2: 'envoi' }, envoi: true, ouverts: ['flux_1'] })));
    assert.equal(p.courte, 'Je réponds aux demandes simples, un sujet en pause');
    assert.equal(p.famille, 'etat-attention');
    assert.ok(p.longue.includes('Je ne réponds plus seule au suivi de colis : ce sujet est en pause. Simon regarde.'));
    assert.ok(!p.longue.join(' ').includes('automatique'));
    const deux = phraseEtat(entree(reglagesLus({ modes: { flux_1: 'envoi', flux_2: 'envoi' }, envoi: true, ouverts: ['flux_1', 'flux_2'] })));
    assert.equal(deux.courte, 'Je trie, vos réponses partent, 2 sujets en pause');
    assert.equal(deux.longue[0], 'Je ne réponds plus seule au suivi de colis et aux demandes de rétractation : ces sujets sont en pause. Simon regarde.');
  });

  it('envoi réel coupé : un disjoncteur ouvert ne met rien en pause, le sujet observe (rien ne partirait de toute façon)', () => {
    assert.equal(etatDuSujet('envoi', 'envoi', false, 'ouvert'), 'observe');
    assert.equal(etatDuSujet('envoi', 'envoi', true, 'ouvert'), 'pause');
    const p = phraseEtat(entree(reglagesLus({ modes: { flux_1: 'envoi', flux_2: 'envoi' }, envoi: false, ouverts: ['flux_1'] })));
    assert.deepEqual([p.courte, p.longue], [PHRASES_ETAT.observeDepartImmediat.courte, [PHRASES_ETAT.observeDepartImmediat.longue]]);
    assert.deepEqual(p.sujets.filter((s) => s.etat === 'pause'), []);
  });

  it('valeur illisible : « État inconnu, rien ne part », jamais une position supposée (chaque entrée nécessaire)', () => {
    const casIllisibles: Array<[string, EntreeEtat]> = [
      ['lecture en échec', entree(null)],
      ['arrêt', entree({ ...reglagesLus(), arret: { illisible: 'peut-être' } })],
      ['envoi réel', entree({ ...reglagesLus(), envoiActif: { illisible: 'x' } })],
      ['mode des passages', entree({ ...reglagesLus(), modeCron: { illisible: 'x' } })],
      ['vos envois', entree(reglagesLus(), { envoiManuelActif: { illisible: 'x' } })],
    ];
    const mode = reglagesLus();
    mode.flux[1]!.mode = { illisible: 'x' };
    casIllisibles.push(['mode d\'un sujet', entree(mode)]);
    const disj = reglagesLus();
    disj.flux.at(-1)!.disjoncteur = { illisible: 'x' };
    casIllisibles.push(['disjoncteur d\'un sujet', entree(disj)]);
    for (const [nom, e] of casIllisibles) {
      const p = phraseEtat(e);
      assert.deepEqual([p.cas, p.courte, p.longue, p.famille, p.sujets, p.arretActif],
        ['illisible', PHRASES_ETAT.illisible.courte, [PHRASES_ETAT.illisible.longue], 'etat-echec', [], false], nom);
    }
  });

  it('aucune phrase produite ne contient un mot interdit de l\'équipe', () => {
    const textes = new Set<string>();
    for (const cron of MODES_PASSAGE) for (const m of MODES_PASSAGE) for (const envoi of [true, false]) for (const ouverts of [[], ['flux_1'], ['flux_1', 'precision']]) {
      const p = phraseEtat(entree(reglagesLus({ cron, modes: Object.fromEntries(FLUX.map((f, i) => [f, i % 2 ? m : cron])), envoi, ouverts })));
      for (const t of [p.courte, ...p.longue, ...p.sujets.flatMap((s) => [s.sujet, s.texte])]) textes.add(t);
    }
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
});

describe('« je réponds seule » confirmé contre le moteur (store/db.ts modeEffectif, jobs/actions.ts reglagesOuverts)', () => {
  // Une décision libre (route du jour = route) de chaque sujet : sa route, ou le code du message pour la précision (T9).
  const SORTIE: Record<string, { route: string; routeAujourdhui: string; codeMessage?: string }> = {
    flux_1: { route: 'flux_1_A2', routeAujourdhui: 'flux_1_A2' }, flux_2: { route: 'flux_2', routeAujourdhui: 'flux_2' },
    flux_3: { route: 'flux_3', routeAujourdhui: 'flux_3' }, flux_4: { route: 'flux_4', routeAujourdhui: 'flux_4' },
    precision: { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T9' },
    // Lot 1 (2026-11-16) : sujets réglables à part ; une décision libre de leur code (jamais émise dans ce lot, le moteur la jugerait ainsi).
    question_produit: { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T15' },
    produit_defectueux: { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T16' },
    partenariat: { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T18' },
    // Flux manquants (2026-11-23) : un code de référence par flux nouveau.
    livraison_avant_achat: { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T91' },
    facture: { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T14' },
    professionnel: { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T94' },
    formation: { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T96' },
    code_promo_fidelite: { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T100' },
    frais_retour: { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T99' },
    remboursement_annulation: { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T110' }, // argent (2026-11-23)
  };
  it('chaque sujet du moteur a sa sortie de référence', () => assert.deepEqual([...FLUX].sort(), Object.keys(SORTIE).sort()));

  it('toutes les combinaisons : prépare ⇔ mode effectif brouillon ; répond seule ⇔ mode effectif envoi et réglages ouverts', () => {
    let n = 0;
    for (const f of FLUX) for (const cron of MODES_PASSAGE) for (const mode of MODES_PASSAGE) for (const envoiActif of [true, false]) for (const d of ['ouvert', 'ferme'] as EtatDisjoncteur[]) {
      const effectif = modeEffectif(cron, SORTIE[f]!, { [f]: mode });
      assert.equal(modeDuSujet(cron, mode), effectif, `${f} ${cron}/${mode}`);
      const etat = etatDuSujet(cron, mode, envoiActif, d);
      const ouvert = effectif === 'envoi' && reglagesOuverts({ arret: false, envoiActif, modeFlux: mode, disjoncteurOuvert: d === 'ouvert' });
      const cas = `${f} ${cron}/${mode} envoi=${envoiActif} disjoncteur=${d}`;
      assert.equal(etat === 'repond', ouvert, cas);
      assert.equal(etat === 'prepare', effectif === 'brouillon', cas);
      // En pause : le service répondrait seul sans le disjoncteur (envoi réel actif). Envoi réel coupé : il observe, disjoncteur ou non.
      assert.equal(etat === 'pause', effectif === 'envoi' && envoiActif && d === 'ouvert', cas);
      assert.equal(etat === 'observe', effectif === 'ombre' || (effectif === 'envoi' && !envoiActif), cas);
      n += 1;
    }
    assert.equal(n, FLUX.length * 36);
  });

  it('liste des sujets : « a », « a et b », « a, b et c »', () => {
    assert.equal(listeSujets(['flux_1']), 'au suivi de colis');
    assert.equal(listeSujets(['flux_1', 'flux_3']), 'au suivi de colis et aux erreurs de produit');
    assert.equal(listeSujets(['flux_1', 'flux_2', 'flux_3']), 'au suivi de colis, aux demandes de rétractation et aux erreurs de produit');
  });
});

// Mode brouillon : la phrase dit ce que fait le brouillon réel. Il est construit par connectors/gmail-brouillons.ts (construireMime) avec la boîte
// SAV pour seul destinataire ; si ce module adressait un jour le brouillon à la cliente, ce test tombe et la phrase doit changer avec lui.
const { construireMime } = await import(new URL('../../connectors/gmail-brouillons.ts', import.meta.url).href) as {
  construireMime: (boite: string, d: Record<string, unknown>, frontiere?: string) => string;
};
describe('mode brouillon : la phrase est liée à la sûreté « destinataire = boîte SAV »', () => {
  it('le brouillon réel n\'a que la boîte SAV pour adresse ; la phrase dit essai, boîte SAV, jamais vers la cliente, et rien à envoyer', () => {
    const boite = 'sav@example.test';
    const mime = construireMime(boite, {
      filId: 'f1', messageIdClient: '<m1@cliente.example>', objetOrigine: 'Mon colis', code: 'T1', fichier: 't1.md', texte: 'Bonjour Léa', pieces: [],
    }, 'frontiere');
    const tete = mime.split('\r\n\r\n')[0]!.split('\r\n');
    assert.deepEqual(tete.filter((l) => /^(To|From|Cc|Bcc):/i.test(l)), [`From: ${boite}`, `To: ${boite}`]);
    // Aucune autre adresse dans les en-têtes que la boîte (le Message-ID de la cliente sert au fil, pas de destinataire).
    assert.deepEqual(tete.filter((l) => !/^(In-Reply-To|References):/.test(l)).flatMap((l) => l.match(/[^\s<>:,]+@[^\s<>:,]+/g) ?? []), [boite, boite]);
    const p = phraseEtat(entree(reglagesLus({ modes: { flux_1: 'brouillon' } })));
    const longue = p.longue[0]!;
    assert.match(longue, /pour essai/);
    assert.match(longue, /adressées à la boîte SAV/);
    assert.match(longue, /ne partent jamais vers la cliente/);
    for (const t of [p.courte, ...p.longue, ...p.sujets.map((s) => s.texte)]) assert.doesNotMatch(t, /vous les envoyez|vous validez|vous les relisez et/, t);
  });
});

describe('textes de l\'équipe écrits en fonctions (hors du balayage des chaînes d\'U0)', () => {
  it('SOURCE_INDISPONIBLE_EQUIPE : propre et sans accolade pour Shopify et Gmail', async () => {
    const { SOURCE_INDISPONIBLE_EQUIPE } = await import('./vocabulaire-equipe.ts');
    for (const f of Object.values(SOURCE_INDISPONIBLE_EQUIPE)) for (const source of ['Shopify', 'Gmail']) {
      const t = f(source);
      assert.deepEqual(trouverMotsInterdits(t), [], t);
      assert.ok(!/[{}]/.test(t) && t.startsWith(source), t);
    }
  });
});

describe('compteur « Remboursements » du menu (lot C)', () => {
  it('n à valider : la pastille et son libellé ; 0 : aucune pastille ; lecture en échec : « ? »', () => {
    assert.deepEqual(compteurRemboursements(3), { texte: '3', libelle: '3 remboursements à valider', famille: 'etat-attention' });
    assert.equal(compteurRemboursements(1)?.libelle, '1 remboursement à valider');
    assert.equal(compteurRemboursements(0), null);
    assert.deepEqual(compteurRemboursements(null), { texte: '?', libelle: 'Le nombre de choses à confirmer n’a pas pu être affiché', famille: 'etat-echec' }, 'lecture en échec : « ? », jamais « rien à confirmer »');
  });
  it('D7 (H12 b, lot F) : « À confirmer » compte les remboursements à valider ET les actions à confirmer ; à zéro, aucune pastille', () => {
    assert.deepEqual(compteurRemboursements(2, 1), { texte: '3', libelle: '2 remboursements à valider et 1 action à confirmer', famille: 'etat-attention' });
    assert.equal(compteurRemboursements(0, 2)?.libelle, '2 actions à confirmer');
    assert.equal(compteurRemboursements(0, 0), null);
  });
  it('une lecture sur deux en échec : le compte connu suivi de « ? », dit en mots ; les deux : « ? » seul', () => {
    assert.deepEqual(compteurRemboursements(1, null), { texte: '1 ?', libelle: '1 remboursement à valider ; les actions à confirmer n’ont pas pu être comptées', famille: 'etat-echec' });
    assert.deepEqual(compteurRemboursements(null, 4), { texte: '4 ?', libelle: '4 actions à confirmer ; les remboursements à valider n’ont pas pu être comptés', famille: 'etat-echec' });
    assert.deepEqual(compteurRemboursements(2, null)?.texte, '2 ?');
    assert.deepEqual(compteurRemboursements(0, null), { texte: '?', libelle: 'Le nombre de choses à confirmer n’a pas pu être affiché', famille: 'etat-echec' }, 'rien de connu : « ? » seul');
    assert.deepEqual(compteurRemboursements(null, null)?.texte, '?');
    assert.equal(compteurRemboursements(Number.NaN, 0)?.famille, 'etat-echec', 'compte illisible : « ? », jamais un zéro supposé');
    for (const c of [compteurRemboursements(null), compteurRemboursements(1, null), compteurRemboursements(null, 4)]) assert.deepEqual(trouverMotsInterdits(c!.libelle), [], c!.libelle);
  });
});
