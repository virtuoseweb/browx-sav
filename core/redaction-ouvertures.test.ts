// VOIEC-NORMALISATION-1124 et VOIEC-OUVERTURES-1124 (Simon, 2026-11-24 : « Il y a trop de blocage qui empêche le service de bien tourner », « même si les
// réponses sont inventées […] on personnalisera plus tard ») : marqueurs et acte remis en forme par le code avant le contrôle, consigne de seconde écriture
// pour `montant` et `fuite`, voie C ouverte en ombre sur les exceptions du onzième rejeu qui ne la tentaient jamais. Chemin réel : router() (constat du
// recours posé, comme en ombre), preparerRedaction(), exclusionRedaction(), traiterRedaction() sur un client Claude doublé (aucun appel réseau) et un
// dépôt doublé. Données synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { construireMimeEnvoi } from '../connectors/gmail-envoi.ts';
import { MARQUEUR_PERSONNALISER, porteUnMarqueur } from './a-personnaliser.ts';
import { entreeReprise } from './banc-reprise.ts';
import type { OptionsReprise } from './banc-reprise.ts';
import { client, CORPS_OK, FORMATION, JUGE_OK, redige, reprise } from './banc-redaction.ts';
import { filtrerGabarit } from './filtre-texte-ia.ts';
import { ErreurModele, refuserAPersonnaliser } from './modeles.ts';
import {
  compteurRedaction, controlerRedaction, exclusionRedaction, ficheApprise, libelleMarqueur, normaliserRedaction, preparerRedaction, SYSTEME_SECONDE, traiterRedaction,
} from './redaction.ts';
import type { Apprentissage, DemandeTraitement, DepotRedaction } from './redaction.ts';
import { router } from './route.ts';
import type { Entree, Sortie } from './route/types.ts';

function jouer(cl: ReturnType<typeof client>, d: Omit<DemandeTraitement, 'message' | 'texte' | 'noms' | 'simulation'> & { texte?: string; noms?: string[] }) {
  const appris: (Apprentissage | null)[] = [];
  const lignes: { issue: string; acte: string | null; gabarit: string | null }[] = [];
  const depot: DepotRedaction = {
    deposer: async (l, a) => { lignes.push({ issue: l.issue, acte: l.acte, gabarit: l.gabarit }); appris.push(a); return a === null ? null : { naissance: 'creer', modeleId: 9 }; },
    enregistrerAppel: async () => true, reemploi: async () => true,
  };
  const k: string[] = [];
  const texte = d.texte ?? FORMATION;
  return traiterRedaction(depot, cl as never, { ...d, message: { objet: 'Question', texte }, texte, noms: d.noms ?? [], simulation: { filId: 'f', rang: 1, versionOmbre: 'v' } },
    compteurRedaction(0, 30), (x) => k.push(x)).then((issue) => ({ issue, k, appris, lignes }));
}
const controle = (corps: string, acte: 'information' | 'question_precision' | 'orientation' = 'information', noms: string[] = []) => {
  const n = normaliserRedaction(corps, acte, noms);
  return { n, c: controlerRedaction({ corps: n.corps, acte: n.acte, faitsCites: [], disponibles: ['sans_commande'], noms }) };
};
const exact = (t: string): string[] => [...t.matchAll(MARQUEUR_PERSONNALISER)].map((m) => m[0]);

