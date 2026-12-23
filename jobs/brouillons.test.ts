import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLAFOND_BROUILLONS, creerApresDecision, rendreTicketSimule, variablesMessage } from './brouillons.ts';
import { composerMessage, decouper } from '../core/fusion.ts';
import { SIGNATURE_MODELE } from '../core/modeles.ts';
import type { DepotBrouillons, OutilsBrouillons } from './brouillons.ts';
import type { ContexteDecision } from './passage.ts';
import type { CodeMessage, CommandeLue, Entree, Sortie } from '../core/route/types.ts';
import { corpsDuBrouillon, creerBrouillon, empreinteTexte } from '../connectors/gmail-brouillons.ts';
import type { DemandeBrouillon } from '../connectors/gmail-brouillons.ts';
import { ErreurGmail } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import { empreinteModele, fichierMessage, lireMd, rendreMessage, rendreNouveauDe, sourceFichiers } from '../core/modeles.ts';
import type { CodeNouveau } from '../core/catalogue-modeles.ts';

// Données et clé fictives seulement ; aucun appel réseau ni base : dépôt et outils sont des faux. L'empreinte (HMAC) exige la clé.
process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const sortie = (extra: Partial<Sortie> = {}): Sortie => ({
  route: 'flux_1_A2', routeAujourdhui: 'flux_1_A2', modele: 'client-colisee-en-attente', codeMessage: 'T1', actions: [], urgente: false,
  motif: 'colisee_en_attente', regle: '§3.1 A2, T1', prenom: 'Camille', variante: null, envoiAuPlusTot: null,
  diagnostic: {
    etape: 'x', sansClassifieur: false, numerosStricts: ['#15400'], numeroRetenu: '#15400', numeroFaible: false, familles: [], signaux: [],
    identiteConfirmee: true,
  },
  ...extra,
});
const contexte = (extra: Partial<ContexteDecision> = {}): ContexteDecision => ({
  passageId: 1, mode: 'brouillon', filId: 'f1', messageGmail: 'm2', decisionId: 10, rejeu: false, demandeurHache: null, entree: null, sortie: sortie(), commande: null,
  expeditions: [], ...extra,
});
const commande = (carrierCode: string, colis = 1): CommandeLue => ({ carrierCode, etatsColis: Array(colis).fill(90) }) as unknown as CommandeLue;
const expedition = (numeroSuivi: string | null, transporteur = 'CPR_72A'): ExpeditionFuturlog => ({
  numero: '#15400', etat: null, codeEtat: 40, lignesCommande: null,
  colis: [{ transporteur, numeroSuivi, urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 40, lignes: null }],
});
const fil: FilGmail = {
  id: 'f1',
  messages: [{
    id: 'm2', labelIds: ['INBOX'], date: 1, entetes: { 'message-id': '<abc@client.test>' }, de: { nom: '', adresse: 'cliente@client.test' },
    repondreA: null, a: [], objet: 'Où est ma commande', texte: 'Où est ma commande #15400 ?', piecesJointes: false,
  }],
};

function faux(o: { lireFil?: () => Promise<FilGmail>; creer?: (d: DemandeBrouillon) => Promise<{ id: string; threadId: string | null }> } = {}) {
  const journal: string[] = [];
  const lignes: Record<string, unknown>[] = [];
  const demandes: DemandeBrouillon[] = [];
  const tickets: Record<string, unknown>[] = [];
  const depot: DepotBrouillons = {
    async ajouterBrouillon(l) {
      lignes.push({ ...l });
      journal.push(`ajout:${l.statut}:${l.detail ?? ''}`);
      return lignes.length;
    },
    async majBrouillon(id, maj) {
      Object.assign(lignes[id - 1]!, maj);
      journal.push(`maj:${maj.statut}`);
    },
    async ticketSimule(l) {
      tickets.push({ ...l });
    },
  };
  let n = 0;
  const outils: OutilsBrouillons = {
    lireFil: o.lireFil ?? (async () => fil),
    async creer(d) {
      journal.push('creer');
      demandes.push(d);
      return o.creer ? o.creer(d) : { id: `d${++n}`, threadId: d.filId };
    },
  };
  return { depot, outils, journal, lignes, demandes, tickets };
}

