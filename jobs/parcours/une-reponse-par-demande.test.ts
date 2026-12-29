// Parcours « une seule réponse par demande, bien informée » (UNE-REPONSE-PAR-DEMANDE-1229, demande 934, Simon, 2026-12-29 : « le service lui a préparé deux e-mails : l'un
// annonce le retour du colis, l'autre dit seulement que nous étudions sa demande […] corrige ») par le vrai passage : F1 et T2 au premier passage, Futurlog répond au
// portail, la suite reste en attente (disjoncteur ouvert), la cliente réécrit dans une autre conversation et un passage la lit avant 10 h 30 : les deux réponses attendent
// ensemble. La nouvelle connaît la réponse de Futurlog et remplace la suite.
// Sens sûr : texte refusé par le juge ou qui tait la nouvelle, la suite part ; deux commandes, deux réponses ; commande d'une autre, rien n'est dit. Base jetable locale.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEME_JUGE, SYSTEME_MARQUEURS, SYSTEME_REDACTION, SYSTEME_SECONDE } from '../../core/redaction.ts';
import { FLUX } from '../../store/db.ts';
import { JOUR_MS, aucunTodoDevenuVert, bilanFinalDesPhases, baseDuHarnais, classement, commande, expedition, monde, passer, phase, poser, toutAutomatique } from './harnais.test.ts';
import type { BaseHarnais, Phase } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

const NOUVELLE = 'Bonjour,\nLe colis a été retrouvé, il est de nouveau en cours de livraison.\nBien cordialement,\nEquipe Supply Chain et Support Client';
const DITE = 'Notre logisticien nous indique que votre colis a été retrouvé et qu\'il est de nouveau en cours de livraison.';
const TUE = 'Merci pour votre message. Nous étudions votre demande.';
const JUGE_OK = { repond: 'toute', affirmation_non_etayee: false, consigne_suivie: false, hors_perimetre: false };
const marque = (systeme: string) => systeme.slice(0, 50);
const CLES = ['remplace', 'refus', 'tait', 'deuxcommandes'] as const;
type Cle = (typeof CLES)[number];
interface Course { cle: Cle; fil: string; fil2: string; numero: string; numero2: string; cliente: string; ticket: string }

