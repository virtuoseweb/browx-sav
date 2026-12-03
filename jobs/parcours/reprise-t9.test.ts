// REPRISE-APRES-DEMANDE-1203 : la réponse à notre demande de précision T9 relue sur le chemin réel (vrai main, base jetable, faux Gmail, Shopify, Futurlog et
// faux classifieurs). Le passage lit en base la dernière T9 du fil (variante, message décidé), retrouve le message d'origine dans le fil Gmail, et A et B
// classent l'origine plus la réponse. Sous `suite_active` seulement ; `suite_envoi` fermé (défaut) : la décision du jour n'est remplacée que si sa route du
// jour est déjà l'exception, et la reprise garde l'exception (ombre) ; `suite_envoi` = envoi : la reprise décide. Gardes : identité de la commande écrite,
// équipe après la T9 (gel), santé, seconde T9, automate ; `suite_active` coupé : parité. Données synthétiques seulement.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FLUX } from '../../store/db.ts';
import { BOITE, JOUR_MS, aucunTodoDevenuVert, baseDuHarnais, bilanFinalDesPhases, classement, commande, expedition, monde, phase, poser, regler, toutAutomatique } from './harnais.test.ts';
import type { BaseHarnais, Cas, IssuePassage, Monde, Phase } from './harnais.test.ts';
import type { EntreeA } from '../../core/classifieurs.ts';
import type { SortieClassifieur } from '../../core/route/types.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

const ORIGINE = 'Bonjour, le flacon est arrivé cassé dans mon colis. Merci';
const defaut = (numero: string | null, signaux: SortieClassifieur['signaux'] = ['defaut']): SortieClassifieur =>
  classement({ intention: 'produit_defectueux', numero, signaux, articlesCites: ['flacon'], passages: ['le flacon est arrivé cassé'] });

// Origine autre que ORIGINE (un seul fil) : le code postal de la commande écrit dans l'origine seule (identité, voie 2).
const ORIGINE_CP = 'Bonjour, le flacon est arrivé cassé dans mon colis, code postal 75001. Merci';
const ORIGINES = [ORIGINE, ORIGINE_CP];
// Réponse qui demande l'annulation : lue seule (décision du jour), aucune demande ; relue avec l'origine (reprise), une annulation (geste possible).
const REPONSE_ANNUL = 'Je souhaite annuler ma commande 41016. Merci';
// Premier message : produit défectueux sans n° (comme r212) : T9 variante numero_commande.
function origine(ph: string, k: string, texte = ORIGINE, sortie: SortieClassifieur = defaut(null)): Cas {
  const cliente = `reprise-${ph}-${k}@exemple.test`;
  return { fil: `${ph}e000000000${k}`, cliente, id: `e${ph}${k}`, texte, sortie };
}
// Réponse de la cliente dans le même fil (même en-tête d'authentification que l'origine).
function repondre(
  m: Monde, c: Cas, texte: string,
  p: { id?: string; de?: string; labelIds?: string[]; entetes?: Record<string, string>; piecesJointes?: boolean; repondreA?: string; date?: number } = {},
): void {
  const premier = m.fils.get(c.fil)!.messages[0]!;
  const id = p.id ?? `${c.id}r`;
  m.ecrireMessage(c.fil, {
    ...premier, id, date: p.date ?? Date.now(), texte, objet: `Re: ${premier.objet}`, labelIds: p.labelIds ?? premier.labelIds,
    ...(p.de === undefined ? {} : { de: { nom: '', adresse: p.de } }), ...(p.piecesJointes === undefined ? {} : { piecesJointes: p.piecesJointes }),
    ...(p.repondreA === undefined ? {} : { repondreA: { nom: '', adresse: p.repondreA } }),
    entetes: { ...premier.entetes, 'message-id': `<${id}@exemple.test>`, ...p.entetes },
  });
}
const reponseNumero = (n: string) => `Voici mon numéro de commande : ${n}. Merci`;

const decisionsDu = async (h: BaseHarnais, fil: string) =>
  [...await h.sql`select route, route_aujourdhui, code_message, motif from decisions where fil_id = ${fil} order by id`].map((d) => `${d.route}>${d.route_aujourdhui}/${d.code_message ?? '-'}/${d.motif}`);
const envoisDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select code_message from envois where fil_id = ${fil} and statut <> 'annule' order by id`].map((e) => e.code_message as string);
const comptes = async (h: BaseHarnais, i: IssuePassage): Promise<Record<string, number>> =>
  ((await h.sql`select comptes from passages where id = ${i.passageId}`)[0]?.comptes ?? {}) as Record<string, number>;

// A et B : l'origine suivie de la réponse (texte relu par le passage) rend le défaut avec le n° écrit ; la réponse seule, sa propre ligne de table.
// Chaque appel qui lit une origine et une réponse (la reprise) est noté : les gardes se prouvent aussi par l'absence de cet appel (aucun coût).
const appelsReprise: string[] = [];
function classeur(m: () => Monde, reprises: Record<string, SortieClassifieur>) {
  return (e: EntreeA): SortieClassifieur | null => {
    const o = ORIGINES.find((x) => e.texte.includes(x));
    if (o !== undefined && e.texte.trim() !== o) {
      appelsReprise.push(e.texte);
      const r = Object.entries(reprises).find(([t]) => e.texte.includes(t));
      if (r !== undefined) return r[1];
    }
    if (e.texte.trim() === ORIGINE) return defaut(null);
    return [...m().classements].reverse().find((x) => e.texte.includes(x.texte))?.sortie ?? null;
  };
}
const repriseAppelee = (texte: string): boolean => appelsReprise.some((t) => t.includes(texte));

interface Course { p: Phase; m: Monde; c: Record<string, Cas>; t9: IssuePassage; reponse: IssuePassage; seconde?: IssuePassage }

// Une phase : les origines posées (T9 au passage de 11 h), puis les réponses (passage de 19 h). `autres` : origine propre d'un cas.
async function jouer(
  h: BaseHarnais, ph: string, n: number, cles: string[], reponses: (m: Monde, c: Record<string, Cas>) => void | Promise<void>, reprises: Record<string, SortieClassifieur>,
  autres: Record<string, [string, SortieClassifieur]> = {},
): Promise<Course> {
  let m: Monde;
  m = monde(h, { permis: ['envoyer', 'creerTicket', 'brouillon'], classer: classeur(() => m, reprises) });
  const p = phase(h, m);
  const c = Object.fromEntries(cles.map((k, i) => [k, origine(ph, String(i + 1).padStart(4, '0'), ...(autres[k] ?? []))]));
  for (const x of Object.values(c)) poser(m, x);
  const t9 = await p.passer(11);
  await reponses(m, c);
  const reponse = await p.passer(19);
  void n;
  return { p, m, c, t9, reponse };
}
// Commande colisée et livrée (état 90) de la cliente du cas.
function commandeDe(m: Monde, c: Cas, numero: string, email = c.cliente): void {
  m.commandes.set(`#${numero}`, commande(`#${numero}`, email));
  m.expeditions.push(expedition(`#${numero}`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }));
}

