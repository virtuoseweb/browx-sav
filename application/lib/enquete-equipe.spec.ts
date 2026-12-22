// Table fermée de l'enquête en mots d'équipe (lot D1) : chaque valeur des énumérations du moteur a ses mots, un code inconnu n'est jamais montré,
// aucun mot interdit, la confiance n'est jamais un nombre ; gardes « interrupteur coupé », « aucune enquête » et « dernière décision seulement » ;
// cinq lignes au plus, un fait au plus et jamais un fait déjà dit par les lignes par commande ; demande close ou réglée : ni action ni réponse type.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ACTIONS_ENQUETE, ETATS_ENQUETE, MODELES_CONSEILLES, construireFaits } from '../../core/enquete.ts';
import type { DonneesDossier } from '../../core/enquete.ts';
import { STATUTS_MAIL_FUTURLOG, STATUTS_TICKET } from '../../store/schema.ts';
import {
  FAITS_MAX, SEUIL_A_CONFIRMER, enqueteAffichable, enqueteDeLaDemande, enqueteEnMots, faitEnMots, lignesAPlat, lignesEnquete,
} from './enquete-equipe.ts';
import type { ContexteEnquete, EnqueteLue, LectureEnquete } from './enquete-equipe.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { DEMANDER_DEMANDE, ENQUETE_EQUIPE, ENQUETE_FAITS_EQUIPE, EXPEDITION_EQUIPE } from './vocabulaire-equipe.ts';

const trier = (l: Iterable<string>) => [...l].sort();
const LU = new Date('2026-11-13T09:20:00Z'); // 10 h 20 à Paris
const enquete = (o: Partial<EnqueteLue> = {}): EnqueteLue => ({
  version: 1, decisionId: 7, etat: 'expedie_en_cours', prochaineAction: 'attendre_transporteur', modeleConseille: 'T1', confiance: 95,
  faits: ['shopify_expedition:fulfilled', 'futurlog_colis:55', 'ticket_futurlog:aucun'], luLe: LU, ...o,
});
const lecture = (o: Partial<LectureEnquete> = {}): LectureEnquete => ({ active: true, enquete: enquete(), derniereDecisionId: 7, traitee: false, ...o });
const SANS: ContexteEnquete = { traitee: false, lignesCommande: false };
const mots = (o: Partial<EnqueteLue> = {}, c: ContexteEnquete = SANS) => enqueteEnMots(enquete(o), c);