describe('une seule réponse par demande (base jetable)', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  let p: Phase;
  const requetes: string[] = [];
  const courses: Course[] = CLES.map((cle, i) => ({ cle, fil: `d1d00000000000${String(i).padStart(2, '0')}`, fil2: `d1e00000000000${String(i).padStart(2, '0')}`, numero: `71${i}10`, numero2: `72${i}20`, cliente: `ur-${i}@exemple.test`, ticket: '' }));
  const de = (cle: Cle) => courses.find((x) => x.cle === cle)!;
  const envois = async (c: Course) => (await h.sql`select fil_id, statut, detail from envois where fil_id in (${c.fil}, ${c.fil2}) and code_message like 'REDACTION%' order by id`)
    .map((x) => `${x.fil_id === c.fil ? 'avant' : 'neuf'}:${x.statut}${x.detail === null ? '' : `:${x.detail}`}`);
  let comptes: Record<string, number> = {};
  const attente: Partial<Record<Cle, string[]>> = {}; // lignes avant l'heure des envois

  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
    const repondre = (requete: string): unknown => {
      if (requete.includes(marque(SYSTEME_JUGE))) return requete.includes('zebre-refus') ? { ...JUGE_OK, affirmation_non_etayee: true } : JUGE_OK;
      if ([SYSTEME_REDACTION, SYSTEME_SECONDE, SYSTEME_MARQUEURS].some((x) => requete.includes(marque(x)))) {
        requetes.push(requete);
        return { couverte: true, corps: requete.includes('zebre-nonrecu') ? 'Nous sommes désolés de ce qui vous arrive avec votre commande.' : requete.includes('zebre-tait') || requete.includes('zebre-deuxcommandes') ? TUE : DITE, acte: 'information', faits_cites: [], confiance: 'haute' };
      }
      return { modele: 'passer_equipe', citations: [], confiance: 'haute' };
    };
    assert.deepEqual((await toutAutomatique(h, { redaction_envoi: 'envoi' })).manquantes, []);
    p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'claude'], claude: repondre }));
    const enRoute = (numero: string) => expedition(`#${numero}`, 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) });
    for (const c of courses) {
      const texte = `Bonjour, où est ma commande ${c.numero} ? Merci`;
      poser(p.m, { fil: c.fil, cliente: c.cliente, id: `u${c.numero}`, texte, sortie: classement({ intention: 'suivi_colis', numero: c.numero, passages: [texte] }), commande: commande(`#${c.numero}`, c.cliente), expedition: enRoute(c.numero) });
    }
    await p.passer(11);
    let n = 500;
    for (const c of courses) {
      const [t] = await h.sql`select ticket_futurlog from tickets where commande = ${`#${c.numero}`} and code_action = 'F1'`;
      assert.ok(t?.ticket_futurlog, `F1 de #${c.numero}`);
      c.ticket = t.ticket_futurlog as string;
      const le = new Date().toISOString();
      const [d] = await h.sql`select dossier_id from dossiers_fils where fil_id = ${c.fil}`;
      await h.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le, dossier_id) values (${c.ticket}, 'attente_nous', 'pending', ${`#${c.numero}`}, ${le}, ${le}, 1, ${le}, ${d!.dossier_id as number})`;
      await h.sql`insert into messages_portail (ticket_futurlog, message_id, le, auteur, texte) values (${c.ticket}, ${String(n += 1)}, ${le}, 'futurlog', ${NOUVELLE})`;
    }
    // La suite est écrite, puis retenue : aucun envoi ce soir-là.
    for (const f of FLUX) await h.sql`insert into parametres (cle, valeur) values (${`disjoncteur_${f}`}, 'ouvert') on conflict (cle) do update set valeur = 'ouvert'`;
    await p.passer(19);
    for (const c of courses) assert.deepEqual(await envois(c), ['avant:planifie'], c.cle);
    await h.horloge.aller(new Date(Date.now() + 3 * 3600_000)); // la cliente écrit dans la nuit
    for (const c of courses) {
      const numero = c.cle === 'deuxcommandes' ? c.numero2 : c.numero;
      const texte = `Bonjour, que faites-vous pour ma commande ${numero} ? Je vous ai déjà écrit. zebre-${c.cle}`;
      poser(p.m, { fil: c.fil2, cliente: c.cliente, id: `v${c.numero}`, texte, sortie: classement({ intention: 'autre_sav', numero, passages: [texte] }), commande: commande(`#${numero}`, c.cliente), expedition: enRoute(numero) });
    }
    for (const f of FLUX) await h.sql`update parametres set valeur = 'ferme' where cle = ${`disjoncteur_${f}`}`;
    requetes.length = 0;
    await h.horloge.aller(new Date(Date.now() + 10.5 * 3600_000)); // 8 h 35 : lue avant l'heure des envois
    const matin = await passer(h, p.m, { mode: 'courant' });
    comptes = ((await h.sql`select comptes from passages where id = ${matin.passageId}`)[0]!.comptes ?? {}) as Record<string, number>;
    for (const c of courses) attente[c.cle] = await envois(c);
    await p.passer(11);
  });
  after(async () => {
    await h?.fermer();
  });

  it('invariants de chaque passage', () => assert.deepEqual(p.manquements, []));
  it('la nouvelle réponse a lu l\'autre conversation et Futurlog ; elle part seule, l\'ancienne lui cède sans revenir à l\'équipe', async () => {
    const c = de('remplace');
    const lue = requetes.filter((x) => x.includes('zebre-remplace'));
    assert.ok(lue.length === 1 && lue[0]!.includes('au sujet de la même commande') && lue[0]!.includes('Logisticien : Bonjour') && lue[0]!.includes(`où est ma commande ${c.numero}`), JSON.stringify(comptes));
    assert.deepEqual(attente.remplace, ['avant:annule:remplacee_par_recente', 'neuf:planifie'], JSON.stringify(comptes));
    assert.deepEqual(await envois(c), ['avant:annule:remplacee_par_recente', 'neuf:envoye']);
    assert.equal((await h.sql`select count(*)::int as n from decisions where fil_id = ${c.fil} and motif like 'envoi_annule%'`)[0]!.n, 0);
  });
  it('texte refusé par la relecture : la réponse déjà prête part, une seule', async () => {
    assert.deepEqual(await envois(de('refus')), ['avant:envoye'], JSON.stringify(comptes));
  });
  it('texte qui tait la nouvelle, même réécrit : il ne remplace rien, la réponse qui la dit part', async () => {
    assert.ok(requetes.filter((x) => x.includes('zebre-tait')).some((x) => x.includes('nouvelle_du_logisticien_non_dite')));
    assert.deepEqual(await envois(de('tait')), ['avant:envoye'], JSON.stringify(comptes));
  });
  it('deux commandes : deux demandes, deux réponses ; la nouvelle de l\'une n\'est jamais remise à l\'autre', async () => {
    assert.ok(requetes.filter((x) => x.includes('zebre-deuxcommandes')).every((x) => !x.includes('Logisticien : ')));
    assert.deepEqual(await envois(de('deuxcommandes')), ['avant:envoye', 'neuf:envoye'], JSON.stringify(comptes));
  });

  // Relecture du 2026-12-29 : ce que l'IA lit en plus ne change ni le document à joindre, ni l'état relu.
  async function ensuite(cle: string, i: number, texte: (n: string) => string, intention: 'livre_non_recu' | 'autre_sav', futurlog: { ticket: number; minutes: number; texte: string }[], etat = 90): Promise<{ neuf: string; versions: string[] }> {
    const [avant, neuf, numero, cliente] = [`d2d00000000000${String(i).padStart(2, '0')}`, `d2e00000000000${String(i).padStart(2, '0')}`, `73${i}30`, `ur2-${i}@exemple.test`];
    const t0 = `Bonjour, où est ma commande ${numero} ? Merci`;
    const exp = (etat: number) => { const e = expedition(`#${numero}`, etat, { expedieLe: new Date(Date.now() - 1 * JOUR_MS), lignes: true }); e.colis[0]!.transporteur = 'GLS_DFR'; return e; };
    poser(p.m, { fil: avant, cliente, id: `w${numero}`, texte: t0, sortie: classement({ intention: 'suivi_colis', numero, passages: [t0] }), commande: commande(`#${numero}`, cliente), expedition: exp(40) });
    await p.passer(11);
    for (const [k, m] of futurlog.entries()) {
      const le = new Date(Date.now() + m.minutes * 60_000).toISOString();
      const ticket = `99${numero}${m.ticket}`;
      const [d] = await h.sql`select dossier_id from dossiers_fils where fil_id = ${avant}`;
      await h.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le, dossier_id) values (${ticket}, 'attente_nous', 'pending', ${`#${numero}`}, ${le}, ${le}, 1, ${le}, ${d!.dossier_id as number}) on conflict (ticket_futurlog) do nothing`;
      await h.sql`insert into messages_portail (ticket_futurlog, message_id, le, auteur, texte) values (${ticket}, ${`8${numero}${k}`}, ${le}, 'futurlog', ${m.texte})`;
    }
    await h.horloge.aller(new Date(Date.now() + 2 * 3600_000));
    const t1 = `${texte(numero)} zebre-${cle}`;
    poser(p.m, { fil: neuf, cliente, id: `x${numero}`, texte: t1, sortie: classement({ intention, numero, passages: [t1.slice(0, 40)] }), commande: commande(`#${numero}`, cliente), expedition: exp(etat) });
    await p.passer(19);
    return { neuf, versions: (await h.sql`select faits_cites from redactions where fil_id = ${neuf}`).flatMap((x) => x.faits_cites as string[]) };
  }
  it('colis livré non reçu, après une première conversation : l\'attestation part toujours', async () => {
    await h.sql`delete from messages_portail`; // un relevé de plus de trois heures ferme les documents (tickets_non_relus)
    await h.sql`delete from tickets_portail`;
    const r = await ensuite('nonrecu', 1, (n) => `Bonjour, ma commande ${n} est indiquée livrée mais je n'ai rien reçu. Si elle est perdue, je préfère annuler la commande.`, 'livre_non_recu', []);
    assert.ok(r.versions.includes('attestation_jointe'), JSON.stringify(r));
  });
  it('commande livrée depuis : la nouvelle dépassée de Futurlog n\'est pas remise à l\'IA', async () => {
    const avant = requetes.length;
    await ensuite('livree', 2, (n) => `Bonjour, j'ai une question sur ma commande ${n}, reçue hier.`, 'autre_sav', [{ ticket: 1, minutes: 1, texte: NOUVELLE }]);
    const lues = requetes.slice(avant).filter((x) => x.includes('zebre-livree'));
    assert.ok(lues.length > 0 && lues.every((x) => x.includes('au sujet de la même commande') && !x.includes('Logisticien : ')), String(lues.length));
  });

  it('deux tickets : la nouvelle la plus récente, pas celle du ticket le plus récemment touché', async () => {
    const avant = requetes.length;
    await ensuite('deuxtickets', 3, (n) => `Bonjour, que faites-vous pour ma commande ${n} ?`, 'autre_sav', [
      { ticket: 1, minutes: 1, texte: 'Bonjour,\nLe colis est bloqué en douane.' }, { ticket: 2, minutes: 30, texte: NOUVELLE }, { ticket: 1, minutes: 60, texte: 'Bonjour,\nJe reviens vers vous.' }], 40);
    const lues = requetes.slice(avant).filter((x) => x.includes('zebre-deuxtickets'));
    assert.ok(lues.length > 0 && lues.every((x) => x.includes('Le colis a été retrouvé') && !x.includes('bloqué en douane')), String(lues.length));
  });

  bilanFinalDesPhases(['intention_autre_sav_sans_flux', 'veto_annulMod', 'tickets_futurlog_non_relus']);
  aucunTodoDevenuVert();
});
