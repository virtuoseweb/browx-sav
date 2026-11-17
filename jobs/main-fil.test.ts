// Lot L15 : prendre la main, rendre au service (docs/application.md §3). Hors ligne : le SQL de non-rétrogradation. Puis, SEULEMENT si
// SAV_TEST_DATABASE_URL pointe une base locale jetable, le chemin réel sur Postgres : vrai executerPassage (sources simulées, stockage réel),
// vraies fonctions de l'application (prendreLaMain, rendreAuService), vrai depotReel et vrai executeur d'envoi (creerEcriture), faux Gmail.
// `createdb l15_x`, puis SAV_TEST_DATABASE_URL=postgres://<role>@localhost:5432/l15_x node --test jobs/main-fil.test.ts, puis `dropdb l15_x`.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { BrouillonLu } from '../connectors/gmail-brouillons.ts';
import { corpsDuManuel, empreinteTexte } from '../connectors/gmail-brouillons.ts';
import { depotEnvoiManuelReel, preparerEnvoiManuel } from '../application/lib/envoi-manuel.ts';
import { changerReglage, RefusReglage } from '../store/reglages.ts';
import type { ResultatClassifieur } from '../core/classifieurs.ts';
import type { Sortie } from '../core/route/types.ts';
import { clorePassage, demarrerPassage, ecrireEtatFil, ecrireEtatFilRequete, hacherDemandeur, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { appliquerMigrations } from '../store/migrer.ts';
import { CLE_MAIN_PRISE, CLE_MAIN_RENDUE, RefusMain, etatsMain, prendreLaMain, rendreAuService } from '../store/reglages.ts';
import { creerEcriture, depotManuelReel, depotReel } from './actions.ts';
import type { ContexteDecision, Sources } from './passage.ts';
import { executerPassage, stockageReel } from './passage.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const horsLigne = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') }); // paresseux : aucune socket sans requête

