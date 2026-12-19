import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import {
  LIGNE_DETAIL, construireRapportQuotidien, fenetreDuRapport, heureDeRecapitulatif, jourDeParis, nommer, phraseDeFenetre, quandEnMots, veilleOuvree, verifierSansDonneeClient,
} from './recapitulatif.ts';
import { anciennete, composerJournal, ecrireRepere, lireRepere } from '../store/journal-jour.ts';
import type { JournalLu } from '../store/journal-jour.ts';

// Mardi 10 novembre 2026, 17 h 45 à Paris.
const MAINTENANT = new Date('2026-11-10T16:45:00Z');
const JOUR_MS = 86_400_000;
const il_y_a = (jours: number) => new Date(MAINTENANT.getTime() - jours * JOUR_MS);

const VIDE: JournalLu = {
  debut: new Date('2026-11-09T16:45:00Z'), fin: MAINTENANT, maintenant: MAINTENANT, observation: 'observation',
  fiches: [], laissees: [], reponses: [], prevues: [], annulees: 0, brouillons: 0, ticketsSimules: 0, tickets: [], clotures: [], classees: [], ignores: 0, attenteFuturlog: [], attenteCliente: [],
  anomalies: { alertes: [], envoisEchec: 0, envoisIncertains: 0, ticketsEchec: 0, ticketsIncertains: 0, passagesEchec: 0, sujetsCoupes: [] },
};

const JOURNEE: JournalLu = {
  ...VIDE,
  fiches: [{ dossierId: 7, code: 'F2', depuis: il_y_a(3) }],
  laissees: [{ dossierId: 11, urgente: true }, { dossierId: 12, urgente: false }, { dossierId: null, urgente: false }],
  reponses: [
    { dossierId: 20, code: 'T11', fait: false }, { dossierId: 21, code: 'T11', fait: false }, { dossierId: 22, code: 'T1', fait: false },
    { dossierId: 23, code: 'T10', fait: false },
  ],
  tickets: [{ dossierId: 24, code: 'F1', fait: false }, { dossierId: 25, code: 'F4', fait: false }],
  clotures: [{ dossierId: 30 }],
  classees: [{ dossierId: 31 }, { dossierId: 32 }],
  ignores: 4,
  attenteFuturlog: [{ dossierId: 40, code: 'F1', depuis: il_y_a(9) }, { dossierId: 41, code: 'F3', depuis: il_y_a(2) }],
  attenteCliente: [{ dossierId: 42, depuis: il_y_a(1.5) }],
  anomalies: { ...VIDE.anomalies, alertes: ['passage_manquant'], envoisIncertains: 1 },
};