describe('point 1 : marqueurs de forme voisine remis en forme par le code, toujours bloquants à l\'envoi réel', () => {
  const levees: [string, string, string][] = [
    ['deux-points collés', 'Le délai dépend de la zone : [à personnaliser: délai par zone].', '[à personnaliser : délai par zone]'],
    ['espace insécable avant les deux-points', 'Les frais de votre demande figurent dans la page de la boutique : [à personnaliser : frais].', '[à personnaliser : frais]'],
    ['majuscule', 'Les frais figurent ici : [À personnaliser : frais de port].', '[à personnaliser : frais de port]'],
    ['chiffre dans le libellé', 'Le délai indicatif est de [à personnaliser : 3 jours ouvrés].', '[à personnaliser : jours ouvrés]'],
    ['ponctuation dans le libellé', 'La page à consulter est [à personnaliser : lien (page FAQ), si besoin].', '[à personnaliser : lien page FAQ si besoin]'],
    ['autre crochet', 'Ce produit est [nom du produit] et l\'équipe vérifie sa disponibilité.', '[à personnaliser : nom du produit]'],
    ['crochet vide', 'L\'équipe vérifie la référence : [].', '[à personnaliser : valeur]'],
    ['valeur fictive', 'L\'équipe vérifie la référence : [valeur fictive à personnaliser].', '[à personnaliser : valeur]'],
  ];
  for (const [nom, corps, attendu] of levees) it(`levé : ${nom}`, () => {
    // Avant : refusé (`variable`) par le contrôle strict, qui reste celui de la correction de l'équipe.
    assert.equal(controlerRedaction({ corps, acte: 'information', faitsCites: [], disponibles: ['sans_commande'], noms: [] }).issue, 'filtre');
    const { n, c } = controle(corps);
    assert.equal(c.issue, 'ok', JSON.stringify(c));
    assert.deepEqual(exact(n.corps), [attendu]);
    assert.ok(n.corrections.includes('marqueur'), JSON.stringify(n));
    const corpsEnvoye = c.gabarit!.replace('{prenom}', 'Prénom');
    assert.equal(porteUnMarqueur(corpsEnvoye), true);
    assert.throws(() => refuserAPersonnaliser({ corps: corpsEnvoye, objet: null }), (e: unknown) => e instanceof ErreurModele && e.code === 'a_personnaliser');
    assert.throws(() => construireMimeEnvoi('sav@exemple.test', { filId: 'f', destinataire: 'cliente@exemple.test', messageId: '<a@exemple.test>', messageIdClient: '<b@exemple.test>', objetOrigine: 'Question', texte: corpsEnvoye } as never),
      (e: unknown) => (e as { code?: string }).code === 'texte_a_personnaliser');
  });
  it('libellé : lettres, espaces, apostrophes et tirets, 60 caractères au plus coupés au mot, un jeton du nom de la cliente devient « valeur »', () => {
    assert.equal(libelleMarqueur('adresse d’un point de vente'), 'adresse d’un point de vente');
    const long = libelleMarqueur('programme détaillé de la formation au rehaussement de cils pour débutantes et confirmées');
    assert.ok([...long].length <= 60 && !long.endsWith(' '), long);
    const { n, c } = controle('L\'équipe vérifie la demande de [Durand] : [à personnaliser : nom de Marie].', 'information', ['Marie Durand']);
    assert.equal(c.issue, 'ok', JSON.stringify(c));
    assert.deepEqual(exact(n.corps), ['[à personnaliser : valeur]', '[à personnaliser : valeur]']);
    assert.ok(n.corrections.includes('marqueur_donnee'));
    assert.ok(!/durand|marie/i.test(n.corps));
  });
  it('donnée dans le crochet, noms inconnus du service : adresse, e-mail, titre et nom, lien, n° deviennent « valeur » ; un libellé ordinaire reste', () => {
    for (const brut of ['[12 rue des Lilas]', '[m.dupont@exemple.fr]', '[Madame Dupont]', '[à personnaliser : Jeanne Martin]', '[www.exemple.fr/formations]', '[à personnaliser : commande n° 12345]']) {
      const { n, c } = controle(`L'équipe vérifie votre demande et la page de la boutique : ${brut}.`);
      assert.equal(c.issue, 'ok', `${brut} ${JSON.stringify(c)}`);
      assert.deepEqual(exact(n.corps), ['[à personnaliser : valeur]'], brut);
      assert.deepEqual(n.corrections, ['marqueur_donnee'], brut);
    }
    assert.deepEqual(exact(controle('L\'équipe vérifie votre demande et la page de la boutique : [à personnaliser : adresse du point de vente].').n.corps), ['[à personnaliser : adresse du point de vente]']);
  });
  it('symbole de devise collé au marqueur absorbé ; un montant chiffré, même cité par la cliente, reste refusé', () => {
    const { n, c } = controle('Les frais de retour sont de [à personnaliser : montant] € selon la zone.');
    assert.equal(c.issue, 'ok', JSON.stringify(c));
    assert.ok(n.corrections.includes('devise_marqueur'));
    for (const corps of ['Votre demande concernant les 45,90 € est notée.', 'Votre demande concernant les 30 euros est notée.', 'Les frais de retour sont de [à personnaliser : montant] 30 €.']) {
      const r = controle(corps).c;
      assert.equal(r.issue, 'filtre', corps);
      assert.ok(r.regles.includes('montant'), corps);
    }
  });
  it('salutation doublée en tête retirée ; `{prenom}` ailleurs, accolade inconnue, `{commande}` sans commande ancrée, crochet ouvert : refusés', () => {
    const { n, c } = controle('Bonjour {prenom}, nos formations sont ouvertes à toutes les professionnelles.');
    assert.equal(c.issue, 'ok', JSON.stringify(c));
    assert.equal(c.gabarit, 'Bonjour {prenom},\n\nNos formations sont ouvertes à toutes les professionnelles.');
    assert.deepEqual(n.corrections, ['salutation_doublee']);
    for (const [corps, issue] of [
      ['Nos formations sont ouvertes, {prenom}, à toutes les professionnelles.', 'variable'],
      ['Le produit {nom_produit} est vérifié par l\'équipe.', 'filtre'],
      ['Votre commande {commande} est bien notée par l\'équipe.', 'variable'],
      ['Le délai dépend de la zone : [à personnaliser : délai.', 'filtre'],
    ] as const) assert.equal(controle(corps).c.issue, issue, corps);
  });
  it('bout en bout : premier appel accepté sans seconde écriture, normalisation comptée, gabarit né inactif (marqueur)', async () => {
    const { entree, sortie } = reprise();
    const cl = client(redige('Nous avons bien reçu votre demande. L\'équipe vérifie : [À personnaliser: programme de la formation].'), JUGE_OK);
    const r = await jouer(cl, { sortie, entree });
    assert.equal(r.issue, 'ok', JSON.stringify(r.k));
    assert.equal(cl.appels.length, 2, 'rédacteur puis juge');
    assert.ok(r.k.includes('redaction_normalisation_marqueur') && !r.k.some((x) => x.startsWith('redaction_seconde')), JSON.stringify(r.k));
    assert.deepEqual(exact(r.appris[0]!.gabarit), ['[à personnaliser : programme de la formation]']);
    assert.equal(r.appris[0]!.etat, 'appris');
  });
});

