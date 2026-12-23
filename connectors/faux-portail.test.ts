// Faux portail MyFuturLog partagé par les tests du connecteur et du job (aucun test ici, modèle jobs/parcours/harnais.test.ts) : réponses de forme
// relevée en session, cookie de session exigé, expiration simulée. Données fictives ; les sentinelles ne doivent jamais sortir du connecteur.
import type { ConfigPortail } from './futurlog-portail.ts';

// Chaînes sentinelles : aucune ne doit sortir du connecteur. Le corps d'un message public (Body, « CORPS-SENTINELLE ») en sort depuis FIL-FUTURLOG-1218,
// dans `echanges` seulement (vérifié à part).
export const SENTINELLES = ['SUJET-SENTINELLE', 'DESCRIPTION-SENTINELLE', 'cliente.sentinelle@exemple.test', 'MotDePasseSentinelle', 'NomSentinelle'];

export function elementPortail(id: number, o: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    Id: id, Subject: 'SUJET-SENTINELLE', Description: 'DESCRIPTION-SENTINELLE', Status: 'open', Priority: null,
    CreatedAt: '2026-11-20T09:00:00Z', UpdatedAt: '2026-11-21T10:00:00Z',
    LinkedReferences: [{ Id: 1, Label: '15400', Type: 'order' }],
    SupportRequestMessages: { SupportRequestMessages: null, TotalRequestMessages: 2, OlderMessagesCursor: null }, ...o,
  };
}
export function messagePortail(id: number, le: string, futurlog: boolean, o: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    Id: id, Body: 'CORPS-SENTINELLE', CreatedAt: le, Public: true, Attachments: [{ FileName: 'NomSentinelle.pdf', ContentUrl: null, ContentBase64: null }],
    // Forme relevée le 2026-11-23 : IsLogisticProvider faux pour tous ; agent Futurlog = IsSuperAdmin et IsExtendedOperationsUser vrais ; IsAdmin vrai des deux côtés.
    User: {
      Id: 9, IsLogisticProvider: false, IsSuperAdmin: futurlog, IsExtendedOperationsUser: futurlog, IsAdmin: true,
      Email: 'cliente.sentinelle@exemple.test', Name: 'NomSentinelle', Password: 'MotDePasseSentinelle',
    }, ...o,
  };
}

export interface FauxPortail {
  fetch: typeof fetch;
  appels: { chemin: string; methode: string; corps: unknown; entetes: Record<string, string> }[];
}
// `liste` : tous les éléments ; `totalAnnonce` : TotalRequests rendu (faux, comme au portail réel) ; `details` : élément de détail par Id ; `connexion` et `apres` : réponses forcées.
export function fauxPortail(o: {
  liste?: Record<string, unknown>[]; totalAnnonce?: number; details?: Record<number, Record<string, unknown>>; connexion?: () => Response; expireApres?: number; reponse?: (chemin: string, corps: unknown, url: URL) => Response | null;
  marchands?: Record<string, unknown>[]; // GET /api/Merchant/GetAll?isTest=false (tableau nu, forme relevée le 2026-11-23)
  anciens?: Record<string, { SupportRequestMessages: Record<string, unknown>[]; OlderMessagesCursor: string | null }>; // GET GetOlderMessages, par curseur
} = {}): FauxPortail {
  const appels: FauxPortail['appels'] = [];
  let lectures = 0;
  const f = async (entree: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(entree));
    const entetes = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
    const corps = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    appels.push({ chemin: url.pathname + url.search, methode: init?.method ?? 'GET', corps, entetes });
    const force = o.reponse?.(url.pathname, corps, url);
    if (force) return force;
    if (url.pathname === '/api/User/LogIn') {
      if (o.connexion) return o.connexion();
      return new Response(JSON.stringify({ Data: true, Error: null }), { status: 200, headers: [['Set-Cookie', 'session=abc123; Path=/; HttpOnly'], ['Set-Cookie', 'autre=xyz; Secure']] });
    }
    if (entetes.Cookie !== 'session=abc123; autre=xyz') return new Response('', { status: 401 });
    lectures++;
    if (o.expireApres !== undefined && lectures > o.expireApres) return new Response('', { status: 302, headers: { Location: '/login' } });
    if (url.pathname === '/api/Merchant/GetAll') {
      if (url.searchParams.get('isTest') !== 'false' || (init?.method ?? 'GET') !== 'GET') return new Response('', { status: 400 });
      return Response.json(o.marchands ?? []);
    }
    // Une lecture de tickets sans marchand est refusée, comme une session sans en-tête MerchantId.
    if (!/^\d+$/.test(entetes.MerchantId ?? '')) return new Response('', { status: 400 });
    if (url.pathname === '/api/SupportRequest/GetAllSupportRequests') {
      const tous = o.liste ?? [];
      const page = (corps as { Page: number; Limit: number }).Page;
      const lim = (corps as { Limit: number }).Limit;
      return Response.json({ Data: { SupportRequests: tous.slice((page - 1) * lim, page * lim), TotalRequests: o.totalAnnonce ?? tous.length, TotalRequestsOpen: 0, TotalRequestsPending: 0, TotalRequestsHold: 0, TotalRequestsClosed: 0 }, Error: null, ErrorParams: [] });
    }
    if (url.pathname === '/api/SupportRequest/GetById') {
      const id = Number(url.searchParams.get('supportRequestId'));
      const d = o.details?.[id] ?? (o.liste ?? []).find((x) => x.Id === id);
      return d === undefined ? Response.json({ Data: null, Error: { Code: 'E_NOT_FOUND' } }) : Response.json({ Data: d, Error: null, ErrorParams: [] });
    }
    if (url.pathname === '/api/SupportRequest/GetOlderMessages') {
      const a = o.anciens?.[url.searchParams.get('cursor') ?? ''];
      return a === undefined ? Response.json({ Data: null, Error: { Code: 'E_NOT_FOUND' } }) : Response.json({ Data: a, Error: null, ErrorParams: [] });
    }
    return new Response('', { status: 404 });
  };
  return { fetch: f as typeof fetch, appels };
}

export const configDe = (f: typeof fetch): ConfigPortail => ({ baseUrl: 'https://portail.exemple.test', login: 'equipe@exemple.test', motDePasse: 'MotDePasseSentinelle', marchandId: '4242', fetch: f, pause: async () => {} });