describe('enquête en mots : table fermée', () => {
  it('chaque état et chaque action du moteur ont leurs mots, sans clé orpheline', () => {
    assert.deepEqual(trier(Object.keys(ENQUETE_EQUIPE.etats)), trier(ETATS_ENQUETE));
    assert.deepEqual(trier(Object.keys(ENQUETE_EQUIPE.actions)), trier(ACTIONS_ENQUETE));
    for (const etat of ETATS_ENQUETE) assert.equal(mots({ etat })!.etat, ENQUETE_EQUIPE.etats[etat]);
    for (const a of ACTIONS_ENQUETE) assert.equal(mots({ prochaineAction: a })!.action, ENQUETE_EQUIPE.actions[a]);
  });

  it('chaque modèle conseillé T1 à T9 donne le nom de sa réponse type ; « aucun » ne donne rien', () => {
    for (const m of MODELES_CONSEILLES) {
      const mot = mots({ modeleConseille: m })!.modele;
      if (m === 'aucun') assert.equal(mot, null);
      else {
        assert.ok(mot !== null && mot.startsWith('Réponse type conseillée : '), m);
        assert.doesNotMatch(mot, /\bT\d/, `le code ${m} ne doit pas paraître`);
      }
    }
  });

  it('chaque fait que construireFaits peut écrire est connu (mots ou tu), et ses mots ne sont jamais le code', () => {
    // Un dossier avec chaque famille de faits ; les valeurs des tables fermées sont parcourues une à une plus bas.
    const d: DonneesDossier = {
      decision: { motif: 'state_code_inconnu', intention: 'suivi_colis' },
      shopify: { statutExpedition: 'FULFILLED', annulee: true, expeditions: [{ statut: 'SUCCESS', suivis: [{ transporteur: 'Colissimo', numero: 'X' }] }] },
      futurlog: [{ etat: 'Expédiée', codeEtat: 40, colis: [{ transporteur: 'MRE_24R', codeEtat: 55 }] }],
      tickets: [{ code: 'F1', statut: 'cree' }],
      mails: [{ statut: 'recue' }],
    };
    const ids = construireFaits(d).map((f) => f.id);
    const tus = new Set(['decision_motif:state_code_inconnu', 'decision_intention:suivi_colis', 'shopify_commande:connue', 'mail_futurlog_recus:1']);
    for (const id of ids) {
      const mot = faitEnMots(id);
      if (tus.has(id)) assert.equal(mot, null, id);
      else assert.ok(mot !== null, `${id} sans mots`);
    }
    // Chaque statut d'expédition Shopify, de réclamation et d'e-mail Futurlog.
    // Expédition Shopify : une phrase complète par statut d'EXPEDITION_EQUIPE, ni plus ni moins (statut ajouté sans phrase : rouge).
    assert.deepEqual(trier(Object.keys(ENQUETE_FAITS_EQUIPE.shopify_expedition!)), trier(Object.keys(EXPEDITION_EQUIPE).map((k) => k.toLowerCase())));
    for (const s of Object.keys(EXPEDITION_EQUIPE)) assert.match(faitEnMots(`shopify_expedition:${s.toLowerCase()}`) ?? '', /^(Commande|Expédition) .+ d’après Shopify$/, s);
    assert.equal(faitEnMots('shopify_expedition:request_declined'), 'Expédition refusée d’après Shopify');
    for (const t of STATUTS_TICKET) for (const c of ['f1', 'f2', 'f3', 'f4', 'f5']) assert.ok(faitEnMots(`ticket_${c}:${t}`) !== null, `${c} ${t}`);
    for (const m of STATUTS_MAIL_FUTURLOG) assert.ok(faitEnMots(`mail_futurlog_dernier:${m}`) !== null || m === 'autre', m);
    // Toutes les valeurs écrites de la table : jamais le code lui-même.
    for (const [cle, valeurs] of Object.entries(ENQUETE_FAITS_EQUIPE)) {
      for (const [v, mot] of Object.entries(valeurs)) {
        assert.equal(faitEnMots(`${cle}:${v}`), mot, `${cle}:${v}`);
        if (mot !== null) assert.ok(!mot.includes(cle) && !mot.includes(`${cle}:`), `${cle}:${v}`);
      }
    }
  });

  it('un code inconnu ou mal formé n\'est jamais montré', () => {
    for (const id of [
      'shopify_expedition:inventee', 'futurlog_etat:12', 'futurlog_colis:99', 'futurlog_transporteur:xyz', 'ticket_f9:cree', 'ticket_f1:inconnu',
      'source_inventee:oui', 'shopify_suivi:peut_etre', 'Shopify_suivi:present', 'shopify_suivi:present ', 'toString:oui', 'shopify_suivi:toString',
      'constructor:constructor', '__proto__:x', 'decision_motif:divergence_ab', 'decision_intention:suivi_colis', '', 'sans_deux_points',
    ]) assert.equal(faitEnMots(id), null, id);
    // Dans une enquête : le fait inconnu tombe, les autres restent.
    const e = mots({ faits: ['code_invente:oui', 'futurlog_etat:inconnu', 'ticket_futurlog:aucun'] })!;
    assert.deepEqual(e.faits, [ENQUETE_FAITS_EQUIPE.ticket_futurlog!.aucun]);
  });

  it('état, action ou modèle inconnus : état inconnu = aucun panneau ; action ou modèle inconnus = ligne absente', () => {
    assert.equal(mots({ etat: 'etat_invente' }), null);
    assert.equal(mots({ etat: 'toString' }), null);
    const e = mots({ prochaineAction: 'agir_seul', modeleConseille: 'T42' })!;
    assert.equal(e.action, null);
    assert.equal(e.modele, null);
    assert.equal(mots({ modeleConseille: 'F1' })!.modele, null, 'un ticket Futurlog n\'est pas une réponse type');
  });

  it('un fait au plus, le premier connu de l\'enquête ; « Colis en chemin » partout (état et fait)', () => {
    assert.equal(FAITS_MAX, 1);
    assert.deepEqual(mots({ etat: 'livre', faits: ['futurlog_etat:inconnu', 'futurlog_colis:55', 'shopify_suivi:present'] })!.faits, ['Colis en chemin']);
    // Le fait qui redit l'état est passé : le suivant est gardé.
    assert.deepEqual(mots({ etat: 'expedie_en_cours', faits: ['futurlog_colis:55', 'shopify_suivi:present'] })!.faits, ['N° de suivi présent dans Shopify']);
    assert.equal(ENQUETE_EQUIPE.etats.expedie_en_cours, ENQUETE_FAITS_EQUIPE.futurlog_colis![55]);
    assert.equal(ENQUETE_EQUIPE.etats.expedie_en_cours, ENQUETE_FAITS_EQUIPE.futurlog_etat![55]);
    assert.equal(ENQUETE_EQUIPE.etats.ticket_futurlog_ouvert, 'Réclamation envoyée à Futurlog');
    assert.equal(faitEnMots('futurlog_etat:inconnu'), null, 'sans n° de commande, « pas de nouvelle de Futurlog » serait faux');
  });

  it('avec des lignes par commande : réclamation, transporteur, état Futurlog et commande Shopify ne sont pas redits', () => {
    const redits = [
      'ticket_f1:cree', 'ticket_f5:echec', 'shopify_transporteur:colissimo', 'futurlog_transporteur:cpr', 'futurlog_etat:55', 'futurlog_colis:55',
      'shopify_expedition:fulfilled', 'shopify_annulee:oui', 'shopify_commande:introuvable',
    ];
    for (const id of redits) {
      assert.ok(faitEnMots(id) !== null, id);
      assert.deepEqual(mots({ etat: 'livre', faits: [id] }, { traitee: false, lignesCommande: true })!.faits, [], id);
      assert.deepEqual(mots({ etat: 'livre', faits: [id] })!.faits, [faitEnMots(id)], `${id} sans lignes par commande`);
    }
    // Le fait gardé est le premier que ces lignes ne disent pas.
    const e = mots({ faits: ['futurlog_colis:55', 'ticket_f1:cree', 'futurlog_transporteur:cpr', 'shopify_suivi:present'] }, { traitee: false, lignesCommande: true })!;
    assert.deepEqual(e.faits, ['N° de suivi présent dans Shopify']);
  });

  it('cinq lignes au plus (état, fait, action, réponse type, heure), quelle que soit l\'enquête', () => {
    const plein = mots({ etat: 'expedie_en_cours', prochaineAction: 'attendre_futurlog', modeleConseille: 'T2', confiance: 50, faits: ['shopify_suivi:present', 'futurlog_colis:55', 'ticket_futurlog:aucun'] })!;
    assert.deepEqual(lignesAPlat(lignesEnquete(plein)), [
      'Colis en chemin, à confirmer', 'N° de suivi présent dans Shopify', 'À faire : attendre Futurlog.',
      'Réponse type conseillée : Réclamation en cours', 'Vérifié le 13/11 à 10 h 20',
    ]);
    assert.equal(lignesAPlat(lignesEnquete(plein), false).length, 4, 'sans l\'heure (réponse de l\'agent)');
    const tous = Object.entries(ENQUETE_FAITS_EQUIPE).flatMap(([cle, v]) => Object.keys(v).map((x) => `${cle}:${x}`));
    for (const etat of ETATS_ENQUETE) for (const prochaineAction of ACTIONS_ENQUETE) for (const modeleConseille of MODELES_CONSEILLES)
      for (const lignesCommande of [false, true]) for (const traitee of [false, true]) {
        const e = mots({ etat, prochaineAction, modeleConseille, faits: tous }, { traitee, lignesCommande })!;
        assert.ok(lignesAPlat(lignesEnquete(e)).length <= 5, `${etat} ${prochaineAction} ${modeleConseille}`);
      }
  });

  it('demande close ou exception marquée réglée : l\'état et l\'heure restent, ni « À faire » ni réponse type', () => {
    const e = mots({ prochaineAction: 'relancer_futurlog', modeleConseille: 'T2', confiance: 95, faits: ['shopify_suivi:present'] }, { traitee: true, lignesCommande: false })!;
    assert.equal(e.action, null);
    assert.equal(e.modele, null);
    assert.deepEqual(lignesAPlat(lignesEnquete(e)), ['Colis en chemin', 'N° de suivi présent dans Shopify', 'Vérifié le 13/11 à 10 h 20']);
    const l = enqueteDeLaDemande(lecture({ traitee: true }), false)!;
    assert.equal(l.action, null);
    assert.equal(l.modele, null);
    assert.equal(l.etat, 'Colis en chemin');
  });

  it('réponse de l\'IA partie (`repondueParIA`) : « reprise_equipe » et « repondre_client » remplacées, et elles seules', () => {
    for (const a of ACTIONS_ENQUETE) {
      const remplacee = a === 'reprise_equipe' || a === 'repondre_client';
      assert.equal(mots({ prochaineAction: a }, { ...SANS, repondueParIA: true })!.action, remplacee ? ENQUETE_EQUIPE.repondueParIA : ENQUETE_EQUIPE.actions[a], a);
      assert.equal(mots({ prochaineAction: a }, { ...SANS, repondueParIA: false })!.action, ENQUETE_EQUIPE.actions[a], a);
      assert.equal(enqueteDeLaDemande(lecture({ enquete: enquete({ prochaineAction: a }), repondueParIA: true }), false)!.action,
        remplacee ? ENQUETE_EQUIPE.repondueParIA : ENQUETE_EQUIPE.actions[a], a);
      assert.equal(mots({ prochaineAction: a }, { traitee: true, lignesCommande: false, repondueParIA: true })!.action, null, `traitée : ${a}`);
    }
  });

  it('« indetermine » : une phrase d\'équipière, jamais suivie de « à confirmer » ; plus de titre « État incertain »', () => {
    const e = lignesEnquete(mots({ etat: 'indetermine', confiance: 10 })!);
    assert.equal(e.etat, 'Je n’ai pas pu savoir où en est sa commande');
    assert.ok(!Object.values(ENQUETE_EQUIPE.etats).some((m) => /incertain/i.test(m)));
  });

  it('confiance : jamais un nombre ; « à confirmer » sous le seuil, rien au-dessus', () => {
    assert.equal(SEUIL_A_CONFIRMER, 90);
    const sous = lignesEnquete(mots({ confiance: 89 })!);
    const au = lignesEnquete(mots({ confiance: 90 })!);
    assert.equal(sous.etat, 'Colis en chemin, à confirmer');
    assert.equal(au.etat, 'Colis en chemin');
    for (const l of [sous, au]) assert.doesNotMatch(JSON.stringify({ ...l, verifie: '' }), /\d+\s*%|\b(89|90|95)\b/);
  });

  it('jour et heure de l\'enquête à Paris : « Vérifié le 13/11 à 10 h 20 »', () => {
    assert.equal(lignesEnquete(mots()!).verifie, 'Vérifié le 13/11 à 10 h 20');
    // 23 h 30 UTC le 13 = 0 h 30 le 14 à Paris (heure d'hiver) ; une heure à un chiffre n'a pas de zéro.
    assert.equal(lignesEnquete(mots({ luLe: new Date('2026-11-13T23:30:00Z') })!).verifie, 'Vérifié le 14/11 à 0 h 30');
  });

  it('aucun mot interdit dans les mots rendus (lib/mots-equipe.ts)', () => {
    const textes = [
      ...Object.values(ENQUETE_EQUIPE.etats), ...Object.values(ENQUETE_EQUIPE.actions), ENQUETE_EQUIPE.aConfirmer, ENQUETE_EQUIPE.region, ENQUETE_EQUIPE.repondueParIA,
      ENQUETE_EQUIPE.modele('x'), ENQUETE_EQUIPE.verifieLe('13/11', '10 h 20'), DEMANDER_DEMANDE.titre, DEMANDER_DEMANDE.phrase,
      ...Object.values(ENQUETE_FAITS_EQUIPE).flatMap((v) => Object.values(v)).filter((m): m is string => m !== null),
      ...MODELES_CONSEILLES.flatMap((m) => mots({ modeleConseille: m })!.modele ?? []),
      ...['f1', 'f5'].flatMap((c) => ['prevu', 'cree', 'ambigu', 'echec'].map((s) => faitEnMots(`ticket_${c}:${s}`)!)),
      ];
    const fautifs = textes.map((t) => ({ t, mots: trouverMotsInterdits(t).map((m) => m.mot) })).filter((x) => x.mots.length > 0);
    assert.deepEqual(fautifs, []);
  });
});