describe('point 2 : acte relu par le compte des « ? »', () => {
  const { entree, sortie } = reprise();
  it('une question sous `information` : relue `question_precision`, ligne et modèle né portent l\'acte relu, fiche du moteur en rôle question', async () => {
    const cl = client(redige('Pouvez-vous préciser le produit concerné par votre demande ?', { acte: 'information' }), JUGE_OK);
    const r = await jouer(cl, { sortie, entree });
    assert.equal(r.issue, 'ok', JSON.stringify(r.k));
    assert.ok(r.k.includes('redaction_normalisation_acte_question_precision'), JSON.stringify(r.k));
    assert.deepEqual(r.lignes.map((l) => l.acte), ['question_precision']);
    assert.equal(r.appris[0]!.acte, 'question_precision');
    assert.equal(ficheApprise({ id: 9, intention: 'autre_sav', acte: r.appris[0]!.acte, socle: r.appris[0]!.socle, gabarit: r.appris[0]!.gabarit }).role, 'question');
  });
  it('aucune question sous `question_precision` : relue `information`', () => {
    const { n, c } = controle('Nos formations sont ouvertes à toutes les professionnelles.', 'question_precision');
    assert.deepEqual([n.acte, c.issue, n.corrections], ['information', 'ok', ['acte_information']]);
  });
  it('restent refusés : deux questions, `orientation` avec une question ; un « ? » dans un crochet ne compte plus (libellé nettoyé)', () => {
    assert.equal(controle('Quel produit ? Quelle commande ?', 'question_precision').c.issue, 'acte');
    assert.equal(controle('Quel produit ? Quelle commande ?', 'information').c.issue, 'acte');
    assert.equal(controle('Où trouvez-vous la notice ?', 'orientation').c.issue, 'acte');
    const { n, c } = controle('L\'équipe vérifie votre demande et la page de la boutique : [à personnaliser : quelle page ?].', 'information');
    assert.deepEqual([n.acte, c.issue], ['information', 'ok']);
  });
});

