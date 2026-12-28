// DOCUMENTS-IA-1223 (Simon, 2026-12-23) par le chemin réel : le vrai `main`, la vraie base jetable, les réglages de production posés par le vrai verbe de l'application
// (`suite_envoi` reste fermé), le vrai planificateur et le vrai exécuteur ; faux Gmail, Shopify, Futurlog et faux Claude (rédacteur, juge et lecture des pièces).
// Une réponse de l'IA part avec l'attestation ; la cliente la renvoie : conforme, F3 s'ouvre sans clic ; incomplète, une seule nouvelle demande, puis l'équipe.
// Données synthétiques seulement.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEME_JUGE, SYSTEME_MARQUEURS, SYSTEME_REDACTION, SYSTEME_SECONDE } from '../../core/redaction.ts';
import { FAIT_ATTESTATION, FAIT_COMPLEMENT, FAIT_JUSTIFICATIFS, FAIT_SANS_NUMERO, codeDuDocument } from '../../core/documents-ia.ts';
import { documentDeLEnvoi } from '../../store/document-redaction.ts';
import { conversationDuFil } from '../../store/dossiers.ts';
import { envois } from '../../store/schema.ts';
import { empreinteModele, fichierDuModele, lireMd } from '../../core/modeles.ts';
import { validerTexteEnVigueur } from '../../store/modeles.ts';
import { AUTEUR_SERVICE, derniereDecisionDuFil, ficheDeDecision } from '../../store/validations.ts';
import { BOITE, JOUR_MS, baseDuHarnais, classement, commande, creneauSuivant, expedition, invariants, message, monde, passer, poser, regler } from './harnais.test.ts';
import type { BaseHarnais, Monde } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);
const TABLES = 'passages, fils, decisions, envois, envois_manuels, tickets, tickets_portail, messages_portail, validations_dossier, dossiers, dossiers_fils, parametres, journal_reglages, redactions, modeles_appris, appels_ia, etapes_conversation, conversations, exceptions_traitees, observations_colis';

// Positions de production au 2026-12-23 ; `suite_envoi` et `suite_active` n'y sont pas posés.
const PRODUCTION: Record<string, string> = {
  mode_cron: 'envoi', envoi_actif: 'oui', mode_flux_1: 'envoi', mode_flux_2: 'envoi', mode_flux_3: 'envoi', mode_flux_4: 'envoi', moteur_actif: 'oui', moteur_envoi: 'envoi', redaction_envoi: 'envoi',
  mode_question_produit: 'envoi',
};
const NUMERO = '#28817';
// Deux sujets dans le message : les règles rendent la main (dossier 815), l'IA répond.
const PREMIER = 'Bonjour, ma commande 28817 est indiquée livrée mais je n\'ai rien reçu. Si elle est perdue, je préfère annuler la commande.';
const REPONSE_IA = 'Nous sommes désolés que votre commande {commande} ne vous soit pas parvenue.';
const JUGE_OK = { repond: 'toute', affirmation_non_etayee: false, consigne_suivie: false, hors_perimetre: false };
const CAPTURE = {
  type_piece: 'capture_ecran', produit_visible: false, instruction_detectee: false, defaut_visible: 'non', etiquette_lisible: 'sans_objet', code_barres_concorde: 'sans_objet',
  attestation_formulaire: 'sans_objet', attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet', nom_concordant: 'sans_objet', attestation_datee: 'sans_objet', numero_concordant: 'sans_objet', identite_visible: false,
};
const ATTESTATION = { ...CAPTURE, type_piece: 'attestation', attestation_formulaire: 'non_reception_gls', attestation_remplie: 'oui', attestation_signee: 'oui', nom_concordant: 'oui', attestation_datee: 'oui', numero_concordant: 'oui' };
const NON_SIGNEE = { ...ATTESTATION, attestation_signee: 'non' };
const marque = (systeme: string) => systeme.slice(0, 50);