describe('enquête montrée seulement si elle est ouverte, présente et sur la dernière décision', () => {
  it('cas nominal : la dernière décision, interrupteur ouvert', () => {
    const e = enqueteDeLaDemande(lecture(), false);
    assert.ok(e !== null);
    assert.equal(e.etat, 'Colis en chemin');
    assert.equal(e.action, 'À faire : attendre le transporteur.');
    assert.equal(e.modele, 'Réponse type conseillée : Colis en attente chez le transporteur');
  });
  it('enquête coupée (interrupteur absent ou autre que oui) : rien', () => {
    assert.equal(enqueteAffichable(lecture({ active: false })), null);
    assert.equal(enqueteDeLaDemande(lecture({ active: false }), false), null);
  });
  it('aucune enquête, aucune décision, lecture en échec : rien', () => {
    assert.equal(enqueteDeLaDemande(lecture({ enquete: null }), false), null);
    assert.equal(enqueteDeLaDemande(lecture({ derniereDecisionId: null }), false), null);
    assert.equal(enqueteDeLaDemande(null, false), null);
  });
  it('enquête périmée : une décision plus récente (nouveau message, envoi en échec), ou plus ancienne, que celle enquêtée : rien', () => {
    assert.equal(enqueteDeLaDemande(lecture({ derniereDecisionId: 8 }), false), null);
    assert.equal(enqueteDeLaDemande(lecture({ derniereDecisionId: 6 }), false), null);
  });
});
