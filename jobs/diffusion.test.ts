import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ErreurGmail } from '../connectors/gmail.ts';
import type { Courrier } from '../connectors/gmail-envoi.ts';
import type { AlerteLue, Db } from '../store/db.ts';
import {
  ALERTE_ENVOI_JOURS, accesDiffusion, composerAlertes, dateParis, diffuserAlertes, diffuserRecapitulatif, diffusionReelle,
} from './actions.ts';
import type { DepotDiffusion, OutilsDiffusion } from './actions.ts';

// Mardi 10 novembre 2026, 16 h 20 à Paris (UTC+1).
const MAINTENANT = new Date('2026-11-10T15:20:00Z');
const DESTINATAIRES = ['simon@exemple.test', 'equipe@exemple.test'];

const alerte = (id: number, o: Partial<AlerteLue> = {}): AlerteLue => (
  { id, creeLe: MAINTENANT, type: 'passage_manquant', flux: null, detail: 'creneau 16h absent', ...o }
);

interface Monde {
  depot: DepotDiffusion;
  outils: OutilsDiffusion;
  appels: string[];
  courriers: Courrier[];
  table: (AlerteLue & { envoyeeLe: Date | null })[];
  depuis: Date[];
  surEnvoi: { f: (c: Courrier) => Promise<void> };
}

// Table d'alertes en mémoire qui rejoue réclamer/rendre ; `appels` garde l'ordre des accès et des envois.
function monde(o: { actives?: boolean; destinataires?: string[]; alertes?: AlerteLue[]; reglagesLeve?: Error } = {}): Monde {
  const appels: string[] = [];
  const courriers: Courrier[] = [];
  const depuis: Date[] = [];
  const table = (o.alertes ?? [alerte(1)]).map((a) => ({ ...a, envoyeeLe: null as Date | null }));
  const m: Monde = {
    appels, courriers, table, depuis, surEnvoi: { f: async () => {} },
    depot: {
      async reglages() {
        appels.push('reglages');
        if (o.reglagesLeve) throw o.reglagesLeve;
        return { actives: o.actives ?? true, destinataires: o.destinataires ?? DESTINATAIRES };
      },
      async aEnvoyer(d) {
        appels.push('aEnvoyer');
        depuis.push(d);
        return table.filter((a) => a.envoyeeLe === null && a.creeLe >= d);
      },
      async reclamer(ids) {
        appels.push('reclamer');
        const pris = table.filter((a) => ids.includes(a.id) && a.envoyeeLe === null);
        pris.forEach((a) => (a.envoyeeLe = MAINTENANT));
        return pris.map((a) => a.id);
      },
      async rendre(ids) {
        appels.push('rendre');
        table.filter((a) => ids.includes(a.id)).forEach((a) => (a.envoyeeLe = null));
      },
    },
    outils: {
      async envoyer(c) {
        appels.push('envoyer');
        courriers.push(c);
        await m.surEnvoi.f(c);
      },
      horloge: () => MAINTENANT,
    },
  };
  return m;
}

const silence = (): void => {};