describe('reprise après T9 de bout en bout', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  let ombre: Course;
  let envoi: Course;
  let coupee: Course;
  let defaut4: Course;
  let manquantes: string[];
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
    manquantes = (await toutAutomatique(h, Object.fromEntries(FLUX.map((f) => [`disjoncteur_${f}`, 'ferme'])))).manquantes;

    // Phase 1 : étape suite par défaut (active en ombre, `suite_envoi` fermé).
    ombre = await jouer(h, 'o1', 1, [
      'ok', 'autre', 'equipe', 'sante', 'sansnum', 'auto', 'expeditrice', 'adresse', 'piece', 'dossiers', 'valide', 'nonauth', 'replyto', 'melee', 'cp', 'annul',
    ], async (m, c) => {
      const sansDemande = (n: string) => m.classements.push({ texte: reponseNumero(n), sortie: classement({ intention: 'sans_demande', numero: n, passages: [reponseNumero(n)] }) });
      commandeDe(m, c.ok!, '41001');
      repondre(m, c.ok!, reponseNumero('41001'));
      m.classements.push({ texte: reponseNumero('41001'), sortie: classement({ intention: 'sans_demande', numero: '41001', passages: [reponseNumero('41001')] }) });
      // N° d'une autre personne : la commande existe, mais à une autre adresse (arbitrage 9 : jamais rattachée par la seule adresse e-mail du fil).
      commandeDe(m, c.autre!, '41002', 'quelqu-un-d-autre@exemple.test');
      repondre(m, c.autre!, reponseNumero('41002'));
      m.classements.push({ texte: reponseNumero('41002'), sortie: classement({ intention: 'sans_demande', numero: '41002', passages: [reponseNumero('41002')] }) });
      // L'équipe écrit après la T9, puis la cliente répond : gel (fil repris).
      commandeDe(m, c.equipe!, '41003');
      repondre(m, c.equipe!, 'Bonjour, nous regardons votre demande.', { id: `${c.equipe!.id}q`, de: BOITE, labelIds: ['SENT'] });
      repondre(m, c.equipe!, reponseNumero('41003'));
      m.classements.push({ texte: reponseNumero('41003'), sortie: classement({ intention: 'sans_demande', numero: '41003', passages: [reponseNumero('41003')] }) });
      // Santé dans la réponse.
      commandeDe(m, c.sante!, '41004');
      const sante = `${reponseNumero('41004')} J'ai eu une irritation de la peau.`;
      repondre(m, c.sante!, sante);
      m.classements.push({ texte: sante, sortie: classement({ intention: 'sans_demande', numero: '41004', signaux: ['sante'], passages: [sante] }) });
      // Sans n° : jamais une seconde T9.
      repondre(m, c.sansnum!, 'Je ne retrouve pas mon numéro, désolée.');
      m.classements.push({ texte: 'Je ne retrouve pas mon numéro, désolée.', sortie: classement({ intention: 'sans_demande', passages: ['Je ne retrouve pas mon numéro'] }) });
      // Réponse automatique (absence) : jamais une demande.
      repondre(m, c.auto!, 'Je suis absente jusqu\'au 10 décembre.', { entetes: { 'auto-submitted': 'auto-replied' } });
      // Une autre expéditrice répond dans le fil, avec un n° à elle : jamais lue comme la précision attendue de la cliente.
      commandeDe(m, c.expeditrice!, '41007', 'une-autre@exemple.test');
      repondre(m, c.expeditrice!, reponseNumero('41007'), { de: 'une-autre@exemple.test' });
      m.classements.push({ texte: reponseNumero('41007'), sortie: classement({ intention: 'sans_demande', numero: '41007', passages: [reponseNumero('41007')] }) });
      // Arbitrage 9 : sans n° écrit, une commande à l'adresse de la cliente n'ouvre jamais la reprise (ni T16, ni T4).
      commandeDe(m, c.adresse!, '41008');
      repondre(m, c.adresse!, 'Je ne retrouve plus mon numéro, désolée.');
      m.classements.push({ texte: 'Je ne retrouve plus mon numéro, désolée.', sortie: classement({ intention: 'sans_demande', passages: ['Je ne retrouve plus mon numéro'] }) });
      // Réponse avec n° et une pièce jointe : la pièce suit son chemin d'aujourd'hui (aucune reprise).
      commandeDe(m, c.piece!, '41009');
      repondre(m, c.piece!, reponseNumero('41009'), { piecesJointes: true });
      m.classements.push({ texte: reponseNumero('41009'), sortie: classement({ intention: 'sans_demande', numero: '41009', passages: [reponseNumero('41009')] }) });
      // D1 (revue) : fil rattaché à deux dossiers ouverts (conversationDuFil rend null, aucune attente T9 lue) : aucune reprise, aucun appel de A et B.
      commandeDe(m, c.dossiers!, '41010');
      await h.sql`with d as (insert into dossiers default values returning id) insert into dossiers_fils (dossier_id, fil_id) select id, ${c.dossiers!.fil} from d`;
      repondre(m, c.dossiers!, reponseNumero('41010'));
      sansDemande('41010');
      // D1 (revue) : validation de l'équipe sur la réponse (message vu = la réponse) : VALIDE_HUMAIN prime, aucune reprise.
      commandeDe(m, c.valide!, '41011');
      const [dv] = await h.sql`select dossier_id from dossiers_fils where fil_id = ${c.valide!.fil}`;
      m.auteurs.add('equipe-fictive@browx.example');
      await h.sql`insert into validations_dossier (dossier_id, fil_id, code_action, commande, auteur, message_vu, message_cite, variables, pieces)
        values (${dv!.dossier_id}, ${c.valide!.fil}, 'F3', '#41011', 'equipe-fictive@browx.example', ${`${c.valide!.id}r`}, null,
        ${JSON.stringify({ date_livraison: 'jour fictif', signature_livraison: 'signature fictive' })}::jsonb,
        ${JSON.stringify([{ message: `${c.valide!.id}r`, partie: '1', rang: 1, fichier: 'piece-1.jpg', format: 'jpeg', taille: 1000 }])}::jsonb)`;
      repondre(m, c.valide!, reponseNumero('41011'));
      sansDemande('41011');
      // Identité (a) : réponse non authentifiée, puis réponse au Reply-To différent du From : aucune reprise.
      commandeDe(m, c.nonauth!, '41012');
      repondre(m, c.nonauth!, reponseNumero('41012'), { entetes: { 'authentication-results': 'mx.google.com; dmarc=fail (p=NONE) header.from=exemple.test' } });
      sansDemande('41012');
      commandeDe(m, c.replyto!, '41013');
      repondre(m, c.replyto!, reponseNumero('41013'), { repondreA: 'une-autre-adresse@exemple.test' });
      sansDemande('41013');
      // Identité (b) : unité mêlée, la cliente répond puis un tiers écrit dans le fil : aucune reprise.
      commandeDe(m, c.melee!, '41014');
      repondre(m, c.melee!, reponseNumero('41014'));
      repondre(m, c.melee!, 'Je confirme la demande de ma collègue.', { id: `${c.melee!.id}t`, de: 'une-tierce@exemple.test', date: Date.now() + 60_000 });
      sansDemande('41014');
      // Identité (c) : le code postal de la commande n'est écrit que dans le message d'origine, la commande est à une autre adresse : jamais la voie 2.
      commandeDe(m, c.cp!, '41015', 'quelqu-un-d-autre-cp@exemple.test');
      repondre(m, c.cp!, reponseNumero('41015'));
      sansDemande('41015');
      // D2 (revue) : la reprise lit une annulation, commande non expédiée, positions des gestes en automatique : la préparation suit la décision du jour
      // (aucune demande lue dans la réponse seule), jamais la reprise : aucun geste.
      m.commandes.set('#41016', commande('#41016', c.annul!.cliente, { statutExpedition: 'UNFULFILLED', statutFinancier: 'PAID' }));
      m.expeditions.push({ numero: '#41016', etat: 'Reçue', codeEtat: 1, lignesCommande: null, colis: [] });
      repondre(m, c.annul!, REPONSE_ANNUL);
      m.classements.push({ texte: REPONSE_ANNUL, sortie: classement({ intention: 'sans_demande', numero: '41016', passages: [REPONSE_ANNUL] }) });
    }, {
      [reponseNumero('41001')]: defaut('41001'), [reponseNumero('41002')]: defaut('41002'), [reponseNumero('41003')]: defaut('41003'),
      [`${reponseNumero('41004')} J'ai eu une irritation`]: defaut('41004', ['defaut', 'sante']), 'Je ne retrouve pas mon numéro': defaut(null),
      'Je ne retrouve plus mon numéro': defaut(null), [reponseNumero('41007')]: defaut('41007'), [reponseNumero('41009')]: defaut('41009'),
      ...Object.fromEntries(['41010', '41011', '41012', '41013', '41014', '41015'].map((n) => [reponseNumero(n), defaut(n)])), [REPONSE_ANNUL]: classement({ intention: 'annulation', numero: '41016', passages: ['Je souhaite annuler ma commande'] }),
    }, { cp: [ORIGINE_CP, defaut(null)] });
    // Une seule reprise : la cliente réécrit après la réponse déjà décidée (T9 reste le dernier envoi en ombre) : jamais relue une seconde fois.
    repondre(ombre.m, ombre.c.ok!, 'Avez-vous bien reçu mon message ?', { id: `${ombre.c.ok!.id}s` });
    ombre.m.classements.push({ texte: 'Avez-vous bien reçu mon message ?', sortie: classement({ intention: 'sans_demande', passages: ['Avez-vous bien reçu mon message'] }) });
    ombre.seconde = await ombre.p.passer(11);

    // Phase 2 : `suite_envoi` ouvert (administration) : la reprise décide et T16 part.
    await regler(h, { suite_envoi: 'envoi' });
    envoi = await jouer(h, 'e2', 2, ['ok', 'autre', 'sante'], (m, c) => {
      commandeDe(m, c.ok!, '42001');
      repondre(m, c.ok!, reponseNumero('42001'));
      m.classements.push({ texte: reponseNumero('42001'), sortie: classement({ intention: 'sans_demande', numero: '42001', passages: [reponseNumero('42001')] }) });
      // Mêmes gardes quand la reprise décide (`suite_envoi` = envoi) : n° d'une autre personne, santé.
      commandeDe(m, c.autre!, '42002', 'quelqu-un-d-autre@exemple.test');
      repondre(m, c.autre!, reponseNumero('42002'));
      m.classements.push({ texte: reponseNumero('42002'), sortie: classement({ intention: 'sans_demande', numero: '42002', passages: [reponseNumero('42002')] }) });
      commandeDe(m, c.sante!, '42003');
      const sante = `${reponseNumero('42003')} J'ai eu une réaction allergique.`;
      repondre(m, c.sante!, sante);
      m.classements.push({ texte: sante, sortie: classement({ intention: 'sans_demande', numero: '42003', signaux: ['sante'], passages: [sante] }) });
    }, {
      [reponseNumero('42001')]: defaut('42001'), [reponseNumero('42002')]: defaut('42002'),
      [`${reponseNumero('42003')} J'ai eu une réaction allergique`]: defaut('42003', ['defaut', 'sante']),
    });
    // Après T16 envoyé, une nouvelle réponse : le dernier envoi n'est plus T9, aucune relecture.
    repondre(envoi.m, envoi.c.ok!, 'Avez-vous bien reçu mon message ?', { id: `${envoi.c.ok!.id}s` });
    envoi.m.classements.push({ texte: 'Avez-vous bien reçu mon message ?', sortie: classement({ intention: 'sans_demande', passages: ['Avez-vous bien reçu mon message'] }) });
    envoi.seconde = await envoi.p.passer(19);

    // Phase 3 : `suite_active` coupé : parité, aucune relecture de la demande.
    await regler(h, { suite_envoi: 'ombre', suite_active: 'non' });
    coupee = await jouer(h, 'c3', 3, ['ok'], (m, c) => {
      commandeDe(m, c.ok!, '43001');
      repondre(m, c.ok!, reponseNumero('43001'));
      m.classements.push({ texte: reponseNumero('43001'), sortie: classement({ intention: 'sans_demande', numero: '43001', passages: [reponseNumero('43001')] }) });
    }, { [reponseNumero('43001')]: defaut('43001') });

    // Phase 4 : configuration de production par défaut à l'arrivée de la réponse. La T9 part sous l'envoi (seule façon d'avoir une T9 envoyée), puis tous les
    // paramètres sont retirés (aucun mode_cron : passage en ombre ; suite_active absent : actif en ombre ; aucun mode de flux, aucune position de geste).
    await regler(h, { suite_active: 'oui' });
    defaut4 = await jouer(h, 'd4', 4, ['ok', 'annul'], async (m, c) => {
      await h.sql`delete from parametres`;
      commandeDe(m, c.ok!, '44001');
      repondre(m, c.ok!, reponseNumero('44001'));
      m.classements.push({ texte: reponseNumero('44001'), sortie: classement({ intention: 'sans_demande', numero: '44001', passages: [reponseNumero('44001')] }) });
      const annul = REPONSE_ANNUL.replace('41016', '44002');
      m.commandes.set('#44002', commande('#44002', c.annul!.cliente, { statutExpedition: 'UNFULFILLED', statutFinancier: 'PAID' }));
      m.expeditions.push({ numero: '#44002', etat: 'Reçue', codeEtat: 1, lignesCommande: null, colis: [] });
      repondre(m, c.annul!, annul);
      m.classements.push({ texte: annul, sortie: classement({ intention: 'sans_demande', numero: '44002', passages: [annul] }) });
    }, {
      [reponseNumero('44001')]: defaut('44001'),
      [REPONSE_ANNUL.replace('41016', '44002')]: classement({ intention: 'annulation', numero: '44002', passages: ['Je souhaite annuler ma commande'] }),
    });
  });
  after(async () => {
    await h?.fermer();
  });

  it('décor : toutes les clés posées, une T9 envoyée par fil au premier passage', async () => {
    assert.deepEqual(manquantes, []);
    for (const co of [ombre, envoi, coupee]) for (const c of Object.values(co.c)) assert.deepEqual((await envoisDu(h, c.fil)).slice(0, 1), ['T9'], c.fil);
  });
  it('ombre : n° de la cliente : reprise relue, T16 calculé, route du jour l\'exception, aucun envoi de plus', async () => {
    const c = ombre.c.ok!;
    assert.deepEqual((await decisionsDu(h, c.fil)).slice(0, 2), ['modele_brow_x>modele_brow_x/T9/t9_precision', 'modele_brow_x>exception/T16/produit_defectueux_photos']);
    assert.deepEqual(await envoisDu(h, c.fil), ['T9']);
    const k = await comptes(h, ombre.reponse);
    // Relues : ok, autre, santé, sans n°, adresse, pièce, code postal, annulation ; ni le fil repris par l'équipe (gel), ni la réponse automatique, ni
    // l'autre expéditrice (non relue), ni les cas de la revue écartés avant toute lecture (deux dossiers, validation, non authentifiée, Reply-To, unité mêlée).
    assert.deepEqual([k.reprise_t9_relue, k.reprise_t9_non_relue], [8, 1], JSON.stringify(k));
    // Remplacées en ombre : ok, autre (identité), santé, sans n°, adresse (seconde T9 interdite), code postal, annulation ; la pièce est décidée à la
    // préparation (chemin des pièces). Chaque décision remplacée prépare sur la décision du jour.
    assert.deepEqual([k.reprise_t9_ombre, k.preparation_decision_du_jour, k.reprise_t9_route_du_jour_forcee], [7, 7, undefined], JSON.stringify(k));
  });
  it('ombre, garde identité : n° d\'une autre personne : l\'équipe (identite_non_confirmee), aucun envoi', async () => {
    const c = ombre.c.autre!;
    assert.deepEqual((await decisionsDu(h, c.fil)).at(-1), 'exception>exception/-/identite_non_confirmee');
    assert.deepEqual(await envoisDu(h, c.fil), ['T9']);
  });
  it('ombre, gel : l\'équipe a écrit après la T9 : fil repris, aucune reprise', async () => {
    const c = ombre.c.equipe!;
    assert.match((await decisionsDu(h, c.fil)).at(-1) ?? '', /fil_humain|humain/);
    assert.deepEqual(await envoisDu(h, c.fil), ['T9']);
  });
  it('ombre, santé : veto santé, l\'équipe, aucun envoi', async () => {
    const c = ombre.c.sante!;
    assert.match((await decisionsDu(h, c.fil)).at(-1) ?? '', /^exception>exception\/-\/(veto_sante|signal_sante)$/);
    assert.deepEqual(await envoisDu(h, c.fil), ['T9']);
  });
  it('ombre, sans n° : jamais une seconde T9', async () => {
    const c = ombre.c.sansnum!;
    assert.deepEqual(await envoisDu(h, c.fil), ['T9']);
    assert.ok(!(await decisionsDu(h, c.fil)).slice(1).some((d) => d.includes('/T9/')));
  });
  it('ombre, automate : la réponse automatique n\'est jamais une demande, aucune reprise', async () => {
    const c = ombre.c.auto!;
    // Seule décision après la T9 : l'échéance sans réponse (passage du lendemain), jamais une reprise.
    assert.deepEqual(await decisionsDu(h, c.fil), ['modele_brow_x>modele_brow_x/T9/t9_precision', 'exception>exception/-/echeance_sans_reponse']);
    assert.deepEqual(await envoisDu(h, c.fil), ['T9']);
  });
  it('aucune donnée personnelle écrite : ni le texte d\'origine ni la réponse, dans aucune table de la base', async () => {
    const tables = [...await h.sql`select table_name from information_schema.tables where table_schema = current_schema() and table_type = 'BASE TABLE'`].map((t) => t.table_name as string);
    assert.ok(tables.includes('decisions') && tables.length > 20, String(tables.length));
    for (const t of tables) {
      const lignes = JSON.stringify([...await h.sql`select * from ${h.sql(t)}`]);
      assert.doesNotMatch(lignes, /flacon est arrivé cassé|Voici mon numéro de commande|irritation de la peau|réaction allergique|retrouve (pas|plus) mon numéro|code postal 75001|souhaite annuler|confirme la demande/, t);
    }
  });
  it('ombre : un envoi par fil (la T9), jamais un autre ; seul brouillon Gmail : la T16 calculée, à la boîte SAV (mode brouillon d\'aujourd\'hui)', async () => {
    const fils = new Set(Object.values(ombre.c).map((c) => c.fil));
    assert.equal(ombre.m.journalAppels.filter((a) => a.outil === 'envoyer' && fils.has(a.objet)).length, fils.size);
    // jobs/brouillons.ts : toute décision dont la route calculée porte un modèle est rendue en brouillon adressé à la boîte SAV, jamais envoyé ;
    // la reprise en ombre suit cette règle (comme les suites fusionnées en ombre).
    assert.deepEqual(ombre.m.journalAppels.filter((a) => a.outil === 'brouillon' && fils.has(a.objet)).map((a) => a.objet), [ombre.c.ok!.fil]);
    assert.deepEqual([...await h.sql`select code_message from brouillons where fil_id = ${ombre.c.ok!.fil}`].map((b) => b.code_message), ['T16']);
  });
  it('ombre, autre expéditrice dans le fil : jamais lue comme la précision (non relue), aucune reprise', async () => {
    const c = ombre.c.expeditrice!;
    assert.ok(!(await decisionsDu(h, c.fil)).some((d) => d.includes('/T16/')));
    assert.deepEqual(await envoisDu(h, c.fil), ['T9']);
    assert.equal((await comptes(h, ombre.reponse)).reprise_t9_non_relue, 1);
  });
  it('ombre, arbitrage 9 : sans n° écrit, la commande à l\'adresse de la cliente n\'ouvre jamais la reprise', async () => {
    const c = ombre.c.adresse!;
    const d = await decisionsDu(h, c.fil);
    assert.ok(!d.slice(1).some((x) => /\/(T16|T4|T9)\//.test(x)), d.join(' ; '));
    assert.deepEqual(await envoisDu(h, c.fil), ['T9']);
  });
  it('ombre, pièce jointe dans la réponse : chemin des pièces d\'aujourd\'hui, aucune reprise', async () => {
    const c = ombre.c.piece!;
    const d = await decisionsDu(h, c.fil);
    assert.ok(!d.slice(1).some((x) => x.includes('/T16/')), d.join(' ; '));
    assert.deepEqual(await envoisDu(h, c.fil), ['T9']);
  });
  it('une seule reprise : une seconde réponse n\'est plus relue (ombre : la réponse a terminé l\'attente T9 ; envoi : T16 dernier envoi)', async () => {
    const k = await comptes(h, ombre.seconde!);
    // La première réponse lue termine l'attente T9 de la conversation : attendLaPrecision écarte la seconde avant toute lecture (ni relue, ni comptée).
    assert.deepEqual([k.reprise_t9_deja_faite, k.reprise_t9_relue, k.reprise_t9_non_relue, k.reprise_t9_ombre, k.decisions], [undefined, undefined, undefined, undefined, 1], JSON.stringify(k));
    assert.ok(!repriseAppelee('Avez-vous bien reçu mon message'));
    assert.ok(!(await decisionsDu(h, ombre.c.ok!.fil)).slice(2).some((x) => x.includes('/T16/')));
    const e = await comptes(h, envoi.seconde!);
    assert.deepEqual([e.reprise_t9_deja_faite, e.reprise_t9_relue, e.reprise_t9_non_relue, e.decisions], [undefined, undefined, undefined, 1], JSON.stringify(e));
    assert.deepEqual(await envoisDu(h, envoi.c.ok!.fil), ['T9', 'T16']);
  });
  it('envoi : `suite_envoi` ouvert, la reprise décide : T16 envoyé après T9, une seule fois', async () => {
    const c = envoi.c.ok!;
    assert.deepEqual((await decisionsDu(h, c.fil)).slice(0, 2), ['modele_brow_x>modele_brow_x/T9/t9_precision', 'modele_brow_x>modele_brow_x/T16/produit_defectueux_photos']);
    assert.deepEqual(await envoisDu(h, c.fil), ['T9', 'T16']);
  });
  it('envoi, gardes : n° d\'une autre personne (identite_non_confirmee) et santé (veto) : l\'équipe, aucun envoi après la T9', async () => {
    assert.deepEqual((await decisionsDu(h, envoi.c.autre!.fil)).at(-1), 'exception>exception/-/identite_non_confirmee');
    assert.match((await decisionsDu(h, envoi.c.sante!.fil)).at(-1) ?? '', /^exception>exception\/-\/(veto_sante|signal_sante)$/);
    for (const c of [envoi.c.autre!, envoi.c.sante!]) assert.deepEqual(await envoisDu(h, c.fil), ['T9'], c.fil);
    assert.equal((await comptes(h, envoi.reponse)).reprise_t9_relue, 3);
  });
  it('suite_active coupé : parité, la demande n\'est pas relue (aucun compte), décision d\'avant', async () => {
    const c = coupee.c.ok!;
    const k = await comptes(h, coupee.reponse);
    assert.equal(k.reprise_t9_relue, undefined, JSON.stringify(k));
    assert.equal(k.reprise_t9_ombre, undefined, JSON.stringify(k));
    assert.doesNotMatch((await decisionsDu(h, c.fil)).at(-1) ?? '', /T16/);
  });

  // Revue (D1) : aucune reprise, aucun appel de A et B en plus, la décision du jour d'aujourd'hui (celle du fil `suite_active` coupé, parité).
  it('D1 : fil rattaché à deux dossiers ouverts, ou validation de l\'équipe sur la réponse : aucune reprise, aucun appel de A et B, décision du jour', async () => {
    const parite = (await decisionsDu(h, coupee.c.ok!.fil)).at(-1);
    assert.equal(parite, 'aucune_action>exception/-/sans_demande_clos');
    assert.equal((await decisionsDu(h, ombre.c.dossiers!.fil)).at(-1), parite);
    // VALIDE_HUMAIN prime (R11 c) : la validation F3 suit son chemin d'aujourd'hui (T8 avec la pièce validée, absente du faux Gmail : l'équipe).
    assert.deepEqual((await decisionsDu(h, ombre.c.valide!.fil)).slice(1, 2), ['flux_4>flux_4/-/dossier_valide_f3_t8']);
    for (const n of ['41010', '41011']) assert.ok(!repriseAppelee(reponseNumero(n)), n);
  });
  it('identité (a, b) : réponse non authentifiée, Reply-To différent, unité mêlée avec un tiers : aucune reprise, aucun appel de A et B', async () => {
    for (const c of [ombre.c.nonauth!, ombre.c.replyto!, ombre.c.melee!]) {
      assert.equal((await decisionsDu(h, c.fil)).at(-1), 'aucune_action>exception/-/sans_demande_clos', c.fil);
      assert.deepEqual(await envoisDu(h, c.fil), ['T9'], c.fil);
    }
    for (const n of ['41012', '41013', '41014']) assert.ok(!repriseAppelee(reponseNumero(n)), n);
  });
  it('identité (c) : le code postal écrit seulement dans le message d\'origine relu ne prouve jamais l\'identité (voie 2) : l\'équipe', async () => {
    assert.ok(repriseAppelee(reponseNumero('41015')));
    assert.equal((await decisionsDu(h, ombre.c.cp!.fil)).at(-1), 'exception>exception/-/identite_non_confirmee');
    assert.deepEqual(await envoisDu(h, ombre.c.cp!.fil), ['T9']);
  });
  const gestesDu = async (fil: string): Promise<number> => Number((await h.sql`select count(*)::int as n from gestes where fil_id = ${fil}`)[0]!.n)
    + Number((await h.sql`select count(*)::int as n from fiches_remboursement f join dossiers_fils x on x.dossier_id = f.dossier_id where x.fil_id = ${fil}`)[0]!.n);
  it('D2 : la reprise lit une annulation (décision remplacée, mode envoi, positions en automatique) : la préparation suit la décision du jour, aucun geste', async () => {
    assert.ok(repriseAppelee(REPONSE_ANNUL));
    assert.equal((await decisionsDu(h, ombre.c.annul!.fil)).at(-1), 'exception>exception/-/intention_annulation_sans_flux');
    assert.equal(await gestesDu(ombre.c.annul!.fil), 0);
    assert.deepEqual(await envoisDu(h, ombre.c.annul!.fil), ['T9']);
  });
  const etatDuDossier = async (fil: string): Promise<string[]> =>
    [...await h.sql`select d.etat from dossiers d join dossiers_fils x on x.dossier_id = d.id where x.fil_id = ${fil} order by d.id`].map((d) => d.etat as string);
  it('D5 : la reprise en ombre n\'écrit jamais EN_ATTENTE_PRECISION au dossier : l\'état du dossier est celui de la décision du jour', async () => {
    for (const c of [ombre.c.ok!, ombre.c.cp!, ombre.c.annul!]) assert.ok(!(await etatDuDossier(c.fil)).includes('EN_ATTENTE_PRECISION'), c.fil);
    // Même état que le fil d'une réponse sans reprise (l'autre expéditrice, décision du jour gardée).
    assert.deepEqual(await etatDuDossier(ombre.c.ok!.fil), await etatDuDossier(ombre.c.expeditrice!.fil));
  });
  it('configuration de production par défaut (aucun mode_cron) : reprise en ombre, aucun brouillon, aucun envoi, aucun ticket, aucun geste, route du jour l\'exception', async () => {
    const k = await comptes(h, defaut4.reponse);
    assert.equal(k.reprise_t9_ombre, 2, JSON.stringify(k));
    const fils = Object.values(defaut4.c).map((c) => c.fil);
    const debut = defaut4.m.debutsPassage.at(-1) ?? 0;
    assert.deepEqual(defaut4.m.journalAppels.filter((a) => ['brouillon', 'envoyer', 'creerTicket'].includes(a.outil) && fils.includes(a.objet) && a.n > debut), []);
    for (const c of Object.values(defaut4.c)) {
      const d = [...await h.sql`select route_aujourdhui from decisions where fil_id = ${c.fil} order by id`].map((x) => x.route_aujourdhui as string);
      assert.equal(d.at(-1), 'exception', c.fil);
      assert.deepEqual(await envoisDu(h, c.fil), ['T9'], c.fil);
      assert.equal(await gestesDu(c.fil), 0, c.fil);
      assert.equal(Number((await h.sql`select count(*)::int as n from tickets t join decisions d on d.id = t.decision_id where d.fil_id = ${c.fil}`)[0]!.n), 0, c.fil);
      assert.equal(Number((await h.sql`select count(*)::int as n from brouillons where fil_id = ${c.fil}`)[0]!.n), 0, c.fil);
      assert.ok(!(await etatDuDossier(c.fil)).includes('EN_ATTENTE_PRECISION'), c.fil);
    }
    assert.equal((await decisionsDu(h, defaut4.c.ok!.fil)).at(-1), 'modele_brow_x>exception/T16/produit_defectueux_photos');
  });

  // Exceptions voulues : chaque garde rend la main à l'équipe ; la reprise en ombre garde la route du jour l'exception (T16 calculé) ; parité : `sans_demande_clos`.
  // Revue : annulation lue par la reprise (`intention_annulation_sans_flux`) ; validation F3 sur la réponse (T8 sans la pièce dans le faux Gmail : `piece_absente`).
  bilanFinalDesPhases([
    'fil_humain', 'identite_non_confirmee', 'produit_defectueux_photos', 'seconde_t9_interdite', 'veto_sante', 'sans_demande_clos', 'intention_annulation_sans_flux', 'piece_absente',
  ]);
  aucunTodoDevenuVert();
});