describe('point 3 : montant et fuite restent fermés ; la seconde écriture nomme leur remède', () => {
  it('consigne de seconde écriture : montant (aucun symbole, même un montant cité), fuite, variable, acte', () => {
    assert.match(SYSTEME_SECONDE, /code montant : n'écris aucun montant/);
    assert.match(SYSTEME_SECONDE, /même un montant cité par la cliente/);
    assert.match(SYSTEME_SECONDE, /code fuite ou nom_client/);
    assert.match(SYSTEME_SECONDE, /code variable/);
    assert.match(SYSTEME_SECONDE, /code acte/);
  });
  it('montant repris de la cliente : refusé, relancé une fois avec le code `montant` et la consigne qui le remplace par un marqueur', async () => {
    const { entree, sortie } = reprise();
    const cl = client(redige('Votre demande concernant les 45 € de frais est notée ; l\'équipe vérifie.'), redige('Votre demande concernant les frais est notée ; l\'équipe vérifie : [à personnaliser : montant].'), JUGE_OK);
    const r = await jouer(cl, { sortie, entree });
    assert.equal(r.issue, 'ok', JSON.stringify(r.k));
    assert.match(String(cl.appels[1].messages[0].content), /<regles_refusees>filtre, montant<\/regles_refusees>/);
    assert.match(JSON.stringify(cl.appels[1].system), /code montant/);
  });
  it('fuite gardée : un nom de personne, deux mots capitalisés (nom de gamme compris, faux positif possible non prouvé dans les textes de Brow.X)', () => {
    assert.ok(filtrerGabarit('Bonjour {prenom},\n\nMadame Dupont, l\'équipe vérifie votre demande.').includes('fuite'));
    assert.ok(filtrerGabarit('Bonjour {prenom},\n\nLe Brow Lift et le Lash Lift sont vérifiés par l\'équipe.').includes('fuite'));
    assert.ok(!filtrerGabarit('Bonjour {prenom},\n\nLe rehaussement de cils est vérifié par l\'équipe.').includes('fuite'));
  });
});

describe('point 4 : voie C ouverte en ombre sur les exceptions du onzième rejeu, levée comptée ; fermetures gardées', () => {
  const avecConstat = (o: OptionsReprise, texte = FORMATION): { entree: Entree; sortie: Sortie } => {
    const entree = { ...entreeReprise(texte, o), constatRecours: true };
    return { entree, sortie: router(entree) };
  };
  const tenter = (entree: Entree, avant: Sortie, apres: Sortie = avant) => {
    const p = preparerRedaction(avant, apres, entree);
    if ('nonTentee' in p) return { nonTentee: p.nonTentee };
    const levees: string[] = [...(p.levees ?? [])];
    return { exclue: exclusionRedaction({ sortie: p.sortie, entree, texte: FORMATION, faitsRelus: p.faitsRelus, levees }), levees };
  };
  it('moteur_passe sur intention_autre_sav_sans_flux, A autre_sav et B hors_perimetre (VOIEC-MOTEUR-PASSE-CAUSE) : tentée, `divergence_relue` ; A et B autres que les faits : fermée', () => {
    const { entree, sortie: s } = avecConstat({ b: { intention: 'hors_perimetre' } });
    assert.deepEqual([s.motif, s.diagnostic.reprise?.intention], ['intention_autre_sav_sans_flux', 'autre_sav']);
    const sortie = { ...s, diagnostic: { ...s.diagnostic, etape: 'moteur_passe' } };
    assert.deepEqual(tenter(entree, sortie), { exclue: null, levees: ['divergence_reprise'] });
    const deux = entreeReprise(FORMATION, { intention: 'facture', b: { intention: 'suivi_colis' } });
    assert.equal(exclusionRedaction({ sortie, entree: deux, texte: FORMATION }), 'divergence_ab');
  });
  it('classification_absente, une lecture en échec : relue sur l\'autre, `classification_partielle` ; deux lectures en échec : non tentée', () => {
    for (const nulle of ['A', 'B'] as const) {
      const { entree, sortie } = avecConstat({ entree: (e) => { e[nulle] = null; } });
      assert.equal(sortie.motif, 'classification_absente');
      const t = tenter(entree, sortie);
      assert.equal('exclue' in t && t.exclue, null, nulle);
      assert.ok('levees' in t && t.levees!.includes('classification_partielle'), JSON.stringify(t));
    }
    const { entree, sortie } = avecConstat({ entree: (e) => { e.A = null; e.B = null; } });
    assert.deepEqual(tenter(entree, sortie), { nonTentee: 'sans_faits_classification_absente' });
    // Hors relecture (chemin du moteur), une lecture nulle ferme toujours.
    const moteur = reprise();
    assert.equal(exclusionRedaction({ sortie: moteur.sortie, entree: { ...moteur.entree, B: null }, texte: FORMATION }), 'classifieur');
  });
  it('langue_non_concordante, A et B de même intention, A d\'une autre langue : B relu (avant : jamais relu, sans faits), `langue_discordante`', () => {
    const { entree, sortie } = avecConstat({ a: { langue: 'en' } });
    assert.equal(sortie.motif, 'langue_non_concordante');
    const t = tenter(entree, sortie);
    assert.equal('exclue' in t && t.exclue, null, JSON.stringify(t));
    // Simon, 2026-12-15 : la relecture du recours n'a plus de porte de langue ; la lecture se relit sans passer par B seul (`langue_relue_b` facultatif).
    assert.ok('levees' in t && t.levees!.includes('langue_discordante'), JSON.stringify(t));
  });
  it('remise du recours à l\'équipe : `geste_commercial` tentée ; `reclamation` et une action préparée (`recours_action`) restent à l\'équipe', () => {
    const { entree, sortie } = reprise();
    const apres = (etape: string, raison: string | null) => ({ ...sortie, diagnostic: { ...sortie.diagnostic, etape, recours: { raison } } }) as unknown as Sortie;
    const geste = preparerRedaction(sortie, apres('recours_equipe', 'geste_commercial'), entree);
    assert.ok(!('nonTentee' in geste) && geste.levees?.includes('geste_commercial'), JSON.stringify(geste));
    assert.deepEqual(preparerRedaction(sortie, apres('recours_equipe', 'reclamation'), entree), { nonTentee: 'recours_equipe_reclamation' });
    assert.deepEqual(preparerRedaction(sortie, apres('recours_action', null), entree), { nonTentee: 'recours_action' });
  });
  it('bout en bout : classification partielle jusqu\'au gabarit accepté, levée comptée ; santé dans le texte : toujours fermée', async () => {
    const { entree, sortie } = avecConstat({ entree: (e) => { e.B = null; } });
    const cl = client(redige('Nos formations sont ouvertes à toutes les professionnelles ; l\'équipe vérifie : [à personnaliser : programme].'), JUGE_OK);
    const r = await jouer(cl, { sortie, apres: sortie, entree });
    assert.equal(r.issue, 'ok', JSON.stringify(r.k));
    assert.ok(r.k.includes('redaction_levee_classification_partielle') && r.k.includes('redaction_ouverture_recours_sans_decision'), JSON.stringify(r.k));
    const texte = 'Bonjour, votre colle peut-elle provoquer une allergie aux yeux ? Proposez-vous des formations ?';
    const sante = avecConstat({ entree: (e) => { e.B = null; } }, texte);
    const r2 = await jouer(client(redige('x'), JUGE_OK), { sortie: sante.sortie, apres: sante.sortie, entree: sante.entree, texte });
    assert.equal(r2.issue, null);
    assert.ok(r2.k.some((x) => /^redaction_(exclue_(dure_)?sante|non_tentee)/.test(x)), JSON.stringify(r2.k));
  });
});

// SECONDE-NOMMEE-1219 : les vrais classifieurs lisent la même demande principale et nomment la seconde à part (`intentionSeconde`) ; avant, le rédacteur
// ne recevait que la principale et ne répondait pas à la seconde question.
describe('message à deux demandes : la seconde intention nommée par les classifieurs est remise au rédacteur', () => {
  const contenuDe = (cl: ReturnType<typeof client>): string => JSON.stringify(cl.appels[0]?.messages ?? cl.appels[0]);
  it('A et B lisent la même principale et nomment la seconde : `<intention>` porte les deux', async () => {
    // Sortie du cas passant (reprise du moteur), entrée du message mêlé : la garde `mixte` est levée par le code de la rédaction, comme dans redaction.test.ts.
    const { sortie } = reprise();
    const entree = entreeReprise(FORMATION, { a: { mixed: true, intentionSeconde: 'facture' }, b: { mixed: true, intentionSeconde: 'facture' } });
    const cl = client(redige(CORPS_OK), JUGE_OK);
    const r = await jouer(cl, { sortie, entree });
    assert.ok(cl.appels.length >= 1, JSON.stringify(r.k));
    assert.match(contenuDe(cl), /<intention>[a-z_]+ et facture<\/intention>/);
  });
  it('message simple : une seule intention, comme avant', async () => {
    const { entree, sortie } = reprise();
    const cl = client(redige(CORPS_OK), JUGE_OK);
    await jouer(cl, { sortie, entree });
    assert.match(contenuDe(cl), /<intention>[a-z_]+<\/intention>/);
  });
});