describe('rapport quotidien : composition', () => {
  it('ordre des sections : à faire en tête, puis le service, l’attente, les anomalies ; en-tête d’observation', () => {
    const { objet, texte, omises } = construireRapportQuotidien(JOURNEE);
    assert.equal(objet, '[SAV Brow.X] Rapport du 10/11');
    assert.equal(omises, 0);
    const lignes = texte.split('\n');
    assert.equal(lignes[0], 'Rapport du SAV Brow.X du 10/11.');
    assert.equal(lignes[1], 'Depuis lundi 9 novembre à 17 h 45.');
    assert.match(lignes[2]!, /^Mode observation : le service n’envoie rien/);
    const titres = ['À faire par l’équipe', 'Ce que le service aurait fait seul', 'Demandes en attente, en ce moment', 'Anomalies'].map((t) => lignes.indexOf(t));
    assert.ok(titres.every((i) => i > 0), String(titres));
    assert.deepEqual([...titres].sort((a, b) => a - b), titres, 'sections dans l’ordre');
    // La fiche à valider arrive en tête, avant même les demandes laissées à l’équipe.
    assert.equal(lignes[titres[0]! + 1], '- Réclamations Futurlog à valider : 1, la plus ancienne depuis 3 jours.');
    assert.equal(lignes[titres[0]! + 2], '- Demandes laissées à l’équipe : 3, dont 1 urgente.');
    assert.equal(lignes.at(-2), LIGNE_DETAIL);
  });

  it('ce que le service aurait fait : réponses par modèle (noms de l’équipe, ordre des codes), tickets, relance F4, clôtures, classements, ignorés', () => {
    const { texte } = construireRapportQuotidien(JOURNEE);
    const service = texte.split('Ce que le service aurait fait seul\n')[1]!.split('\n\n')[0]!.split('\n');
    assert.deepEqual(service, [
      '- Aurait envoyé « Colis en attente chez le transporteur » : 1.',
      '- Aurait envoyé « Commande en préparation » : 1.',
      '- Aurait envoyé « Colis en acheminement » : 2.',
      '- Aurait ouvert une réclamation Futurlog (colis immobile) : 1.',
      '- Aurait relancé Futurlog (erreur de préparation) : 1.',
      '- Demandes closes : 1.',
      '- Lues et classées sans réponse : 2.',
      '- E-mails ignorés (robots, réponses automatiques) : 4.',
    ]);
  });

  it('attente avec ancienneté, sans relance vers Futurlog (H10) ; anomalies en mots', () => {
    const { texte } = construireRapportQuotidien(JOURNEE);
    assert.match(texte, /^- À Futurlog de répondre : 2, la plus ancienne depuis 9 jours\. Sans réponse, le service relance Futurlog tous les 4 jours\.$/m);
    assert.match(texte, /^- À la cliente de répondre : 1, la plus ancienne depuis 1 jour\.$/m);
    assert.match(texte, /^- Alertes : 1 \(tournée manquante 1\)\.$/m);
    assert.match(texte, /^- Réponses à l’envoi incertain, à vérifier dans Gmail : 1\.$/m);
  });

  it('hors observation (réglages ouverts) : « a fait » pour une écriture réelle, « aurait » pour le reste, sans en-tête d’observation', () => {
    const reel: JournalLu = {
      ...VIDE, observation: 'reel',
      reponses: [{ dossierId: 1, code: 'T1', fait: true }, { dossierId: 2, code: 'T1', fait: false }],
      tickets: [{ dossierId: 3, code: 'F1', fait: true }],
      prevues: [{ dossierId: 4, code: 'T11' }],
    };
    const { texte } = construireRapportQuotidien(reel);
    assert.doesNotMatch(texte, /Mode observation/);
    assert.match(texte, /^Ce que le service a fait ou aurait fait seul$/m, 'lignes mêlées : le titre dit les deux');
    assert.match(construireRapportQuotidien({ ...reel, reponses: [{ dossierId: 1, code: 'T1', fait: true }] }).texte, /^Ce que le service a fait seul$/m);
    assert.match(texte, /^- A envoyé « Colis en attente chez le transporteur » : 1\.$/m);
    assert.match(texte, /^- Aurait envoyé « Colis en attente chez le transporteur » : 1\.$/m);
    assert.match(texte, /^- Va envoyer « Colis en acheminement » \(pas encore parti\) : 1\.$/m);
    assert.match(texte, /^- A ouvert une réclamation Futurlog \(colis immobile\) : 1\.$/m);
  });

  it('réglages illisibles : écrit comme en observation, et le dit', () => {
    const { texte } = construireRapportQuotidien({ ...VIDE, observation: 'illisible' });
    assert.match(texte, /^Réglages illisibles : le rapport est écrit comme en mode observation\.$/m);
    assert.match(texte, /^Ce que le service aurait fait seul$/m);
  });

  it('une période vide : « aucune » pour l’équipe et l’attente, « Rien » pour le service, « Aucune » anomalie', () => {
    const { texte } = construireRapportQuotidien(VIDE);
    assert.match(texte, /^- Demandes laissées à l’équipe : aucune\.$/m);
    assert.match(texte, /^- Rien sur cette période\.$/m);
    assert.match(texte, /^- À Futurlog de répondre : aucune\.$/m);
    assert.match(texte, /^Anomalies\n- Aucune\.$/m);
  });

  it('une ligne refusée par le filtre est omise et comptée ; le rapport part quand même', () => {
    // Une attente datée de 1970 donne plus de 20 000 jours : cinq chiffres, refusés par verifierSansDonneeClient (chemin réel du job).
    const fautif: JournalLu = { ...JOURNEE, attenteCliente: [{ dossierId: 42, depuis: new Date(0) }] };
    const { texte, omises } = construireRapportQuotidien(fautif);
    assert.equal(omises, 1);
    assert.doesNotMatch(texte, /En attente de la cliente/);
    assert.match(texte, /^- Lignes omises car elles semblaient contenir une donnée de cliente : 1\.$/m);
    assert.match(texte, /^- À Futurlog de répondre : 2,/m, 'les autres lignes restent');
    assert.doesNotMatch(texte, /\d{5,}/);
  });

  it('un nom qui porterait une adresse ou un n° de commande (nommer injecté) : ligne omise, jamais dans le texte', () => {
    const c = composerJournal({ ...VIDE, reponses: [{ dossierId: 1, code: 'T1', fait: false }, { dossierId: 2, code: 'T2', fait: false }] }, {
      nommer: (code) => (code === 'T1' ? 'cliente@exemple.test' : 'commande #15400'), filtrer: verifierSansDonneeClient, present: true, fenetre: 'Fenêtre.',
    });
    assert.equal(c.omises, 2);
    const tout = JSON.stringify(c);
    assert.doesNotMatch(tout, /@|#\d|15400/);
  });

  it('l’e-mail ne porte ni @, ni #chiffre, ni suite de 5 chiffres, ni n° de demande, même quand les lectures en portent', () => {
    const { objet, texte } = construireRapportQuotidien({
      ...JOURNEE,
      laissees: [{ dossierId: 154001, urgente: false }],
      clotures: [{ dossierId: 99999 }],
      attenteFuturlog: [{ dossierId: 12345, code: 'F1', depuis: il_y_a(4) }],
    });
    const tout = `${objet}\n${texte}`;
    assert.doesNotMatch(tout, /@/);
    assert.doesNotMatch(tout, /#\d/);
    assert.doesNotMatch(tout, /\d{5,}/);
    for (const id of ['154001', '99999', '12345']) assert.ok(!tout.includes(id), id);
  });

  it('les dossiers suivent chaque ligne de la composition (pour la page), dédoublonnés et sans null', () => {
    const c = composerJournal(JOURNEE, { nommer, filtrer: verifierSansDonneeClient, present: true, fenetre: 'F.' });
    const aFaire = c.sections.find((s) => s.cle === 'a_faire')!;
    assert.deepEqual(aFaire.lignes.map((l) => l.dossiers), [[7], [11, 12]]);
    const service = c.sections.find((s) => s.cle === 'service')!;
    assert.deepEqual(service.lignes[2]!.dossiers, [20, 21]);
  });

  it('page d’un jour passé : pas de section d’attente (photo du présent seulement)', () => {
    const c = composerJournal(JOURNEE, { nommer, filtrer: verifierSansDonneeClient, present: false, fenetre: 'F.' });
    assert.deepEqual(c.sections.map((s) => s.cle), ['a_faire', 'service', 'anomalies']);
  });

  it('verifierSansDonneeClient refuse @, un n° de commande, une suite de 5 chiffres, un code postal collé', () => {
    assert.throws(() => verifierSansDonneeClient('mail : a@b.test'), /donnée client/);
    assert.throws(() => verifierSansDonneeClient('commande #15400'), /donnée client/);
    assert.throws(() => verifierSansDonneeClient('suivi 1540012'), /donnée client/);
    assert.throws(() => verifierSansDonneeClient('75011 Paris'), /donnée client/);
    assert.doesNotThrow(() => verifierSansDonneeClient('Demandes laissées à l’équipe : 12, dont 3 urgentes.'));
  });

  it('noms : vocabulaire de l’équipe, « autre » pour un code inconnu', () => {
    assert.equal(nommer('T11'), 'Colis en acheminement');
    assert.equal(nommer('F3'), 'livré non reçu');
    assert.equal(nommer('X9'), 'autre');
    // Lot V6 : la réponse tirée de la base (code BASE, jamais un modèle de /modeles) est nommée pour l'équipe, jamais « autre » ni le code.
    assert.equal(nommer('BASE'), 'Réponse tirée de la base');
    assert.equal(anciennete(il_y_a(0.5), MAINTENANT), 'moins d’un jour');
  });
});

describe('revue adverse de la tranche 4 : composition', () => {
  it('observation et écriture réelle : jamais « n’envoie rien » ; sans écriture réelle, la phrase d’observation reste', () => {
    const parti = construireRapportQuotidien({ ...VIDE, reponses: [{ dossierId: 1, code: 'T1', fait: true }] }).texte;
    assert.doesNotMatch(parti, /n’envoie rien/);
    assert.match(parti, /^Mode observation en ce moment ; des réponses ou des réclamations sont pourtant parties sur cette période\.$/m);
    const ticket = construireRapportQuotidien({ ...VIDE, tickets: [{ dossierId: 1, code: 'F1', fait: true }] }).texte;
    assert.doesNotMatch(ticket, /n’envoie rien/);
    assert.match(construireRapportQuotidien(JOURNEE).texte, /^Mode observation : le service n’envoie rien/m);
  });

  it('comptes par demande : trois décisions d’une même demande laissée valent 1, une décision sans demande compte à part', () => {
    const lu: JournalLu = { ...VIDE, laissees: [{ dossierId: 5, urgente: false }, { dossierId: 5, urgente: true }, { dossierId: 5, urgente: true }, { dossierId: null, urgente: false }] };
    assert.match(construireRapportQuotidien(lu).texte, /^- Demandes laissées à l’équipe : 2, dont 1 urgente\.$/m);
    const f: JournalLu = { ...VIDE, fiches: [{ dossierId: 7, code: 'F2', depuis: il_y_a(2) }, { dossierId: 7, code: 'F3', depuis: il_y_a(1) }] };
    assert.match(construireRapportQuotidien(f).texte, /^- Réclamations Futurlog à valider : 1, la plus ancienne depuis 2\sjours\.$/m);
  });

  it('jour passé (present faux) : ni fiches, ni sujets en pause, ni phrase de mode, ni attente', () => {
    const lu: JournalLu = { ...JOURNEE, anomalies: { ...JOURNEE.anomalies, sujetsCoupes: ['flux_1'] } };
    const c = composerJournal(lu, { nommer, filtrer: verifierSansDonneeClient, present: false, fenetre: 'F.' });
    const tout = [...c.entete, ...c.sections.flatMap((x) => x.lignes.map((l) => l.texte))].join('\n');
    assert.doesNotMatch(tout, /à valider|en pause|Mode observation|En attente de/);
    const aujourdhui = composerJournal(lu, { nommer, filtrer: verifierSansDonneeClient, present: true, fenetre: 'F.' });
    const tout2 = [...aujourdhui.entete, ...aujourdhui.sections.flatMap((x) => x.lignes.map((l) => l.texte))].join('\n');
    assert.match(tout2, /Réclamations Futurlog à valider : 1/);
    assert.match(tout2, /^Sujets en pause automatique, en ce moment : Suivi de colis\.$/m, 'le sujet par son nom d’équipe');
  });

  it('réponses annulées, brouillons et réclamations préparées du mode brouillon : comptés dans ce que le service a fait', () => {
    const { texte } = construireRapportQuotidien({ ...VIDE, annulees: 2, brouillons: 3, ticketsSimules: 1 });
    assert.match(texte, /^- Réponses prévues puis annulées avant l’envoi : 2\.$/m);
    assert.match(texte, /^- Brouillons de réponse posés dans Gmail : 3\.$/m);
    assert.match(texte, /^- Réclamations Futurlog préparées sans être ouvertes : 1\.$/m);
  });

  it('fenêtre dite : rapport redonné le même jour ; période sautée au-delà du plafond, en anomalie', () => {
    const redonne = phraseDeFenetre({ debut: new Date('2026-11-09T16:45:00Z'), fin: new Date('2026-11-10T08:00:00Z') }, new Date('2026-11-09T16:45:00Z'), MAINTENANT);
    assert.deepEqual(redonne, { fenetre: 'Rapport redonné (déjà produit aujourd’hui à 9 h 00) : depuis lundi 9 novembre à 17 h 45.', anomalies: [] });
    const vieux = { debut: new Date('2026-10-20T15:45:00Z'), fin: new Date('2026-10-21T15:45:00Z') };
    const f = fenetreDuRapport(vieux, MAINTENANT);
    const saute = phraseDeFenetre(vieux, f.debut, f.fin);
    assert.equal(saute.fenetre, 'Depuis samedi 31 octobre à 17 h 45.');
    assert.deepEqual(saute.anomalies, ['Période sans rapport, non couverte : de mercredi 21 octobre à 17 h 45 à samedi 31 octobre à 17 h 45.']);
    const texte = construireRapportQuotidien({ ...VIDE, debut: f.debut }, vieux).texte;
    assert.match(texte, /^- Période sans rapport, non couverte : de mercredi 21 octobre/m);
    assert.deepEqual(phraseDeFenetre({ debut: new Date('2026-11-08T16:45:00Z'), fin: new Date('2026-11-09T16:45:00Z') }, new Date('2026-11-09T16:45:00Z'), MAINTENANT).anomalies, []);
  });
});

describe('fenêtre « depuis le dernier rapport »', () => {
  const repere = (debut: string, fin: string) => ({ debut: new Date(debut), fin: new Date(fin) });

  it('premier rapport (aucun repère) : depuis la veille ouvrée à 20 h 15 ; le lundi, depuis le vendredi', () => {
    assert.deepEqual(fenetreDuRapport(null, MAINTENANT), { debut: new Date('2026-11-09T19:15:00Z'), fin: MAINTENANT });
    const lundi = new Date('2026-11-16T19:15:00Z');
    assert.equal(veilleOuvree(lundi).toISOString(), '2026-11-13T19:15:00.000Z');
    // Été : 20 h 15 à Paris = 18 h 15 UTC.
    assert.equal(veilleOuvree(new Date('2026-10-20T18:15:00Z')).toISOString(), '2026-10-19T18:15:00.000Z');
  });

  it('depuis la fin du dernier rapport ; le lundi couvre le week-end', () => {
    const lundi = new Date('2026-11-16T16:45:00Z');
    assert.deepEqual(fenetreDuRapport(repere('2026-11-12T16:45:00Z', '2026-11-13T16:45:00Z'), lundi), { debut: new Date('2026-11-13T16:45:00Z'), fin: lundi });
  });

  it('relancement le même jour de Paris : même début, donc le même rapport prolongé', () => {
    const r = repere('2026-11-09T16:45:00Z', '2026-11-10T16:45:30Z');
    const relance = new Date('2026-11-10T19:00:00Z');
    assert.deepEqual(fenetreDuRapport(r, relance), { debut: new Date('2026-11-09T16:45:00Z'), fin: relance });
  });

  it('repère trop ancien : fenêtre plafonnée à 10 jours ; repère dans le futur : début ramené à maintenant', () => {
    const f = fenetreDuRapport(repere('2026-09-01T16:45:00Z', '2026-09-02T16:45:00Z'), MAINTENANT);
    assert.equal(f.debut.toISOString(), '2026-10-31T16:45:00.000Z');
    const futur = fenetreDuRapport(repere('2026-11-09T16:45:00Z', '2026-11-12T16:45:00Z'), MAINTENANT);
    assert.equal(futur.debut.toISOString(), MAINTENANT.toISOString());
  });

  it('repère écrit puis relu à l’identique ; une valeur illisible vaut « aucun repère »', () => {
    const r = repere('2026-11-09T16:45:00Z', '2026-11-10T16:45:00Z');
    assert.deepEqual(lireRepere(ecrireRepere(r)), r);
    for (const v of [null, '', 'n’importe quoi', '2026-11-10T16:45:00Z', 'x|y', '2026-11-11T00:00:00Z|2026-11-10T00:00:00Z']) assert.equal(lireRepere(v), null, String(v));
  });

  it('quandEnMots : heure de Paris en toutes lettres', () => {
    assert.equal(quandEnMots(new Date('2026-11-13T16:45:00Z')), 'vendredi 13 novembre à 17 h 45');
  });
});

describe('jour de Paris', () => {
  it('[minuit, minuit suivant) heure de Paris', () => {
    const { debut, fin } = jourDeParis(MAINTENANT);
    assert.deepEqual([debut.toISOString(), fin.toISOString()], ['2026-11-09T23:00:00.000Z', '2026-11-10T23:00:00.000Z']);
  });

  it('jour de changement d\'heure (25 octobre 2026, 25 h) et fin de mois', () => {
    const j = jourDeParis(new Date('2026-10-25T16:45:00Z'));
    assert.deepEqual([j.debut.toISOString(), j.fin.toISOString()], ['2026-10-24T22:00:00.000Z', '2026-10-25T23:00:00.000Z']);
    const f = jourDeParis(new Date('2026-11-30T16:45:00Z'));
    assert.equal(f.fin.toISOString(), '2026-11-30T23:00:00.000Z');
  });
});

describe('heure du rapport', () => {
  it('20 h à Paris (20 h 15), en semaine : un des deux crons UTC', () => {
    assert.equal(heureDeRecapitulatif(new Date('2026-11-10T19:15:00Z')), true); // hiver
    assert.equal(heureDeRecapitulatif(new Date('2026-11-10T18:15:00Z')), false);
    assert.equal(heureDeRecapitulatif(new Date('2026-10-23T18:15:00Z')), true); // été
    assert.equal(heureDeRecapitulatif(new Date('2026-10-23T19:15:00Z')), false);
    assert.equal(heureDeRecapitulatif(new Date('2026-11-14T19:15:00Z')), false); // samedi
    assert.equal(heureDeRecapitulatif(new Date('2026-11-15T19:15:00Z')), false); // dimanche : pas de rapport
  });
});

describe('isolement', () => {
  it('recapitulatif.ts et store/journal-jour.ts n\'appellent aucune API et ne touchent pas aux modules d\'écriture', () => {
    for (const f of ['./recapitulatif.ts', '../store/journal-jour.ts']) {
      const source = readFileSync(new URL(f, import.meta.url), 'utf8');
      assert.doesNotMatch(source, /\bfetch\(|\/send|gmail-envoi|futurlog-support|envoyerCourrier/, f);
    }
  });

  it('store/journal-jour.ts ne fait que lire (aucun insert, update ni delete)', () => {
    const source = readFileSync(new URL('../store/journal-jour.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\.(insert|update|delete)\(/);
  });
});

describe('tranche 3c : modèles prêts à compléter et attentes du moteur de conversation', () => {
  it('« modèle prêt, valeur à renseigner » va dans « À faire », par modèle ; les attentes du moteur sont dites par type avec leur ancienneté', () => {
    const j: JournalLu = { ...VIDE, modelesIncomplets: [{ dossierId: 4, code: 'T21' }, { dossierId: 5, code: 'T21' }], attentesConversation: [{ attenteDe: 'futurlog', nombre: 2, plusAncienJours: 31 }, { attenteDe: 'equipe', nombre: 1, plusAncienJours: 1 }] };
    const { texte } = construireRapportQuotidien(j);
    assert.match(texte, /^À faire par l’équipe\n(- .*\n)*- Modèle prêt, valeur à renseigner, « [^»]+ » : 2 \(simulation\)\. À compléter dans Réponses types\.$/m);
    assert.match(texte, /Suivi des conversations \(en essai, rien n’est envoyé\), en attente : de Futurlog 2, la plus ancienne depuis 31 jours ; de l’équipe 1, la plus ancienne depuis 1 jour\./);
    assert.doesNotMatch(construireRapportQuotidien(VIDE).texte, /Modèle prêt|Suivi des conversations/);
  });
});

it('tranche 3c : les lignes nouvelles passent la garde des mots de l\'équipe', async () => {
  const { trouverMotsInterdits } = await import('../application/lib/mots-equipe.ts');
  const j: JournalLu = { ...VIDE, modelesIncomplets: [{ dossierId: 4, code: 'T21' }], attentesConversation: [{ attenteDe: 'futurlog', nombre: 1, plusAncienJours: 3 }] };
  const c = composerJournal(j, { nommer, filtrer: verifierSansDonneeClient, present: true, fenetre: 'Depuis hier.' });
  const lignes = c.sections.flatMap((x) => x.lignes.map((l) => l.texte)).filter((t) => /Modèle prêt|Suivi des conversations/.test(t));
  assert.equal(lignes.length, 2);
  for (const t of lignes) assert.deepEqual(trouverMotsInterdits(t), [], t);
});

// Revue adverse du lot V (V8) : le rapport lit valeurs_proposees (store/journal-jour.ts lireValeursJournal) ; sans la migration 0051, il échoue par le
// message « tables absentes », jamais par une erreur SQL brute.
describe('tables exigées par le rapport', () => {
  it('chaque table lue par le journal du jour est exigée, dont valeurs_proposees', async () => {
    const { TABLES_DU_RAPPORT } = await import('./recapitulatif.ts');
    const lire = (f: string) => readFileSync(new URL(`../store/${f}`, import.meta.url), 'utf8');
    const source = lire('journal-jour.ts') + lire('valeurs-lecture.ts');
    const schema = readdirSync(new URL('../store/', import.meta.url)).filter((f) => /^schema.*\.ts$/.test(f) && !f.includes('.test.')).map(lire).join('\n');
    const lues = [...new Set([...source.matchAll(/\.from\((\w+)\)/g)].map((m) => m[1]!))];
    for (const v of lues) {
      const nom = new RegExp(`export const ${v} = pgTable\\('([a-z_]+)'`).exec(schema)?.[1];
      assert.ok(nom !== undefined, v);
      assert.ok(TABLES_DU_RAPPORT.includes(nom), nom);
    }
    assert.ok(TABLES_DU_RAPPORT.includes('valeurs_proposees'));
  });
});