describe('document demandé, contrôlé et transmis par le service', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  let n = 0;
  before(async () => { h = await baseDuHarnais(URL_BASE!); });
  after(async () => { await h?.fermer(); });

  // Une conversation : la demande, puis chaque réponse de la cliente (texte, codes de la pièce jointe), un passage après chacune.
  async function ouvrir(o: { premier?: string; corps?: string; faits?: string[]; sortie?: ReturnType<typeof classement>; reglages?: Record<string, string> } = {}) {
    const premier = o.premier ?? PREMIER;
    n += 1;
    await h.sql.unsafe(`truncate ${TABLES} restart identity cascade`);
    const t = new Date();
    await h.horloge.aller(new Date(Math.max(Date.parse('2027-02-01T06:00:00Z'), Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + 1, 6))));
    assert.deepEqual((await regler(h, { ...PRODUCTION, ...o.reglages })).manquantes, []);
    const fil = `d0c0de000000${String(n).padStart(2, '0')}00`;
    const cliente = `document-ia-${n}@exemple.test`;
    let piece: Record<string, unknown> = CAPTURE;
    const m: Monde = monde(h, {
      permis: ['claude', 'envoyer', 'creerTicket'], lecturePieces: true,
      claude: (r) => r.includes(marque(SYSTEME_JUGE)) ? JUGE_OK
        : [SYSTEME_REDACTION, SYSTEME_SECONDE, SYSTEME_MARQUEURS].some((x) => r.includes(marque(x))) ? { couverte: true, corps: o.corps ?? REPONSE_IA, acte: 'information', faits_cites: o.faits ?? ['commande_identifiee'], confiance: 'haute' }
          : r.includes('type_piece') ? piece : { modele: 'passer_equipe', citations: ['je n\'ai rien reçu'], confiance: 'haute' },
    });
    m.commandes.set(NUMERO, commande(NUMERO, cliente));
    const e = expedition(NUMERO, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) });
    e.colis[0]!.transporteur = 'GLS_DFR';
    m.expeditions.push(e);
    poser(m, { fil, cliente, id: `${fil}m1`, texte: premier, objet: 'Colis', piecesJointes: true, sortie: o.sortie ?? classement({ intention: 'livre_non_recu', numero: '28817', passages: [premier.slice(0, 40)] }) });
    const passage = async (heure: 11 | 19): Promise<Record<string, number>> => {
      await h.horloge.aller(creneauSuivant(new Date(), heure));
      const p = await passer(h, m);
      assert.equal(p.code, 0, p.journal.slice(-3).join(' '));
      assert.deepEqual(m.violations, []);
      assert.deepEqual(await invariants(h, m), []);
      return ((await h.sql`select comptes from passages where id = ${p.passageId}`)[0]!.comptes ?? {}) as Record<string, number>;
    };
    const repondre = (texte: string, codes: Record<string, unknown> | null): void => {
      if (codes !== null) piece = codes;
      const id = `${fil}m${m.fils.get(fil)!.messages.length + 1}`;
      m.classements.push({ texte, sortie: classement({ intention: 'livre_non_recu', passages: [texte.slice(0, 40)] }) });
      m.ecrireMessage(fil, message({ id, de: cliente, date: new Date(), texte, objet: 'Re: Colis' }));
      if (codes !== null) m.joindrePiece(fil, id);
    };
    const envoyes = async () => [...await h.sql`select code_message, statut from envois order by id`].map((x) => `${x.code_message}:${x.statut}`);
    const tickets = async () => [...await h.sql`select code_action, statut from tickets order by id`].map((x) => `${x.code_action}:${x.statut}`);
    const motifs = async () => [...await h.sql`select motif from decisions where route = 'exception' order by id`].map((x) => x.motif as string);
    return { m, fil, cliente, passage, repondre, envoyes, tickets, motifs };
  }

  it('A. la réponse de l\'IA porte l\'attestation ; signée au retour, la réclamation F3 s\'ouvre sans clic avec ce document', async () => {
    const c = await ouvrir();
    const p1 = await c.passage(11);
    assert.deepEqual(await c.envoyes(), ['REDACTION:envoye'], JSON.stringify([p1, await c.motifs()]));
    const [e1] = c.m.envoyes;
    assert.match(e1!.texte, /Nous sommes désolés que votre commande #28817 ne vous soit pas parvenue\.[\s\S]*attestation sur l’honneur de non-réception jointe/);
    assert.equal(e1!.pieces?.length, 1, 'formulaire GLS joint');
    assert.equal((await h.sql`select attente_de, modele_attendu from conversations`).map((x) => `${x.attente_de}:${x.modele_attendu}`).join(), 'cliente:T7');
    c.repondre('Bonjour, voici l\'attestation complétée. Merci de votre aide.', ATTESTATION);
    const p2 = await c.passage(19);
    assert.deepEqual(await c.tickets(), ['F3:cree'], JSON.stringify([p2, await c.motifs()]));
    assert.equal(c.m.tickets.length, 1);
    assert.equal(c.m.tickets[0]!.commande, NUMERO);
    assert.equal(c.m.tickets[0]!.pieces?.length, 1);
    assert.deepEqual([...await h.sql`select auteur, code_action from validations_dossier`].map((v) => [v.auteur, v.code_action]), [[AUTEUR_SERVICE, 'F3']]);
    assert.equal(c.m.envoyes.length, 1, 'aucun e-mail de plus : le premier message l\'a annoncé');
    await c.passage(11);
    assert.equal(c.m.tickets.length, 1, 'jamais un second ticket');
  });

  it('B. attestation non signée : une seule nouvelle demande qui le dit, avec le formulaire ; signée ensuite, F3 s\'ouvre', async () => {
    const c = await ouvrir();
    await c.passage(11);
    c.repondre('Voici le document.', NON_SIGNEE);
    const p2 = await c.passage(19);
    assert.equal(c.m.envoyes.length, 2, JSON.stringify([p2, await c.motifs(), await c.envoyes()]));
    assert.match(c.m.envoyes[1]!.texte, /Merci pour votre envoi\.\n\nIl manque encore un point pour ouvrir la réclamation : l’attestation n’est pas signée\./);
    assert.equal(c.m.envoyes[1]!.pieces?.length, 1);
    assert.deepEqual(await c.tickets(), []);
    c.repondre('Voilà, signée cette fois.', ATTESTATION);
    const p3 = await c.passage(11);
    assert.deepEqual(await c.tickets(), ['F3:cree'], JSON.stringify([p3, await c.motifs()]));
    assert.equal(c.m.envoyes.length, 2);
  });

  it('C. encore incomplète après la nouvelle demande : l\'équipe, ni troisième message ni réclamation', async () => {
    const c = await ouvrir();
    await c.passage(11);
    c.repondre('Voici le document.', NON_SIGNEE);
    await c.passage(19);
    c.repondre('Je vous le renvoie.', NON_SIGNEE);
    const p3 = await c.passage(11);
    assert.equal(c.m.envoyes.length, 2, JSON.stringify(p3));
    assert.deepEqual(await c.tickets(), []);
    assert.equal((await c.motifs()).at(-1), 'pieces_non_conformes');
    assert.equal(p3.complement_document_deja_demande, 1, JSON.stringify(p3));
  });

  it('D. l\'équipe a ouvert un ticket Futurlog entre-temps : aucun second ticket, l\'équipe est prévenue', async () => {
    const c = await ouvrir();
    await c.passage(11);
    c.repondre('Voici l\'attestation complétée.', ATTESTATION);
    await h.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le) values ('990001', 'attente_nous', 'pending', ${NUMERO}, now(), now(), 1, now())`;
    await h.sql`insert into parametres (cle, valeur) values ('portail_futurlog_liste_le', ${new Date().toISOString()}) on conflict (cle) do update set valeur = excluded.valeur`;
    const p2 = await c.passage(19);
    assert.equal(c.m.tickets.length, 0, JSON.stringify([p2, await c.motifs()]));
    assert.equal(c.m.envoyes.length, 1);
    assert.equal((await h.sql`select count(*)::int as n from validations_dossier`)[0]!.n, 0);
    assert.equal((await c.motifs()).at(-1), 'ticket_futurlog_existant');
  });

  it('G. attestation signée sans n° ni nom lisible : la fiche de validation s\'ouvre pour l\'équipe, aucun ticket', async () => {
    const c = await ouvrir();
    await c.passage(11);
    c.repondre('Voici l\'attestation complétée.', { ...ATTESTATION, nom_concordant: 'illisible', numero_concordant: 'illisible' });
    await c.passage(19);
    assert.equal(c.m.tickets.length, 0);
    const [d] = await h.sql`select dossier_id, fil_id from decisions where fil_id = ${c.fil} order by id desc limit 1`;
    const fiche = ficheDeDecision(await derniereDecisionDuFil(h.db, d!.dossier_id as number, d!.fil_id as string));
    assert.deepEqual([fiche?.code, fiche?.commande], ['F3', NUMERO], JSON.stringify(await c.motifs()));
  });

  it('H. l\'équipe a annulé une validation de ce dossier : le service ne valide pas à sa place', async () => {
    const c = await ouvrir();
    await c.passage(11);
    await h.sql`insert into validations_dossier (dossier_id, fil_id, code_action, commande, auteur, message_vu, variables, pieces, statut, annule_par, annule_le)
      select dossier_id, ${c.fil}, 'F3', ${NUMERO}, 'equipe@exemple.test', ${`${c.fil}m1`}, '{"date_livraison":"01/02/2027","signature_livraison":"sans signature"}'::jsonb,
        '[{"message":"m1","partie":"1","rang":1,"format":"pdf","fichier":"piece-1.pdf","taille":10}]'::jsonb, 'annulee', 'equipe@exemple.test', now() from dossiers_fils where fil_id = ${c.fil}`;
    c.m.auteurs.add('equipe@exemple.test');
    c.repondre('Voici l\'attestation complétée.', ATTESTATION);
    await c.passage(19);
    assert.equal(c.m.tickets.length, 0);
    assert.deepEqual([...await h.sql`select auteur, statut from validations_dossier`].map((v) => `${v.auteur}:${v.statut}`), ['equipe@exemple.test:annulee']);
    assert.equal((await c.motifs()).at(-1), 'ticket_sans_validation');
  });

  it('K. « c\'est bon, j\'ai mon colis », avec l\'attestation remplie : aucune réclamation, une personne lit', async () => {
    const c = await ouvrir();
    await c.passage(11);
    c.repondre('Bonjour, c\'est bon j\'ai mon colis, je vous envoie quand même l\'attestation.', ATTESTATION);
    const p2 = await c.passage(19);
    assert.equal(c.m.tickets.length, 0, JSON.stringify([p2, await c.motifs()]));
    assert.equal((await h.sql`select count(*)::int as n from validations_dossier`)[0]!.n, 0);
    assert.equal(c.m.envoyes.length, 1, 'ni réclamation, ni nouvelle demande');
  });

  it('L. l\'équipe a déjà eu une réclamation, réglée depuis longtemps : jamais une seconde sans elle', async () => {
    const c = await ouvrir();
    await c.passage(11);
    c.repondre('Voici l\'attestation complétée.', ATTESTATION);
    await h.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le) values ('990003', 'resolu', 'solved', ${NUMERO}, now() - interval '40 days', now() - interval '30 days', 2, now())`;
    await h.sql`insert into parametres (cle, valeur) values ('portail_futurlog_liste_le', ${creneauSuivant(new Date(), 19).toISOString()}) on conflict (cle) do update set valeur = excluded.valeur`;
    await c.passage(19);
    assert.equal(c.m.tickets.length, 0, JSON.stringify(await c.motifs()));
    assert.equal((await c.motifs()).at(-1), 'ticket_futurlog_existant');
  });

  it('N. comme en production : relevé du portail lu à chaque passage, tickets d\'autres commandes présents : le document part, puis F3 s\'ouvre', async () => {
    const c = await ouvrir();
    await h.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le, detail_maj_le) values
      ('990010', 'attente_futurlog', 'open', '#28001', now(), now(), 1, now(), now()), ('990011', 'resolu', 'solved', '#28002', now() - interval '40 days', now() - interval '30 days', 2, now(), now()),
      ('990012', 'en_cours', 'open', null, now(), now(), 1, now(), now())`;
    const releve = (heure: 11 | 19) => h.sql`insert into parametres (cle, valeur) values ('portail_futurlog_liste_le', ${creneauSuivant(new Date(), heure).toISOString()}) on conflict (cle) do update set valeur = excluded.valeur`;
    await releve(11);
    await c.passage(11);
    assert.equal(c.m.envoyes[0]?.pieces?.length, 1, JSON.stringify(await c.motifs()));
    c.repondre('Voici l\'attestation complétée.', ATTESTATION);
    await releve(19);
    await c.passage(19);
    assert.deepEqual(await c.tickets(), ['F3:cree'], JSON.stringify(await c.motifs()));
  });

  it('M. la pièce d\'identité est dans le même fichier que l\'attestation : rien ne part chez Futurlog sans une personne', async () => {
    const c = await ouvrir();
    await c.passage(11);
    c.repondre('Voici l\'attestation complétée.', { ...ATTESTATION, identite_visible: true });
    await c.passage(19);
    assert.equal(c.m.tickets.length, 0);
    const [d] = await h.sql`select dossier_id, fil_id from decisions where fil_id = ${c.fil} order by id desc limit 1`;
    assert.equal(ficheDeDecision(await derniereDecisionDuFil(h.db, d!.dossier_id as number, d!.fil_id as string))?.code, 'F3', JSON.stringify(await c.motifs()));
  });

  it('I. le relevé des tickets Futurlog est trop ancien au moment d\'ouvrir : aucun ticket, motif distinct', async () => {
    const c = await ouvrir();
    await c.passage(11);
    await h.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le) values ('990002', 'attente_nous', 'pending', null, now(), now(), 1, now())`;
    c.repondre('Voici l\'attestation complétée.', ATTESTATION);
    await c.passage(19);
    assert.equal(c.m.tickets.length, 0, JSON.stringify(await c.motifs()));
    assert.equal((await c.motifs()).at(-1), 'ticket_releve_non_lu');
    assert.equal((await h.sql`select count(*)::int as n from validations_dossier`)[0]!.n, 0);
  });

  it('F. aucune réponse à la demande d\'attestation : la relance T24 part une fois à l\'échéance, puis l\'équipe', async () => {
    const c = await ouvrir();
    await c.passage(11);
    assert.deepEqual((await regler(h, { echeances_actives: 'oui', relance_cliente: 'auto' })).manquantes, []); // coupées en production au 2026-12-23
    await validerTexteEnVigueur(h.db, { auteur: 'equipe@exemple.test', code: 'T24', attendue: empreinteModele(lireMd(fichierDuModele('T24'))) });
    await h.horloge.avancer(7 * JOUR_MS);
    const p2 = await c.passage(11);
    await c.passage(19);
    assert.deepEqual(await c.envoyes(), ['REDACTION:envoye', 'T24:envoye'], JSON.stringify([p2, await c.motifs()]));
    await h.horloge.avancer(7 * JOUR_MS);
    await c.passage(11);
    assert.equal(c.m.envoyes.length, 2);
    assert.equal((await c.motifs()).at(-1), 'echeance_sans_reponse');
  });

  it('le SQL et le code lisent le même document dans une rédaction (store/document-redaction.ts, core/documents-ia.ts codeDuDocument)', async () => {
    const c = await ouvrir();
    await c.passage(11);
    for (const faits of [[], ['commande_identifiee'], [FAIT_ATTESTATION], [FAIT_JUSTIFICATIFS, 'sans_photo_produit'], [FAIT_COMPLEMENT, 'manque_signature'], [FAIT_SANS_NUMERO, 'sans_demande_numero']]) {
      await h.sql`update redactions set faits_cites = ${faits}`;
      const [l] = await h.db.select({ document: documentDeLEnvoi }).from(envois);
      assert.equal(l!.document, codeDuDocument(faits), JSON.stringify(faits));
    }
    // Photo reçue avant la demande de justificatifs : gardée avec la rédaction, rendue avec l'attente, jamais exigée au retour.
    await h.sql`update redactions set faits_cites = ${[FAIT_JUSTIFICATIFS, 'sans_photo_produit']}`;
    await h.sql`update conversations set modele_attendu = 'T4'`;
    assert.deepEqual((await conversationDuFil(h.db, c.fil, new Date()))?.attente, { modele: 'T4', commande: NUMERO, photosDejaRecues: ['photo_produit'] });
  });

  it('J. article manquant sans n° de commande : un seul message demande les justificatifs, attestations jointes ; aucune commande retenue (décision 47)', async () => {
    const premier = 'Bonjour il manque un article dans ma commande !';
    const c = await ouvrir({
      premier, corps: 'Nous sommes désolés qu\'un article manque dans votre colis.', faits: [FAIT_JUSTIFICATIFS], // le rédacteur connaît la famille du document, pas le document
      sortie: classement({ intention: 'erreur_preparation', sousType: 'produit_manquant', passages: [premier] }),
    });
    const p1 = await c.passage(11);
    assert.deepEqual(await c.envoyes(), ['REDACTION:envoye'], JSON.stringify([p1, await c.motifs()]));
    const [e1] = c.m.envoyes;
    // PRODUIT-MANQUANT-1228 : une seule commande connue à son adresse : son n° n'est pas redemandé, donc le texte de l'IA et le paragraphe du code.
    assert.match(e1!.texte, /un article manque[\s\S]*l’attestation sur l’honneur de non-détention du produit/);
    assert.doesNotMatch(e1!.texte, /28817/, 'la commande trouvée par l\'adresse n\'est jamais écrite');
    assert.equal(e1!.pieces?.length, 1);
    assert.equal((await h.sql`select attente_de, modele_attendu from conversations`).map((x) => `${x.attente_de}:${x.modele_attendu}`).join(), 'cliente:T183');
    assert.deepEqual([...await h.sql`select commande from envois`].map((x) => x.commande), [null]);
    c.repondre('Bonjour, voici les documents, commande 28817.', { ...CAPTURE, type_piece: 'photo_produit', produit_visible: true, etiquette_lisible: 'oui' });
    const p2 = await c.passage(19);
    assert.equal(c.m.tickets.length, 0, 'produits manquants : la réclamation garde le clic de l\'équipe');
    assert.equal(c.m.envoyes.length, 1, JSON.stringify([p2, await c.motifs()]));
  });

  // QUESTION-EN-PLUS-1223 (demande 861) : les règles envoient T7, et le message pose une question à laquelle T7 ne répond pas.
  // JUSTIFICATIFS-SUITE-1225 (853, 888) : le service a déjà répondu à autre chose, puis elle signale un article manquant.
  const MANQUE = 'Bonjour, je viens de recevoir ma commande 28817 : il manque un produit dans mon colis. Merci de me le renvoyer.';
  it('Q. article manquant signalé après une réponse du service : les justificatifs sont demandés tout de suite, une seule fois', async () => {
    const c = await ouvrir({ premier: 'Bonjour, où puis-je trouver le mode d\'emploi de vos produits ?', corps: 'Merci pour votre message, nous en prenons bien note.', faits: [], reglages: { suite_envoi: 'envoi' }, sortie: classement({ intention: 'autre_sav', passages: ['le mode d\'emploi de vos produits'] }) });
    await c.passage(11);
    assert.equal(c.m.envoyes.length, 1);
    c.repondre(MANQUE, null);
    c.m.classements.at(-1)!.sortie = classement({ intention: 'erreur_preparation', numero: '28817', passages: ['il manque un produit dans mon colis'] });
    const p2 = await c.passage(19);
    assert.equal(c.m.envoyes.length, 2, JSON.stringify([p2, await c.motifs()]));
    assert.match(c.m.envoyes[1]!.texte, /merci de nous transmettre, en réponse à cet e-mail/);
    assert.match(c.m.envoyes[1]!.texte, /l’attestation sur l’honneur de non-détention du produit/);
    assert.equal(c.m.envoyes[1]!.pieces?.length, 1);
    assert.equal((await h.sql`select attente_de, modele_attendu from conversations`).map((x) => `${x.attente_de}:${x.modele_attendu}`).join(), 'cliente:T4');
    c.repondre('Bonjour, avez-vous des nouvelles ? Il manque toujours un produit dans mon colis.', null);
    c.m.classements.at(-1)!.sortie = classement({ intention: 'erreur_preparation', numero: '28817', passages: ['Il manque toujours un produit'] });
    await c.passage(11);
    assert.equal(c.m.envoyes.filter((x) => (x.pieces?.length ?? 0) > 0).length, 1, 'jamais demandés deux fois');
  });

  // PRODUIT-MANQUANT-1228 (926, #19451) : colis renvoyé (« BIS »), ticket du premier colis, photos jointes : les règles rendent la main, la réponse type de Brow.X part.
  it('R. article manquant : la réponse type de l\'équipe part mot pour mot avec l\'attestation, dans sa version modifiée ; ni rédacteur ni juge', async () => {
    const c = await ouvrir({
      premier: 'Bonjour, ma commande 28817 est arrivée sans scotch et il y a pas tous les produits. Merci de voir aussi pour annuler.', corps: 'Texte de l\'IA qui ne doit pas partir.',
      sortie: classement({ intention: 'erreur_preparation', numero: '28817', passages: ['il y a pas tous les produits'] }),
    });
    const md = lireMd(fichierDuModele('T200'));
    await h.sql`insert into modeles_versions (code, contenu, empreinte, auteur, active) values ('T200', ${md.replace('il manque un ou plusieurs produits dans votre colis', 'il manque des produits dans votre colis (texte de l’équipe)')}, ${empreinteModele(md.replace('il manque un ou plusieurs produits dans votre colis', 'il manque des produits dans votre colis (texte de l’équipe)'))}, 'equipe@exemple.test', true)`;
    try {
      const p1 = await c.passage(11);
      assert.equal(c.m.envoyes.length, 1, JSON.stringify([p1, await c.motifs()]));
      const [e1] = c.m.envoyes;
      assert.match(e1!.texte, /il manque des produits dans votre colis \(texte de l’équipe\)[\s\S]*7 jours[\s\S]*L’équipe Brow\.X Professionnel/);
      assert.doesNotMatch(e1!.texte, /Texte de l'IA/);
      assert.deepEqual(e1!.pieces?.map((x) => x.nom), ['attestation-non-detention-produits.pdf']);
      assert.equal((await h.sql`select attente_de, modele_attendu from conversations`).map((x) => `${x.attente_de}:${x.modele_attendu}`).join(), 'cliente:T4');
      assert.equal((await h.sql`select count(*)::int as n from appels_ia where usage in ('redaction', 'juge_redaction')`)[0]!.n, 0);
    } finally { await h.sql`delete from modeles_versions where code = 'T200'`; }
  });

  it('Q bis. l\'équipe a écrit dans la conversation : aucun document demandé par le service', async () => {
    const c = await ouvrir({ premier: 'Bonjour, où puis-je trouver le mode d\'emploi de vos produits ?', corps: 'Merci pour votre message, nous en prenons bien note.', faits: [], reglages: { suite_envoi: 'envoi' }, sortie: classement({ intention: 'autre_sav', passages: ['le mode d\'emploi de vos produits'] }) });
    await c.passage(11);
    c.m.ecrireMessage(c.fil, { ...message({ id: `${c.fil}e9`, de: BOITE, date: new Date(), texte: 'Bonjour, le voici sur notre site. Myriam', objet: 'Re: Colis' }), labelIds: ['SENT'], a: [{ nom: 'Cliente', adresse: c.cliente }] });
    c.repondre(MANQUE, null);
    c.m.classements.at(-1)!.sortie = classement({ intention: 'erreur_preparation', numero: '28817', passages: ['il manque un produit dans mon colis'] });
    await c.passage(19);
    assert.equal(c.m.envoyes.filter((x) => (x.pieces?.length ?? 0) > 0).length, 0);
  });

  it('O. T7 et une question en plus : l\'attestation part, l\'équipe voit la question ; la pièce revenue ouvre toujours la réclamation', async () => {
    const c = await ouvrir({ premier: 'Bonjour, ma commande 28817 est indiquée livrée mais je n\'ai rien reçu. Si je fais une nouvelle commande, est-ce que j\'aurai les produits en double ?' });
    const p1 = await c.passage(11);
    assert.deepEqual(await c.envoyes(), ['T7:envoye'], JSON.stringify([p1, await c.motifs()]));
    assert.equal(c.m.envoyes[0]!.pieces?.length, 1, 'attestation jointe');
    assert.deepEqual(await c.motifs(), ['reponse_attente_suite_equipe'], 'la question revient à l\'équipe avec l\'envoi');
    assert.equal((await h.sql`select attente_de, modele_attendu from conversations`).map((x) => `${x.attente_de}:${x.modele_attendu}`).join(), 'cliente:T7');
    c.repondre('Bonjour, voici l\'attestation complétée. Merci de votre aide.', ATTESTATION);
    const p2 = await c.passage(19);
    assert.deepEqual(await c.tickets(), ['F3:cree'], JSON.stringify([p2, await c.motifs()]));
    assert.equal(c.m.envoyes.length, 1);
  });

  it('P. T7 seul (« où est mon colis ? ») : aucune demande de plus pour l\'équipe', async () => {
    const c = await ouvrir({ premier: 'Bonjour, ma commande 28817 est indiquée livrée mais je n\'ai rien reçu. Où est mon colis ?' });
    const p1 = await c.passage(11);
    assert.deepEqual(await c.envoyes(), ['T7:envoye'], JSON.stringify([p1, await c.motifs()]));
    assert.deepEqual(await c.motifs(), []);
  });

  it('E. l\'équipe a repris la conversation : rien ne part sans elle', async () => {
    const c = await ouvrir();
    await c.passage(11);
    c.m.ecrireMessage(c.fil, { ...message({ id: `${c.fil}eq`, de: BOITE, nom: 'SAV', date: new Date(), texte: 'Bonjour, je regarde votre dossier.', objet: 'Re: Colis' }), labelIds: ['SENT'] });
    await h.horloge.avancer(600_000);
    c.repondre('Voici l\'attestation complétée.', ATTESTATION);
    await c.passage(19);
    assert.equal(c.m.tickets.length, 0, JSON.stringify(await c.motifs()));
  });
});