describe('non-rétrogradation (hors ligne)', () => {
  it('le SQL protège seulement la colonne etat : HUMAIN reste, le dernier message et le historyId s\'écrivent', () => {
    const { sql } = ecrireEtatFilRequete(horsLigne, 'f', 'NOUVEAU', 'm', 'h').toSQL();
    assert.match(sql, /"etat" = case when "fils"\."etat" = 'HUMAIN' then "fils"\."etat" else excluded\."etat" end/);
    assert.match(sql, /"dernier_message" = \$/);
    assert.match(sql, /"history_id" = \$/);
  });
});

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
describe('lot L15 sur Postgres réel jetable', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  let d: Db;
  const CLIENTE = 'cliente@exemple.test';
  const BOITE = 'sav@browx.example';
  const ID = '18c2a3b4d5e6f708';
  const AUTRE = '28c2a3b4d5e6f709';
  const message = (id: string, date: string): MessageGmail => ({
    id, labelIds: [], date: Date.parse(date), entetes: { 'message-id': `<${id}@client.test>` }, de: { nom: 'Cliente Test', adresse: CLIENTE }, repondreA: null, a: [],
    objet: 'Ma commande', texte: 'Bonjour, où en est ma commande 15400 ? Je ne la vois pas arriver. Merci', piecesJointes: false,
  });
  let fil: FilGmail = { id: ID, historyId: '5', messages: [message('c1', '2026-11-10T07:00:00Z')] } as FilGmail;
  const classe: ResultatClassifieur = {
    ok: true, modele: 'faux', usage: { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 },
    sortie: { intention: 'suivi_colis', sousType: null, numero: '15400', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [], articlesCites: [], passages: ['où en est ma commande 15400'], raisonSociale: null },
  };
  const sources: Sources = {
    listerFils: async () => [{ id: ID, historyId: null }],
    lireFil: async () => fil,
    lireExpeditions: async () => [],
    commandeParNom: async () => null,
    commandesDuClient: async () => [],
    classifierA: async () => classe,
    classifierB: async () => classe,
  };
  let nb = 0;
  const passer = async (fils: string | null = null) => {
    const passageId = await demarrerPassage(d, 'ombre', false, fils === null ? undefined : { fil_seulement: 1 });
    const bilan = await executerPassage(sources, stockageReel(d), {
      boite: BOITE, maintenant: new Date(`2026-11-10T10:0${nb++ % 9}:00Z`), curseur: null, passageId, passage: '11h', versionRouteur: 'routeur-l15', fil: fils, journal: () => {},
    });
    await clorePassage(d, passageId, { statut: 'reussi', comptes: bilan.comptes });
    return { passageId, bilan };
  };
  const derniere = async () => (await base.sql`select id, motif, message_gmail from decisions where fil_id = ${ID} order by id desc limit 1`)[0]!;
  const etat = async (f = ID) => (await base.sql`select etat, dernier_message, history_id from fils where id = ${f}`)[0]!;
  let dossierId = 0;

  before(async () => {
    base = ouvrir(URL_BASE!);
    d = base.db;
    await appliquerMigrations(d);
  });
  after(async () => {
    await base.fermer();
  });

  it('prise de main : seule `etat` change (dernier message et historyId intacts), journal avant/après sans texte client ; refus nommés', async () => {
    await passer();
    dossierId = (await base.sql`select dossier_id from dossiers_fils where fil_id = ${ID}`)[0]!.dossier_id as number;
    const avant = await etat();
    assert.notEqual(avant.etat, 'HUMAIN');
    assert.equal(await prendreLaMain(d, { auteur: 'Membre@Exemple.test', filId: ID, dossierId }), 'pris');
    const apres = await etat();
    assert.deepEqual([apres.etat, apres.dernier_message, apres.history_id], ['HUMAIN', avant.dernier_message, avant.history_id]);
    const j = await base.sql`select auteur, cle, avant, apres, motif from journal_reglages where cle = ${CLE_MAIN_PRISE}`;
    assert.deepEqual(j.map((x) => [x.auteur, x.avant, x.apres]), [['membre@exemple.test', avant.etat, 'HUMAIN']]);
    assert.match(String(j[0]!.motif), /^fil [0-9a-f]{16}$/);
    assert.equal(await prendreLaMain(d, { auteur: 'membre@exemple.test', filId: ID, dossierId }), 'deja_pris');
    assert.equal((await base.sql`select count(*)::int as n from journal_reglages where cle = ${CLE_MAIN_PRISE}`)[0]!.n, 1, 'deux fois : une seule ligne');
    await assert.rejects(prendreLaMain(d, { auteur: 'membre@exemple.test', filId: ID, dossierId: dossierId + 99 }), (e) => e instanceof RefusMain && e.code === 'fil_hors_dossier');
    await assert.rejects(prendreLaMain(d, { auteur: 'membre@exemple.test', filId: 'cliente@exemple.test', dossierId }), (e) => e instanceof RefusMain && e.code === 'fil_invalide');
    assert.deepEqual(await etatsMain(d, [ID]), [{ filId: ID, etat: 'HUMAIN', priseParEquipe: true }]);
  });

  it('un passage concurrent ne rétrograde pas HUMAIN : l\'état en mémoire du passage est périmé, l\'écriture SQL garde HUMAIN et avance le dernier message', async () => {
    await ecrireEtatFil(d, ID, 'NOUVEAU', 'c-concurrent', 'h-concurrent');
    const e = await etat();
    assert.deepEqual([e.etat, e.dernier_message, e.history_id], ['HUMAIN', 'c-concurrent', 'h-concurrent']);
    assert.equal((await base.sql`select echecs from fils where id = ${ID}`)[0]!.echecs, 0);
  });

  it('passage réel : fil HUMAIN en base, aucun humain dans Gmail, nouveau message de la cliente ⇒ exception fil_humain', async () => {
    fil = { id: ID, historyId: '6', messages: [message('c1', '2026-11-10T07:00:00Z'), message('c2', '2026-11-10T08:00:00Z')] } as FilGmail;
    await passer();
    const dec = await derniere();
    assert.deepEqual([dec.message_gmail, dec.motif], ['c2', 'fil_humain']);
    assert.equal((await etat()).etat, 'HUMAIN', 'toujours pris');
  });

  it('rendre au service : refusé tant qu\'une réponse est en cours (envoi automatique planifié), puis repose l\'état d\'avant ; le message suivant est routé normalement', async () => {
    const [dec] = await base.sql`select id from decisions where fil_id = ${ID} order by id limit 1`;
    const passageId = (await base.sql`select max(id) as id from passages`)[0]!.id as number;
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut)
      values (${passageId}, ${dec!.id}, ${ID}, 'c1', 'T6', 'T6', '<e1@browx.example>', 'planifie')`;
    await assert.rejects(rendreAuService(d, { auteur: 'membre@exemple.test', filId: ID, dossierId }), (e) => e instanceof RefusMain && e.code === 'reponse_en_cours');
    assert.equal((await etat()).etat, 'HUMAIN');
    await base.sql`update envois set statut = 'annule' where message_id = '<e1@browx.example>'`;
    assert.equal(await rendreAuService(d, { auteur: 'membre@exemple.test', filId: ID, dossierId }), 'rendu');
    assert.equal((await etat()).etat, 'NOUVEAU');
    const j = await base.sql`select avant, apres from journal_reglages where cle = ${CLE_MAIN_RENDUE}`;
    assert.deepEqual(j.map((x) => [x.avant, x.apres]), [['HUMAIN', 'NOUVEAU']]);
    assert.equal(await rendreAuService(d, { auteur: 'membre@exemple.test', filId: ID, dossierId }), 'deja_au_service');
    fil = { id: ID, historyId: '7', messages: [...fil.messages, message('c3', '2026-11-10T09:00:00Z')] } as FilGmail;
    await passer();
    const dec3 = await derniere();
    assert.equal(dec3.message_gmail, 'c3');
    assert.notEqual(dec3.motif, 'fil_humain', 'rendu au service : routé normalement');
  });

  it('un fil HUMAIN parce que l\'équipe a écrit dans Gmail (aucune prise) : « rendre » refusé, il resterait pris', async () => {
    await base.sql`insert into fils (id, etat) values (${AUTRE}, 'HUMAIN')`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${dossierId}, ${AUTRE})`;
    await assert.rejects(rendreAuService(d, { auteur: 'membre@exemple.test', filId: AUTRE, dossierId }), (e) => e instanceof RefusMain && e.code === 'pas_prise_par_equipe');
    assert.deepEqual(await etatsMain(d, [AUTRE]), [{ filId: AUTRE, etat: 'HUMAIN', priseParEquipe: false }]);
    await base.sql`delete from dossiers_fils where fil_id = ${AUTRE}`;
    await base.sql`delete from fils where id = ${AUTRE}`;
  });

  // Le vrai exécuteur (creerEcriture + depotReel) : la ligne est planifiée par le vrai planificateur, l'équipe prend la main (rien dans Gmail),
  // le passage exécute : aucun messages.send, ligne annulée, exception nommée.
  const sortie: Sortie = {
    route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', modele: 'x', codeMessage: 'T6', actions: [], urgente: false, motif: 'm', regle: 'r', prenom: null, variante: null,
    envoiAuPlusTot: '2026-11-10T09:30:00.000Z',
    diagnostic: { etape: 'x', sansClassifieur: false, numerosStricts: [], numeroRetenu: null, numeroFaible: false, familles: [], signaux: [], identiteConfirmee: null },
  };
  const executeur = async (passageId: number, horloge = new Date('2026-11-10T10:30:00Z'), brouillon: BrouillonLu | null = null) => {
    const envoyes: string[] = [];
    const ecriture = creerEcriture({
      depot: depotReel(d, passageId, 'routeur-l15'), boite: BOITE, plafond: 60, passageMode: 'envoi', journal: () => {},
      outils: {
        lireFil: async () => fil,
        envoyer: async (x) => (envoyes.push(x.messageId), { id: 'g1', threadId: null }),
        commandeShopify: async () => null,
        suivi: async () => null, // suivi Futurlog relu à l'exécution (T10 à T12) : commande absente, toute ligne T10 à T12 serait annulée (etat_change)
        creerTicket: async () => ({ ticket: '1', logId: null }),
        horloge: () => horloge,
        attendre: async () => {},
      },
      manuel: { depot: depotManuelReel(d, passageId, 'routeur-l15'), outils: { lireBrouillon: async () => brouillon, supprimerBrouillon: async () => 'supprime' } },
    });
    return { ecriture, envoyes };
  };
  const contexte = (decisionId: number, passageId: number): ContexteDecision => ({
    passageId, mode: 'envoi', filId: ID, messageGmail: 'c3', decisionId, rejeu: false, demandeurHache: hacherDemandeur(CLIENTE), entree: null, sortie, commande: null, expeditions: [],
  });
  // La ligne d'envoi relit la route de SA décision en base : la décision de ce fil devient celle d'un modèle T6.
  const decisionT6 = async () => {
    const dec = await derniere();
    await base.sql`update decisions set route = 'modele_brow_x', route_aujourdhui = 'modele_brow_x', code_message = 'T6' where id = ${dec.id}`;
    return dec;
  };
  const ouvrirReglages = () => base.sql`insert into parametres (cle, valeur) values ('envoi_actif', 'oui'), ('mode_flux_1', 'envoi'), ('mode_flux_2', 'envoi'), ('mode_flux_3', 'envoi'), ('mode_flux_4', 'envoi'), ('mode_precision', 'envoi')
    on conflict (cle) do update set valeur = excluded.valeur`;

  it('exécuteur réel (garde d\'executerUn, défense en profondeur) : une ligne planifiée sur un fil HUMAIN en base (course avec la prise) ⇒ 0 messages.send, annulée, exception envoi_annule_fil_repris', async () => {
    await ouvrirReglages();
    await base.sql`delete from envois`;
    const dec = await decisionT6();
    const passageId = (await base.sql`select max(id) as id from passages`)[0]!.id as number;
    const { ecriture, envoyes } = await executeur(passageId, new Date('2026-11-10T22:30:00Z')); // 23 h 30 : la garde passe AVANT la fenêtre d'envoi
    await ecriture.apresDecision(contexte(dec.id as number, passageId));
    assert.equal((await base.sql`select statut from envois where fil_id = ${ID}`)[0]!.statut, 'planifie');
    assert.equal(await prendreLaMain(d, { auteur: 'membre@exemple.test', filId: ID, dossierId }), 'pris');
    // La prise vient d'annuler la ligne (test suivant) : la course est rejouée en la remettant planifie, comme si elle était née après la prise.
    await base.sql`update envois set statut = 'planifie', detail = null where fil_id = ${ID}`;
    await base.sql`delete from decisions where message_gmail like 'envoi:%'`;
    assert.equal(await depotReel(d, passageId, 'v').etatFil!(ID), 'HUMAIN', 'le vrai dépôt relit l\'état en base');
    await ecriture.executerDus();
    assert.deepEqual(envoyes, [], 'aucun messages.send');
    const [ligne] = await base.sql`select statut, detail from envois where fil_id = ${ID}`;
    assert.deepEqual([ligne!.statut, ligne!.detail], ['annule', 'fil_repris']);
    const ex = await base.sql`select motif from decisions where fil_id = ${ID} and message_gmail like 'envoi:%'`;
    assert.deepEqual(ex.map((x) => x.motif), ['envoi_annule_fil_repris']);
  });

  it('témoin : fil rendu au service ⇒ la même ligne part (un seul messages.send), jamais deux fois', async () => {
    await base.sql`delete from envois`;
    await base.sql`delete from decisions where message_gmail like 'envoi:%'`;
    assert.equal(await rendreAuService(d, { auteur: 'membre@exemple.test', filId: ID, dossierId }), 'rendu');
    const dec = await decisionT6();
    const passageId = (await base.sql`select max(id) as id from passages`)[0]!.id as number;
    const { ecriture, envoyes } = await executeur(passageId);
    await ecriture.apresDecision(contexte(dec.id as number, passageId));
    await ecriture.executerDus();
    assert.equal(envoyes.length, 1);
    assert.equal((await base.sql`select statut from envois where fil_id = ${ID}`)[0]!.statut, 'envoye');
  });

  it('planification : fil déjà pris au moment de la décision ⇒ ni ligne ni ticket, exception decision:<id> envoi_annule_fil_repris', async () => {
    await base.sql`delete from envois`;
    assert.equal(await prendreLaMain(d, { auteur: 'membre@exemple.test', filId: ID, dossierId }), 'pris');
    const dec = await derniere();
    const passageId = (await base.sql`select max(id) as id from passages`)[0]!.id as number;
    const { ecriture } = await executeur(passageId);
    await ecriture.apresDecision(contexte(dec.id as number, passageId));
    assert.equal((await base.sql`select count(*)::int as n from envois`)[0]!.n, 0);
    assert.equal(ecriture.comptes.envoi_annule_fil_repris, 1);
    const ex = await base.sql`select motif from decisions where message_gmail = ${`decision:${dec.id}`}`;
    assert.deepEqual(ex.map((x) => x.motif), ['envoi_annule_fil_repris']);
  });

  const TEXTE_EQUIPE = 'Bonjour,\nNous nous en occupons.\nCordialement';
  const brouillonEquipe = (): BrouillonLu => ({
    ...message('b9', '2026-11-10T22:00:00Z'), de: { nom: '', adresse: BOITE }, labelIds: ['DRAFT'], a: [{ nom: '', adresse: BOITE }], texte: corpsDuManuel(TEXTE_EQUIPE), threadId: ID,
  });
  const outilsManuel = () => ({
    boite: BOITE, lireFil: async () => ({ etat: 'ok' as const, valeur: fil }),
    creerBrouillon: async () => ({ id: 'b9', threadId: ID }), supprimerBrouillon: async () => 'supprime' as const,
  });
  const MINUIT = new Date('2026-11-10T22:30:00Z'); // 23 h 30 à Paris : hors fenêtre d'envoi automatique

  it('contre-revue L15, constat 1 : 23 h 30, ligne T6 planifiée hors fenêtre ⇒ elle bloque le message de l\'équipe ; la prise de main l\'annule (exception nommée), le message part, 0 envoi automatique', async () => {
    await base.sql`insert into parametres (cle, valeur) values ('envoi_manuel_actif', 'oui') on conflict (cle) do update set valeur = excluded.valeur`;
    await base.sql`delete from envois`;
    await base.sql`delete from envois_manuels`;
    await base.sql`delete from decisions where message_gmail like 'envoi:%' or message_gmail like 'decision:%'`;
    assert.equal(await rendreAuService(d, { auteur: 'membre@exemple.test', filId: ID, dossierId }), 'rendu');
    const [dec] = await base.sql`select id from decisions where fil_id = ${ID} and message_gmail = 'c3' order by id limit 1`;
    await base.sql`update decisions set route = 'modele_brow_x', route_aujourdhui = 'modele_brow_x', code_message = 'T6' where id = ${dec!.id}`;
    const passageId = (await base.sql`select max(id) as id from passages`)[0]!.id as number;
    const auto = await executeur(passageId, MINUIT);
    await auto.ecriture.apresDecision(contexte(dec!.id as number, passageId));
    await auto.ecriture.executerDus();
    assert.deepEqual(auto.envoyes, [], 'hors fenêtre : rien ne part');
    assert.equal((await base.sql`select statut from envois where fil_id = ${ID}`)[0]!.statut, 'planifie');
    // Avant la prise : le message de l'équipe est refusé (l'automatique planifié passe avant).
    const q = { auteur: 'membre@exemple.test', dossierId, filId: ID, texte: TEXTE_EQUIPE, maintenant: MINUIT };
    assert.deepEqual(await preparerEnvoiManuel(depotEnvoiManuelReel(d), outilsManuel(), q), { issue: 'refus', code: 'reponse_automatique_en_attente', detail: null });
    // Prise de main : la ligne est annulée dans la même transaction, avec son exception et sa trace.
    assert.equal(await prendreLaMain(d, { auteur: 'membre@exemple.test', filId: ID, dossierId }), 'pris');
    const [ligne] = await base.sql`select statut, detail from envois where fil_id = ${ID}`;
    assert.deepEqual([ligne!.statut, ligne!.detail], ['annule', 'fil_repris']);
    const ex = await base.sql`select motif, message_gmail from decisions where fil_id = ${ID} and message_gmail like 'envoi:%'`;
    assert.deepEqual(ex.map((x) => x.motif), ['envoi_annule_fil_repris']);
    // Le message de l'équipe est accepté, puis part au premier passage, à 23 h 30 : un seul envoi, celui de l'équipe.
    const issue = await preparerEnvoiManuel(depotEnvoiManuelReel(d), outilsManuel(), q);
    assert.equal(issue.issue, 'accepte');
    const apres = await executeur(passageId, MINUIT, brouillonEquipe());
    await apres.ecriture.traiterManuels();
    await apres.ecriture.executerDus();
    assert.equal(apres.envoyes.length, 1, 'le message de l\'équipe part dès que possible, même à 23 h 30');
    assert.deepEqual((await base.sql`select statut from envois_manuels where fil_id = ${ID}`).map((x) => x.statut), ['envoye']);
    assert.equal((await base.sql`select statut from envois where fil_id = ${ID}`)[0]!.statut, 'annule', 'jamais d\'envoi automatique');
  });

  it('une ligne `ambigu` (peut-être partie) reste à la prise de main : la levée est celle de l\'administrateur', async () => {
    await base.sql`delete from envois`;
    await rendreAuService(d, { auteur: 'membre@exemple.test', filId: ID, dossierId }).catch(() => undefined);
    const [dec] = await base.sql`select id from decisions where fil_id = ${ID} and message_gmail = 'c3' order by id limit 1`;
    const passageId = (await base.sql`select max(id) as id from passages`)[0]!.id as number;
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut)
      values (${passageId}, ${dec!.id}, ${ID}, 'c3', 'T6', 'T6', '<amb@browx.example>', 'ambigu'), (${passageId}, ${dec!.id}, ${ID}, 'c3', 'T1', 'T1', '<pla@browx.example>', 'planifie')`;
    await prendreLaMain(d, { auteur: 'membre@exemple.test', filId: ID, dossierId });
    const lignes = await base.sql`select message_id, statut from envois where fil_id = ${ID} order by message_id`;
    assert.deepEqual(lignes.map((x) => [x.message_id, x.statut]), [['<amb@browx.example>', 'ambigu'], ['<pla@browx.example>', 'annule']]);
  });

  it('constat 4 : lever l\'arrêt est refusé au rôle équipe sur la vraie base (reserve_admin), le réglage et le journal ne changent pas ; l\'admin le peut', async () => {
    await base.sql`insert into parametres (cle, valeur) values ('interrupteur_arret', 'oui') on conflict (cle) do update set valeur = excluded.valeur`;
    const avantJournal = (await base.sql`select count(*)::int as n from journal_reglages`)[0]!.n;
    const demande = { auteur: 'membre@exemple.test', cle: 'interrupteur_arret', valeur: 'non', confirme: true, verifie: false };
    await assert.rejects(changerReglage(d, { ...demande, role: 'equipe' }), (e) => e instanceof RefusReglage && e.code === 'reserve_admin');
    assert.equal((await base.sql`select valeur from parametres where cle = 'interrupteur_arret'`)[0]!.valeur, 'oui');
    assert.equal((await base.sql`select count(*)::int as n from journal_reglages`)[0]!.n, avantJournal);
    await changerReglage(d, { ...demande, role: 'admin' });
    assert.equal((await base.sql`select valeur from parametres where cle = 'interrupteur_arret'`)[0]!.valeur, 'non');
  });
});