describe('mode brouillon : un brouillon par décision qui porte un modèle', () => {
  it('T1 : ligne écrite avant drafts.create, puis complétée ; brouillon dans le fil, sur le Message-ID du client', async () => {
    const f = faux();
    await creerApresDecision({ depot: f.depot, outils: f.outils })(contexte());
    assert.deepEqual(f.journal, ['ajout:erreur:creation_en_cours', 'creer', 'maj:cree']);
    const d = f.demandes[0]!;
    assert.deepEqual(f.lignes[0], {
      passageId: 1, decisionId: 10, filId: 'f1', messageGmail: 'm2', codeMessage: 'T1', modele: 'client-colisee-en-attente.fr.md',
      statut: 'cree', detail: null, brouillonGmailId: 'd1', filGmailCree: 'f1', empreinte: empreinteTexte(corpsDuBrouillon('T1', d.fichier, d.texte)),
      modeleEmpreinte: empreinteModele(lireMd('client-colisee-en-attente.fr.md')), // lot L5a : contenu du modèle rendu
    });
    assert.match(String(f.lignes[0]!.empreinte), /^[0-9a-f]{64}$/); // une empreinte, jamais le texte
    assert.equal(d.messageIdClient, '<abc@client.test>');
    assert.equal(d.objetOrigine, 'Où est ma commande');
    assert.equal(d.filId, 'f1');
    assert.match(d.texte, /^Bonjour Camille,\n\nMerci pour votre message\./);
    assert.deepEqual(d.pieces, []);
  });

  it('route bloquée aujourd\'hui (T2) : brouillon quand même, et ticket F1 simulé rendu sans appel Futurlog', async () => {
    const f = faux();
    await creerApresDecision({ depot: f.depot, outils: f.outils })(contexte({
      sortie: sortie({ route: 'flux_1_C', routeAujourdhui: 'exception', codeMessage: 'T2', modele: 'client-reclamation-en-cours', actions: ['F1'], prenom: null }),
      expeditions: [expedition('SUIVI1')],
    }));
    assert.equal(f.lignes[0]!.statut, 'cree');
    assert.match(f.demandes[0]!.texte, /^Bonjour,\n\nMerci pour votre message, et toutes nos excuses pour ce désagrément\.\n\nVotre colis semble bloqué en cours d’acheminement/);
    assert.deepEqual(f.tickets, [{ passageId: 1, decisionId: 10, codeAction: 'F1', commande: '#15400', modele: 'futurlog-ticket-reclamation.md', pieces: 0, modeleEmpreinte: empreinteModele(lireMd('futurlog-ticket-reclamation.md')) }]);
  });

  // FUSION-ENVOI-COMPOSE : une sortie fusionnée (deux vraies demandes ou accusé et réponse de fond) se rend en UN texte, la composition des deux modèles.
  it('sortie fusionnée T7 et T3 : un seul brouillon, les deux corps, une salutation, une signature, les pièces des deux modèles', async () => {
    const f = faux();
    const fusionnee = sortie({
      route: 'flux_4', codeMessage: 'T7', modele: 'client-livre-non-recu-verifications', prenom: 'Camille',
      diagnostic: { ...sortie().diagnostic, fusion: { codes: ['T7', 'T3'], intentions: ['livre_non_recu', 'retractation'] } },
    });
    await creerApresDecision({ depot: f.depot, outils: f.outils })(contexte({ sortie: fusionnee, commande: commande('GLS_DEU') }));
    assert.equal(f.demandes.length, 1);
    const texte = f.demandes[0]!.texte;
    const t7 = rendreMessage('T7', variablesMessage(contexte({ sortie: fusionnee, commande: commande('GLS_DEU') })));
    const t3 = rendreMessage('T3', variablesMessage(contexte({ sortie: fusionnee, commande: commande('GLS_DEU') })));
    const corps = (r: { corps: string }) => decouper(r.corps).corps;
    for (const p of [...corps(t7), ...corps(t3)]) assert.ok(texte.includes(p), `paragraphe absent : ${p.slice(0, 60)}`);
    assert.equal(texte.match(/^Bonjour/gm)?.length, 1, 'une seule salutation');
    assert.equal(texte.split(SIGNATURE_MODELE).length - 1, 1, 'une seule signature');
    assert.equal(texte, composerMessage(t7.corps, t3.corps));
    assert.deepEqual(f.demandes[0]!.pieces.map((p) => p.nom), [...new Set([...t7.pieces, ...t3.pieces].map((p) => p.nom))]);
    assert.equal(f.demandes[0]!.code, 'T7');
    assert.match(f.demandes[0]!.fichier, / \+ /);
    assert.equal(f.lignes[0]!.statut, 'cree');
    assert.equal(f.lignes[0]!.empreinte, empreinteTexte(corpsDuBrouillon('T7', f.demandes[0]!.fichier, texte)));
  });

  it('accusé de signalement fusionné (T141 puis la réponse de fond) : même mécanisme, accusé d\'abord', async () => {
    const f = faux();
    const fusionnee = sortie({ diagnostic: { ...sortie().diagnostic, fusion: { codes: ['T141' as unknown as CodeMessage, 'T1'], intentions: ['suivi_colis', 'suivi_colis'] } } });
    await creerApresDecision({ depot: f.depot, outils: f.outils })(contexte({ sortie: fusionnee }));
    const v = variablesMessage(contexte({ sortie: fusionnee }));
    const accuse = rendreNouveauDe('T141' as unknown as CodeNouveau, await sourceFichiers('T141' as unknown as CodeNouveau), { prenom: v.prenom ?? null, numero_commande: v.numero_commande ?? null, pays_livraison: null });
    assert.equal(f.demandes[0]!.texte, composerMessage(accuse.corps, rendreMessage('T1', v).corps));
    const t = f.demandes[0]!.texte;
    assert.ok(t.indexOf(decouper(accuse.corps).corps.at(-1)!) < t.indexOf(decouper(rendreMessage('T1', v).corps).corps.at(-1)!), 'accusé d\'abord');
    assert.equal(f.demandes[0]!.code, 'T1');
  });

  it('composition impossible (un modèle qui n\'est pas signé) : erreur fusion_non_composable, aucun brouillon, jamais un seul des deux textes', async () => {
    const f = faux();
    const fusionnee = sortie({ diagnostic: { ...sortie().diagnostic, fusion: { codes: ['T1', 'T1'], intentions: ['suivi_colis', 'suivi_colis'] } } });
    const sansSignature = async (code: string) => lireMd(fichierMessage(code as 'T1')).replaceAll(SIGNATURE_MODELE, '');
    await creerApresDecision({ depot: f.depot, outils: f.outils, modeles: sansSignature })(contexte({ sortie: fusionnee }));
    assert.deepEqual(f.journal, ['ajout:erreur:fusion_non_composable']);
    assert.equal(f.demandes.length, 0);
  });

  it('T3 sans n° de commande : variable manquante enregistrée, ni lecture du fil ni brouillon', async () => {
    let lu = false;
    const f = faux({ lireFil: async () => { lu = true; return fil; } });
    const sansNumero = sortie({ codeMessage: 'T3', diagnostic: { ...sortie().diagnostic, numeroRetenu: null } });
    await creerApresDecision({ depot: f.depot, outils: f.outils })(contexte({ sortie: sansNumero }));
    assert.deepEqual(f.journal, ['ajout:variable_manquante:variable_manquante:numero_commande']);
    assert.equal(lu, false);
  });

  it('T7 : pièce choisie par transporteur et lue (empreinte vérifiée) ; Mondial Relay générique, code inconnu refusé sans brouillon', async () => {
    const f = faux();
    const apres = creerApresDecision({ depot: f.depot, outils: f.outils });
    const t7 = sortie({ route: 'flux_4', codeMessage: 'T7', modele: 'client-livre-non-recu-verifications', prenom: null });
    await apres(contexte({ sortie: t7, commande: commande('GLS_DEU') }));
    assert.deepEqual(f.demandes[0]!.pieces.map((p) => p.nom), ['attestation-non-reception-gls.pdf']);
    assert.equal(Buffer.from(f.demandes[0]!.pieces[0]!.contenu.subarray(0, 4)).toString('latin1'), '%PDF');
    // Réunion Brow.X du 2026-11-30 : Mondial Relay et DPD suivent la procédure (générique, formulaire DPD).
    await apres(contexte({ sortie: t7, commande: commande('MRE_24R'), decisionId: 11 }));
    assert.deepEqual(f.demandes[1]!.pieces.map((p) => p.nom), ['attestation-non-reception-generique.pdf']);
    await apres(contexte({ sortie: t7, commande: commande('DPD_CLA'), decisionId: 12 }));
    assert.deepEqual(f.demandes[2]!.pieces.map((p) => p.nom), ['attestation-non-reception-dpd.pdf']);
    await apres(contexte({ sortie: t7, commande: commande('ENL_COL'), decisionId: 13 }));
    assert.deepEqual(f.lignes[3], {
      passageId: 1, decisionId: 13, filId: 'f1', messageGmail: 'm2', codeMessage: 'T7', modele: 'client-livre-non-recu-verifications.fr.md',
      statut: 'erreur', detail: 'piece_refusee:transporteur_inconnu',
    });
    assert.equal(f.demandes.length, 3);
  });

  it('T1 et T2 : le brouillon porte le lien de suivi conforme ; lien d\'un hôte hors liste ou absent : texte d\'avant, sans lien', async () => {
    const LIEN = 'https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=SUIVI0001';
    const avecSuivi = (colisSuivi: { numeroSuivi: string | null; url: string | null }[]): CommandeLue => ({ carrierCode: 'CHR_STD', etatsColis: [30], colisSuivi }) as unknown as CommandeLue;
    for (const code of ['T1', 'T2'] as const) {
      const rendre = async (commande: CommandeLue | null, decisionId: number): Promise<string> => {
        const f = faux();
        await creerApresDecision({ depot: f.depot, outils: f.outils })(contexte({ sortie: sortie({ codeMessage: code }), ...(commande === null ? {} : { commande }), decisionId }));
        return f.demandes[0]!.texte;
      };
      const avec = await rendre(avecSuivi([{ numeroSuivi: 'SUIVI0001', url: LIEN }]), 20);
      assert.ok(avec.includes(`Vous pouvez suivre son évolution ici : ${LIEN}.`), code);
      for (const [nom, c] of [
        ['hôte hors liste', avecSuivi([{ numeroSuivi: 'SUIVI0001', url: 'https://suivi.example/SUIVI0001' }])],
        ['lien absent', avecSuivi([{ numeroSuivi: 'SUIVI0001', url: null }])],
        ['commande sans colis', avecSuivi([])],
      ] as const) {
        const texte = await rendre(c, 21);
        assert.ok(!texte.includes('Vous pouvez suivre') && !/https?:\/\//.test(texte), `${code} ${nom}`);
        assert.equal(avec.replace(/\n\nVous pouvez suivre son évolution ici : [^\n]+/, ''), texte, `${code} ${nom} : texte d'avant`);
      }
    }
  });

  it(`plafond par passage (${PLAFOND_BROUILLONS}) : au-delà, une ligne sans appel Gmail`, async () => {
    assert.equal(PLAFOND_BROUILLONS, 80);
    const f = faux();
    const apres = creerApresDecision({ depot: f.depot, outils: f.outils, plafond: 1 });
    await apres(contexte());
    await apres(contexte({ decisionId: 11 }));
    assert.equal(f.demandes.length, 1);
    assert.deepEqual([f.lignes[1]!.statut, f.lignes[1]!.detail], ['erreur', 'plafond_atteint']);
  });

  it('message client absent du fil relu, ou sans Message-ID : aucune création', async () => {
    const f = faux({ lireFil: async () => ({ id: 'f1', messages: [{ ...fil.messages[0]!, entetes: {} }] }) });
    await creerApresDecision({ depot: f.depot, outils: f.outils })(contexte());
    assert.deepEqual(f.journal, ['ajout:erreur:message_introuvable']);
  });

  it('création en échec : 5xx ou coupure = issue ambiguë, 4xx = refus sûr ; refus d\'accès (401, 403) : arrêt propagé', async () => {
    const f = faux({ creer: async () => { throw new ErreurGmail(500, 'x', 'backendError'); } });
    await creerApresDecision({ depot: f.depot, outils: f.outils })(contexte());
    assert.deepEqual([f.lignes[0]!.statut, f.lignes[0]!.detail], ['erreur', 'creation_ambigue:backendError']);
    const q = faux({ creer: async () => { throw new ErreurGmail(400, 'x', 'invalidArgument'); } });
    await creerApresDecision({ depot: q.depot, outils: q.outils })(contexte());
    assert.equal(q.lignes[0]!.detail, 'gmail:invalidArgument');
    const r = faux({ creer: async () => { throw new ErreurGmail(0, 'x', 'creation_ambigue'); } });
    await creerApresDecision({ depot: r.depot, outils: r.outils })(contexte());
    assert.equal(r.lignes[0]!.detail, 'creation_ambigue:creation_ambigue');
    const g = faux({ creer: async () => { throw new ErreurGmail(403, 'x', 'insufficientPermissions'); } });
    await assert.rejects(creerApresDecision({ depot: g.depot, outils: g.outils })(contexte()), (e: ErreurGmail) => e.statut === 403);
    assert.equal(g.lignes[0]!.detail, 'gmail:insufficientPermissions');
  });

  it('création : 2xx au corps illisible (vrai connecteur, faux fetch) = creation_ambigue, empreinte gardée pour la recherche', async () => {
    const fetch = (async () => new Response('pas du json', { status: 200 })) as typeof globalThis.fetch;
    const f = faux({ creer: (d) => creerBrouillon({ token: 'jeton-fictif', boite: 'sav@boite.test', fetch }, d) });
    await creerApresDecision({ depot: f.depot, outils: f.outils, journal: () => {} })(contexte());
    assert.deepEqual([f.lignes[0]!.statut, f.lignes[0]!.detail, f.lignes[0]!.brouillonGmailId], ['erreur', 'creation_ambigue:creation_ambigue', undefined]);
    assert.match(String(f.lignes[0]!.empreinte), /^[0-9a-f]{64}$/);
  });

  it('relecture du fil en échec : raison enregistrée, aucune création', async () => {
    const f = faux({ lireFil: async () => { throw new ErreurGmail(500, 'x', 'backendError'); } });
    await creerApresDecision({ depot: f.depot, outils: f.outils })(contexte());
    assert.deepEqual(f.journal, ['ajout:erreur:lecture_fil:backendError']);
  });

  it('brouillon rangé par Gmail hors du fil d\'origine : créé, marqué hors_fil, fil réel gardé (fil_gmail_cree) pour le nettoyage', async () => {
    const f = faux({ creer: async () => ({ id: 'd7', threadId: 'autre' }) });
    await creerApresDecision({ depot: f.depot, outils: f.outils })(contexte());
    assert.deepEqual([f.lignes[0]!.statut, f.lignes[0]!.detail, f.lignes[0]!.brouillonGmailId, f.lignes[0]!.filGmailCree], ['cree', 'hors_fil', 'd7', 'autre']);
    const g = faux({ creer: async () => ({ id: 'd8', threadId: null }) }); // fil non rendu par drafts.create
    await creerApresDecision({ depot: g.depot, outils: g.outils })(contexte());
    assert.deepEqual([g.lignes[0]!.detail, g.lignes[0]!.filGmailCree], ['hors_fil', null]);
  });

  it('mode ombre ou envoi, ou décision sans modèle ni ticket : rien', async () => {
    const f = faux();
    const apres = creerApresDecision({ depot: f.depot, outils: f.outils });
    await apres(contexte({ mode: 'ombre' }));
    await apres(contexte({ mode: 'envoi' })); // envoi effectif : aucune écriture branchée (phase 3), jamais un brouillon
    await apres(contexte({ sortie: sortie({ route: 'exception', routeAujourdhui: 'exception', codeMessage: null, modele: null }) }));
    assert.deepEqual([f.journal, f.tickets], [[], []]);
  });
});

// MODELES-MANQUANTS-1202 (point 11, reste de SUIVI-COLIS-1202) : {livre_le} de T150 raccordé par variablesMessage, source unique des brouillons et de
// l'exécuteur (jobs/actions.ts). Chemin réel : creerApresDecision rend le texte et le pose en brouillon (faux Gmail).
describe('T150 datée : la date de livraison lue chez le transporteur arrive au texte rendu', () => {
  const LIEN = 'https://colisprive.com/moncolis/pages/detailColis.aspx?numColis=AB1540000';
  const cmd = (livreLe: string | null): CommandeLue => ({
    carrierCode: 'CPR_STD', etatsColis: [90], colisSuivi: [{ numeroSuivi: 'AB1540000', url: LIEN }],
    suiviTransporteur: { source: 'colis_prive', etape: 'livre', dernierEvenementLe: livreLe, livreLe },
  }) as unknown as CommandeLue;
  const t150 = (motif: string) => sortie({ route: 'modele_brow_x', routeAujourdhui: 'exception', codeMessage: 'T150', motif, modele: 'client-colis-indique-livre' });
  const entree = { contexte: { maintenant: '2026-11-12T10:00:00Z' } } as unknown as Entree;
  async function texte(motif: string, livreLe: string | null, e: Entree | null = entree): Promise<string> {
    const f = faux();
    await creerApresDecision({ depot: f.depot, outils: f.outils })(contexte({ sortie: t150(motif), commande: cmd(livreLe), entree: e }));
    assert.equal(f.demandes.length, 1, JSON.stringify(f.lignes));
    return f.demandes[0]!.texte;
  }
  it('motif colis_livre_date_lue, livraison passée : la phrase datée, avec le jour JJ/MM/AAAA', async () => {
    const t = await texte('colis_livre_date_lue', '2026-11-09');
    assert.match(t, /a été livrée le 09\/11\/2026 selon le transporteur/);
  });
  it('date à venir, entrée absente ou autre motif de T150 : le texte d\'avant, sans date', async () => {
    for (const t of [await texte('colis_livre_date_lue', '2026-11-20'), await texte('colis_livre_date_lue', '2026-11-09', null), await texte('colis_indique_livre', '2026-11-09')]) {
      assert.doesNotMatch(t, /livrée le/);
      assert.match(t, /Après vérification/);
    }
  });
});

// COLIS-BLOQUE-RUPTURE-1202 (décision 37) : {nom_produit} de T38 tiré du seul fait « stock du produit » en rupture (titre Shopify), jamais du message.
describe('T38 : le titre du produit lu en rupture arrive au texte rendu', () => {
  const t38 = sortie({ route: 'modele_brow_x', routeAujourdhui: 'exception', codeMessage: 'T38', motif: 'produit_en_rupture_lu', modele: 'client-produit-indisponible' });
  async function rendu(stockProduit: unknown) {
    const f = faux();
    const entree = { contexte: { maintenant: '2026-11-10T10:00:00Z', ...(stockProduit === undefined ? {} : { stockProduit }) } } as unknown as Entree;
    await creerApresDecision({ depot: f.depot, outils: f.outils })(contexte({ sortie: t38, entree }));
    return f;
  }
  it('rupture lue : le titre dans le brouillon', async () => {
    const f = await rendu({ etat: 'rupture', titre: 'Sérum Fictif' });
    assert.equal(f.demandes.length, 1, JSON.stringify(f.lignes));
    assert.match(f.demandes[0]!.texte, /Sérum Fictif/);
  });
  it('fait absent ou non en rupture : aucun titre inventé', async () => {
    for (const s of [undefined, { etat: 'disponible', titre: 'Sérum Fictif' }]) {
      const f = await rendu(s);
      // Variable absente : variable_manquante (core/modeles.ts), aucun brouillon ; jamais « null », « undefined » ni le marqueur dans un texte.
      assert.equal(f.demandes.length, 0, JSON.stringify(s));
    }
  });
});

describe('tickets simulés', () => {
  it('F3 d\'un dossier validé : n° du dossier, pièces de l\'unité comptées, modèle null tant que date et signature manquent', async () => {
    const f = faux();
    await creerApresDecision({ depot: f.depot, outils: f.outils })(contexte({
      sortie: sortie({
        route: 'flux_4', codeMessage: 'T8', modele: 'client-livre-non-recu-litige-accepte', actions: ['F3'], prenom: null,
        diagnostic: { ...sortie().diagnostic, numeroRetenu: null },
      }),
      entree: { fil: { numeroDossier: '#15400' }, piecesJointes: 2 } as unknown as Entree,
      expeditions: [expedition('SUIVI1', 'GLS_DEU')],
    }));
    assert.deepEqual(f.tickets, [{ passageId: 1, decisionId: 10, codeAction: 'F3', commande: '#15400', modele: null, pieces: 2, modeleEmpreinte: null }]);
    assert.equal(f.lignes[0]!.statut, 'cree');
  });

  it('rendreTicketSimule : F1 rendu avec le n° de suivi du colis unique ; sans colis unique, variable manquante', () => {
    const r = rendreTicketSimule('F1', '#15400', [expedition('SUIVI1')]);
    assert.ok('rendu' in r);
    assert.match(r.rendu.corps, /N° de suivi : SUIVI1$/);
    assert.deepEqual(rendreTicketSimule('F1', '#15400', []), { erreur: 'variable_manquante:numero_suivi' });
    assert.deepEqual(rendreTicketSimule('F2', '#15400', []), {
      erreur: 'variable_manquante:sku,quantite,produit_et_quantite_commandes,produit_et_quantite_recus,message_client',
    });
  });
});

describe('isolement', () => {
  it('brouillons.ts n\'importe des connecteurs que drafts.create et des lectures ; aucun envoi, aucun Futurlog en écriture', () => {
    const source = readFileSync(new URL('./brouillons.ts', import.meta.url), 'utf8');
    const permis = new Set(['creerBrouillon', 'corpsDuBrouillon', 'empreinteTexte', 'sansNosBrouillons', 'DemandeBrouillon', 'ErreurGmail', 'accessToken', 'getThread', 'FilGmail', 'ExpeditionFuturlog']);
    const imports = [...source.matchAll(/import (?:type )?\{([^}]*)\} from '\.\.\/connectors\/[a-z-]+\.ts'/g)];
    assert.ok(imports.length > 0);
    for (const m of imports) for (const nom of m[1]!.split(',').map((x) => x.trim()).filter(Boolean)) assert.ok(permis.has(nom), nom);
    assert.doesNotMatch(source, /\bfetch\(|\/send|supprimerBrouillon|futurlog-support/);
  });

  // Hors ombre, le passage branche les brouillons ; chaque décision ne les reçoit qu'en brouillon EFFECTIF (mode du passage et
  // mode_flux_N, jobs/passage.test.ts « mode effectif par flux ») : creerApresDecision ne lit que ce mode.
  it('passage.ts ne branche les brouillons qu\'hors ombre, et relit les fils sans nos brouillons de test', () => {
    const source = readFileSync(new URL('./passage.ts', import.meta.url), 'utf8');
    const main = source.slice(source.indexOf('async function main('));
    assert.match(main, /mode !== 'ombre' \? await d\.brouillons\(base\.db, config\)/);
    assert.match(source, /brouillons: \(db, c\) => brouillonsReels\(db, gmailDe\(c\)\)/);
    assert.match(source, /mode: modeEffectif\(p\.mode \?\? 'ombre', sortie, p\.modesFlux \?\? \{\}\)/);
    assert.match(source, /lireFil: \(id\) => getThread\(gmail, id\)\.then\(async \(f\) => \{ if \(db !== undefined\) await garderFils\(db, \[f\]\); return sansNosBrouillons\(f\); \}\)/);
  });
});