describe('diffusion des alertes : coupée par défaut, jamais sans destinataire', () => {
  it('alertes_actives absent ou non : aucun envoi, aucune réclamation, la ligne reste à envoyer', async () => {
    const m = monde({ actives: false });
    assert.equal(await diffuserAlertes(m.depot, m.outils, silence), 'coupe');
    assert.deepEqual(m.appels, ['reglages']); // ni lecture des alertes, ni réclamation, ni envoi
    assert.equal(m.table[0]!.envoyeeLe, null);
  });

  it('actif mais aucun destinataire : aucun e-mail', async () => {
    const m = monde({ destinataires: [] });
    assert.equal(await diffuserAlertes(m.depot, m.outils, silence), 'sans_destinataire');
    assert.deepEqual(m.appels, ['reglages']);
    assert.deepEqual(m.courriers, []);
  });

  it('actif avec destinataires : une intention posée AVANT l\'appel, un seul courrier, texte seul sans donnée client', async () => {
    const m = monde({ alertes: [alerte(1), alerte(2, { type: 'disjoncteur_ouvert', flux: 'flux_1', detail: 'desaccord_ab 3/10 > 25 % sur 3 j' })] });
    assert.equal(await diffuserAlertes(m.depot, m.outils, silence), 'envoye');
    assert.deepEqual(m.appels, ['reglages', 'aEnvoyer', 'reclamer', 'envoyer']);
    assert.equal(m.courriers.length, 1);
    assert.deepEqual(m.courriers[0]!.destinataires, DESTINATAIRES);
    assert.equal(m.courriers[0]!.objet, '[SAV Brow.X] 2 alertes');
    assert.ok(m.table.every((a) => a.envoyeeLe !== null));
    assert.doesNotMatch(`${m.courriers[0]!.objet}\n${m.courriers[0]!.texte}`, /@/);
  });

  it('rien à envoyer : aucune réclamation ni envoi ; les alertes déjà envoyées ne repartent pas', async () => {
    const m = monde({ alertes: [] });
    assert.equal(await diffuserAlertes(m.depot, m.outils, silence), 'rien');
    const n = monde();
    await diffuserAlertes(n.depot, n.outils, silence);
    assert.equal(await diffuserAlertes(n.depot, n.outils, silence), 'rien');
    assert.equal(n.courriers.length, 1);
  });

  it('une alerte plus vieille que ALERTE_ENVOI_JOURS ne part pas', async () => {
    const vieille = alerte(1, { creeLe: new Date(MAINTENANT.getTime() - (ALERTE_ENVOI_JOURS + 1) * 86_400_000) });
    const m = monde({ alertes: [vieille] });
    assert.equal(await diffuserAlertes(m.depot, m.outils, silence), 'rien');
    assert.equal(m.depuis[0]!.getTime(), MAINTENANT.getTime() - ALERTE_ENVOI_JOURS * 86_400_000);
  });

  it('refus sûr de Google (4xx) : l\'alerte redevient à envoyer, aucun nouvel appel dans la même diffusion', async () => {
    const m = monde();
    m.surEnvoi.f = async () => {
      throw new ErreurGmail(403, 'refus', 'forbidden');
    };
    assert.equal(await diffuserAlertes(m.depot, m.outils, silence), 'refuse');
    assert.equal(m.courriers.length, 1);
    assert.equal(m.table[0]!.envoyeeLe, null);
    assert.deepEqual(m.appels.slice(-2), ['envoyer', 'rendre']);
  });

  it('issue ambiguë (5xx, coupure, erreur inconnue) : l\'alerte reste réclamée, jamais renvoyée au passage suivant', async () => {
    for (const erreur of [new ErreurGmail(503, 'ambigu', 'envoi_ambigu'), new Error('inconnue')]) {
      const m = monde();
      m.surEnvoi.f = async () => {
        throw erreur;
      };
      assert.equal(await diffuserAlertes(m.depot, m.outils, silence), 'ambigu');
      assert.notEqual(m.table[0]!.envoyeeLe, null);
      assert.ok(!m.appels.includes('rendre'));
      m.surEnvoi.f = async () => {};
      assert.equal(await diffuserAlertes(m.depot, m.outils, silence), 'rien');
      assert.equal(m.courriers.length, 1, 'un seul appel d\'envoi au total');
    }
  });

  it('réclamation partielle : seule l\'alerte réclamée par cette exécution est envoyée, et seule elle est rendue sur un refus sûr', async () => {
    const m = monde({ alertes: [alerte(1), alerte(2, { type: 'disjoncteur_ouvert', flux: 'flux_1', detail: 'desaccord_ab 3/10 > 25 % sur 3 j' })] });
    const rendues: number[][] = [];
    m.depot.reclamer = async () => [2]; // l'alerte 1 est prise par une autre exécution (le passage et la veille diffusent en parallèle)
    m.depot.rendre = async (ids) => void rendues.push(ids);
    m.surEnvoi.f = async () => {
      throw new ErreurGmail(403, 'refus', 'forbidden');
    };
    assert.equal(await diffuserAlertes(m.depot, m.outils, silence), 'refuse');
    assert.equal(m.courriers[0]!.objet, '[SAV Brow.X] Disjoncteur ouvert automatiquement');
    assert.doesNotMatch(m.courriers[0]!.texte, /creneau 16h/);
    assert.deepEqual(rendues, [[2]]);
  });

  it('alerte déjà réclamée par une autre exécution : aucun envoi', async () => {
    const m = monde();
    m.depot.reclamer = async () => [];
    assert.equal(await diffuserAlertes(m.depot, m.outils, silence), 'rien');
    assert.deepEqual(m.courriers, []);
  });

  it('le journal d\'un refus ne cite jamais le message brut', async () => {
    const m = monde();
    m.surEnvoi.f = async () => {
      throw new ErreurGmail(400, 'texte libre de Google avec cliente@exemple.test', 'invalidArgument');
    };
    const journal: string[] = [];
    await diffuserAlertes(m.depot, m.outils, (l) => journal.push(l));
    assert.equal(journal.length, 1);
    assert.doesNotMatch(journal[0]!, /exemple|texte libre/);
  });
});

