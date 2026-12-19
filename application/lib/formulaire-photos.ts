// Route publique POST /api/formulaire : le formulaire de contact de la boutique, quand la cliente joint des photos (choix de Brow.X du 2026-12-19 :
// les photos arrivent dans l'e-mail reçu par la boîte SAV, rien n'est gardé ailleurs). Le thème (section contact-form) envoie les champs du formulaire
// et les photos, déjà réduites ; cette route les relit, puis DÉPOSE le message dans la boîte SAV (connectors/gmail-formulaire.ts) au format de
// l'e-mail de Shopify. Sans photo, le thème garde l'envoi natif de Shopify : cette route ne sert pas.
//
// Route sans session (la cliente n'a pas de compte) : gardes avant tout appel. Origine de la boutique seulement (CORS et en-tête Origin), champ piège
// rempli par un robot (réponse « ok » sans rien déposer), taille de la requête, nombre et signature des photos, champs bornés, adresse de la cliente,
// et au plus DEPOTS_PAR_HEURE messages déposés par heure (compte lu dans la boîte). Rien n'est journalisé ni gardé : ni texte, ni photo, ni adresse.
import { CHAMPS_MAX, PHOTOS_MAX, PHOTOS_OCTETS_MAX, PHOTO_OCTETS_MAX, construireMimeFormulaire, typePhoto } from '../../connectors/gmail-formulaire.ts';
import type { Photo } from '../../connectors/gmail-formulaire.ts';

export const DEPOTS_PAR_HEURE = 60;
export const REQUETE_OCTETS_MAX = PHOTOS_OCTETS_MAX + 200 * 1024; // photos + champs, sous les 4,5 Mo d'une requête Vercel
export const CHAMP_PIEGE = 'site_web'; // invisible pour une personne (thème : caché, hors tabulation)

// Origines admises : la boutique (domaine et www), son domaine Shopify et ses aperçus de thème.
export const ORIGINES = [
  /^https:\/\/(www\.)?browxprofessionnel\.com$/,
  /^https:\/\/08c87b-80\.myshopify\.com$/,
  /^https:\/\/[a-z0-9-]+\.shopifypreview\.com$/,
] as const;
export const origineAdmise = (o: string | null): o is string => o !== null && ORIGINES.some((re) => re.test(o));

export interface DependancesFormulaire {
  cle: Buffer | null; // clé de signature (connectors/formulaire-signature.ts cleFormulaire) ; null : route non configurée
  boite: string | null; // boîte SAV ; null : non configurée
  deposesRecemment(): Promise<number>;
  deposer(mime: string): Promise<void>;
  maintenant?: () => Date;
}

const ENTETES = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const cors = (origine: string): Record<string, string> => ({
  'access-control-allow-origin': origine,
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '600',
  vary: 'Origin',
});
const repondre = (etat: string, status: number, origine: string | null): Response =>
  Response.json({ etat }, { status, headers: { ...ENTETES, ...(origineAdmise(origine) ? cors(origine) : {}) } });

export function creerOptions(): (req: Request) => Response {
  return (req) => {
    const origine = req.headers.get('origin');
    return origineAdmise(origine) ? new Response(null, { status: 204, headers: { ...ENTETES, ...cors(origine) } }) : new Response(null, { status: 403, headers: ENTETES });
  };
}

const EMAIL = /^(e-?mail|email|correo( electronico)?|posta elettronica|indirizzo email|e-mail-adresse)$/i;
const NOM = /^(nom|name|nombre|nome|naam)$/i;
const plierLibelle = (l: string): string => l.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

// Champs envoyés par le thème : un tableau JSON de paires [libellé, valeur] (les noms `contact[…]` du formulaire natif, dans leur ordre).
export function lireChamps(brut: unknown): Array<[string, string]> | null {
  if (typeof brut !== 'string' || brut.length > 60_000) return null;
  let v: unknown;
  try {
    v = JSON.parse(brut);
  } catch {
    return null;
  }
  if (!Array.isArray(v) || v.length === 0 || v.length > CHAMPS_MAX) return null;
  const champs: Array<[string, string]> = [];
  for (const p of v) {
    if (!Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'string' || typeof p[1] !== 'string') return null;
    champs.push([p[0], p[1]]);
  }
  return champs;
}

export function creerPost(d: DependancesFormulaire): (req: Request) => Promise<Response> {
  return async (req) => {
    const origine = req.headers.get('origin');
    if (!origineAdmise(origine)) return repondre('origine', 403, null);
    if (d.cle === null || d.boite === null) return repondre('indisponible', 503, origine);
    const taille = Number(req.headers.get('content-length') ?? 'NaN');
    if (!Number.isFinite(taille) || taille > REQUETE_OCTETS_MAX) return repondre('trop_lourd', 413, origine);
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return repondre('requete_invalide', 400, origine);
    }
    // Champ piège rempli : un robot. Réponse ordinaire, rien n'est déposé.
    const piege = form.get(CHAMP_PIEGE);
    if (typeof piege === 'string' && piege.trim() !== '') return repondre('ok', 200, origine);
    const champs = lireChamps(form.get('champs'));
    if (champs === null) return repondre('requete_invalide', 400, origine);
    const fichiers = form.getAll('photos').filter((f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f);
    if (fichiers.length === 0 || fichiers.length > PHOTOS_MAX) return repondre('photos_nombre', 400, origine);
    if (fichiers.some((f) => f.size > PHOTO_OCTETS_MAX) || fichiers.reduce((n, f) => n + f.size, 0) > PHOTOS_OCTETS_MAX) return repondre('trop_lourd', 413, origine);
    const photos: Photo[] = [];
    for (const f of fichiers) {
      const octets = new Uint8Array(await f.arrayBuffer());
      const type = typePhoto(octets);
      if (type === null) return repondre('photo_format', 415, origine);
      photos.push({ octets, type });
    }
    const email = champs.find(([l]) => EMAIL.test(plierLibelle(l)))?.[1].trim() ?? '';
    const nom = champs.find(([l]) => NOM.test(plierLibelle(l)))?.[1].trim() || null;
    let mime: string;
    try {
      ({ mime } = construireMimeFormulaire(d.cle, d.boite, { champs, email, nom, photos, recuLe: (d.maintenant ?? (() => new Date()))() }));
    } catch (e) {
      const code = (e as { code?: unknown })?.code;
      return repondre(typeof code === 'string' ? code : 'requete_invalide', 400, origine);
    }
    try {
      if ((await d.deposesRecemment()) >= DEPOTS_PAR_HEURE) return repondre('trop_de_messages', 429, origine);
      await d.deposer(mime);
    } catch {
      return repondre('indisponible', 502, origine);
    }
    return repondre('ok', 200, origine);
  };
}