describe('composerAlertes', () => {
  it('envoi_en_attente : objet nommé, flux et détail (n° de ligne et code seulement)', () => {
    const { objet, texte } = composerAlertes([alerte(1, { type: 'envoi_en_attente', flux: 'flux_4', detail: 'ligne 42 T6 due le 2026-11-09' })]);
    assert.equal(objet, '[SAV Brow.X] Envoi en attente depuis plus d\'un jour ouvré');
    assert.match(texte, /Envoi en attente depuis plus d'un jour ouvré \(flux_4\) : ligne 42 T6 due le 2026-11-09/);
  });

  it('une alerte : objet nommé ; date de Paris ; flux ou « tous les flux » ; aucune adresse', () => {
    const { objet, texte } = composerAlertes([alerte(1, { type: 'disjoncteur_ouvert', flux: null, detail: 'echecs_classifieur 2 passages de suite (API ou JSON invalide)' })]);
    assert.equal(objet, '[SAV Brow.X] Disjoncteur ouvert automatiquement');
    assert.match(texte, /- 10\/11 16 h 20 : Disjoncteur ouvert automatiquement \(tous les flux\) : echecs_classifieur 2 passages/);
    assert.doesNotMatch(texte, /@/);
    assert.equal(dateParis(new Date('2026-07-01T10:05:00Z')), '01/07 12 h 05'); // heure d'été : l'UTC n'est jamais affiché
  });
});

describe('diffusion du récapitulatif : même porte, rien n\'est réclamé', () => {
  const recap = { objet: '[SAV Brow.X] Récapitulatif du 10/11', texte: 'Décisions : 3.\n' };

  it('coupé ou sans destinataire : aucun envoi', async () => {
    const a = monde({ actives: false });
    assert.equal(await diffuserRecapitulatif(a.depot, a.outils, recap, silence), 'coupe');
    const b = monde({ destinataires: [] });
    assert.equal(await diffuserRecapitulatif(b.depot, b.outils, recap, silence), 'sans_destinataire');
    assert.deepEqual([...a.courriers, ...b.courriers], []);
  });

  it('ouvert : un courrier vers la liste, sans réclamer d\'alerte', async () => {
    const m = monde();
    assert.equal(await diffuserRecapitulatif(m.depot, m.outils, recap, silence), 'envoye');
    assert.deepEqual(m.appels, ['reglages', 'envoyer']);
    assert.deepEqual(m.courriers[0], { ...recap, destinataires: DESTINATAIRES });
  });
});

describe('branchement réel : aucun jeton Gmail tant que l\'envoi est coupé', () => {
  // diffusionReelle lit l'horloge réelle : une alerte datée de MAINTENANT (fixe) dépasse ALERTE_ENVOI_JOURS deux jours plus tard.
  const recente = (): AlerteLue[] => [alerte(1, { creeLe: new Date() })];
  const ACCES = { boite: 'sav@boite.test', refreshToken: 'rt', clientId: 'id', clientSecret: 'secret' };

  async function avecFetch<T>(reponses: Array<Response | Error>, f: (appels: { url: string; corps: string }[]) => Promise<T>): Promise<T> {
    const d = globalThis.fetch;
    const appels: { url: string; corps: string }[] = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      appels.push({ url: String(url), corps: String(init?.body ?? '') });
      const r = reponses[Math.min(appels.length - 1, reponses.length - 1)]!;
      if (r instanceof Error) throw r;
      return r.clone();
    }) as typeof fetch;
    try {
      return await f(appels);
    } finally {
      globalThis.fetch = d;
    }
  }
  const json = (corps: unknown, statut = 200): Response => new Response(JSON.stringify(corps), { status: statut });

  it('coupé : zéro appel réseau (ni jeton ni envoi) ; ouvert : jeton puis POST messages/send sans fil', async () => {
    await avecFetch([json({ access_token: 'jeton' }), json({ id: 'g1' })], async (appels) => {
      const reel = diffusionReelle(null as unknown as Db, ACCES);
      const m = monde({ actives: false });
      assert.equal(await diffuserAlertes(m.depot, reel.outils, silence), 'coupe');
      assert.equal(appels.length, 0);
      const o = monde({ alertes: recente() });
      assert.equal(await diffuserAlertes(o.depot, reel.outils, silence), 'envoye');
      assert.equal(appels.length, 2);
      assert.match(appels[0]!.url, /oauth2\.googleapis\.com\/token$/);
      assert.equal(appels[1]!.url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
      assert.deepEqual(Object.keys(JSON.parse(appels[1]!.corps) as object), ['raw']);
    });
  });

  it('accès Gmail absents ou jeton refusé : refus sûr (rien n\'est parti), l\'alerte reste à envoyer', async () => {
    const m = monde({ alertes: recente() });
    const sans = diffusionReelle(null as unknown as Db, null);
    assert.equal(await diffuserAlertes(m.depot, sans.outils, silence), 'refuse');
    assert.equal(m.table[0]!.envoyeeLe, null);
    await avecFetch([json({ error: 'invalid_grant' }, 400)], async (appels) => {
      const n = monde({ alertes: recente() });
      assert.equal(await diffuserAlertes(n.depot, diffusionReelle(null as unknown as Db, ACCES).outils, silence), 'refuse');
      assert.equal(n.table[0]!.envoyeeLe, null);
      assert.equal(appels.length, 1); // le jeton seul : aucun POST d'envoi
    });
  });

  it('accesDiffusion : null si une variable manque ou est au modèle', () => {
    const env = { SAV_MAILBOX: 'sav@boite.test', GOOGLE_REFRESH_TOKEN: 'a', GOOGLE_CLIENT_ID: 'b', GOOGLE_CLIENT_SECRET: 'c' };
    assert.deepEqual(accesDiffusion(env), { boite: 'sav@boite.test', refreshToken: 'a', clientId: 'b', clientSecret: 'c' });
    assert.equal(accesDiffusion({ ...env, GOOGLE_CLIENT_ID: '' }), null);
    assert.equal(accesDiffusion({ ...env, GOOGLE_REFRESH_TOKEN: 'REMPLACER_PAR_LE_JETON' }), null);
    assert.equal(accesDiffusion({}), null);
  });
});
