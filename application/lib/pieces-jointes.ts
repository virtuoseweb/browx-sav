// Pièces jointes des e-mails (lot B) : règles pures de la route de lecture (app/api/piece/route.ts, lib/route-piece.ts) et du rendu de la liste
// (components/pieces-jointes.tsx). Aucun import de la base ni de Next : testé par node --test (lib/pieces-jointes.spec.ts).
//
// Le contenu d'une pièce est une donnée non fiable, écrite par un tiers : il se sert, il ne s'interprète jamais. Seuls les types de la liste
// fermée TYPES_EN_LIGNE (images raster et PDF) s'affichent dans le navigateur ; tout le reste est téléchargé (jamais de HTML ni de SVG en ligne).
// L'application ne transmet aucune pièce à l'IA : ni son contenu ni son nom (rien dans lib/agent-sav.ts ne la lit, voir le spec). Seul le passage lit
// les pièces demandées par un flux (core/lecture-pieces.ts, en mémoire).
import { createHash } from 'node:crypto';

export const PIECE_MAX_OCTETS = 25 * 1024 * 1024;
export const TYPES_EN_LIGNE = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'] as const;
export type TypeEnLigne = (typeof TYPES_EN_LIGNE)[number];

const typeSeul = (type: string): string => type.toLowerCase().split(';')[0]!.trim();
export const peutEtreEnLigne = (type: string): type is TypeEnLigne => (TYPES_EN_LIGNE as readonly string[]).includes(typeSeul(type));

function commence(o: Uint8Array, debut: number[]): boolean {
  return o.length >= debut.length && debut.every((b, i) => o[i] === b);
}
// Début attendu du contenu : un type annoncé par l'expéditeur ne suffit pas, le contenu doit l'être aussi (sinon : téléchargement).
const SIGNATURES: Record<TypeEnLigne, (o: Uint8Array) => boolean> = {
  'image/png': (o) => commence(o, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  'image/jpeg': (o) => commence(o, [0xff, 0xd8, 0xff]),
  'image/gif': (o) => commence(o, [0x47, 0x49, 0x46, 0x38]),
  'image/webp': (o) => commence(o, [0x52, 0x49, 0x46, 0x46]) && o.length >= 12 && String.fromCharCode(o[8]!, o[9]!, o[10]!, o[11]!) === 'WEBP',
  'application/pdf': (o) => commence(o, [0x25, 0x50, 0x44, 0x46, 0x2d]),
};

// Affichage en ligne : type de la liste fermée ET signature du contenu conforme.
export function afficheEnLigne(type: string, octets: Uint8Array): boolean {
  const t = typeSeul(type);
  return peutEtreEnLigne(t) && SIGNATURES[t](octets);
}

// Nom pour un en-tête : sans retour de ligne, guillemet, antislash, séparateur de chemin ni caractère de contrôle ou de format ; borné ; jamais vide.
export function nomPourEnTete(nom: string): string {
  const net = nom.toWellFormed().replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}"\\/]/gu, '_').trim();
  return Array.from(net === '' ? 'piece-jointe' : net).slice(0, 150).join('');
}

// RFC 6266 : un nom ASCII de repli (`filename`) et le nom complet en UTF-8 encodé (`filename*`, RFC 5987).
export function disposition(nom: string, enLigne: boolean): string {
  const n = nomPourEnTete(nom);
  const ascii = n.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/[%;]/g, '_');
  const etoile = encodeURIComponent(n).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${enLigne ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${etoile}`;
}

// Tout est sous `sandbox`, sauf un PDF servi en ligne : le lecteur de Chromium ne s'ouvre pas dans un document sous sandbox (à vérifier dans
// Chrome, voir le retour du lot). Le PDF garde alors une politique fermée (rien à charger, pas d'encadrement) ; son contenu est vérifié
// (signature) et le type verrouillé (nosniff).
function csp(enLigne: boolean, type: string): string {
  return enLigne && typeSeul(type) === 'application/pdf' ? "default-src 'none'; frame-ancestors 'none'" : 'sandbox';
}

// En-têtes d'une pièce servie. `telecharger` force le téléchargement même pour un type affichable.
export function enTetesPiece(d: { nom: string; type: string; octets: Uint8Array; telecharger: boolean }): { enLigne: boolean; enTetes: Record<string, string> } {
  const enLigne = !d.telecharger && afficheEnLigne(d.type, d.octets);
  return {
    enLigne,
    enTetes: {
      'content-type': enLigne ? typeSeul(d.type) : 'application/octet-stream',
      'content-disposition': disposition(d.nom, enLigne),
      'content-length': String(d.octets.byteLength),
      'x-content-type-options': 'nosniff',
      'content-security-policy': csp(enLigne, d.type),
      'cache-control': 'private, no-store',
      'cross-origin-resource-policy': 'same-origin',
      'referrer-policy': 'no-referrer',
    },
  };
}

// Taille lisible en français : « 850 o », « 12 Ko », « 1,4 Mo » (espace insécable, virgule décimale).
export function tailleLisible(octets: number | null): string | null {
  if (octets === null || !Number.isFinite(octets) || octets < 0) return null;
  const NBSP = ' ';
  if (octets < 1000) return `${octets}${NBSP}o`;
  const arrondi = (v: number) => (v < 10 ? Math.round(v * 10) / 10 : Math.round(v));
  const unites: [number, string][] = [[1e9, 'Go'], [1e6, 'Mo'], [1e3, 'Ko']];
  for (const [seuil, nom] of unites) {
    if (octets >= seuil) return `${String(arrondi(octets / seuil)).replace('.', ',')}${NBSP}${nom}`;
  }
  return `${octets}${NBSP}o`;
}

export type GenreIcone = 'image' | 'pdf' | 'document' | 'tableur' | 'archive' | 'email' | 'fichier';

export function genreIcone(type: string, nom: string): GenreIcone {
  const t = type.toLowerCase();
  const ext = /\.([a-z0-9]{1,8})$/i.exec(nom)?.[1]?.toLowerCase() ?? '';
  if (t === 'message/rfc822' || ext === 'eml') return 'email';
  if (t.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'bmp', 'svg'].includes(ext)) return 'image';
  if (t === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (/spreadsheet|excel|csv/.test(t) || ['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'tableur';
  if (/zip|compressed|tar|rar|7z/.test(t) || ['zip', 'rar', '7z', 'gz', 'tar'].includes(ext)) return 'archive';
  if (t.startsWith('text/') || /word|document|rtf/.test(t) || ['doc', 'docx', 'odt', 'txt', 'rtf'].includes(ext)) return 'document';
  return 'fichier';
}

// Empreinte d'un identifiant Gmail : la même que store/reglages.ts (empreinteFil, sha256 tronqué) ; le spec vérifie l'égalité. Aucun identifiant
// Gmail brut n'est dans la page (convention de la page de l'équipe) : la route retrouve le fil parmi ceux du dossier, puis le message dans le fil.
export const empreinteId = (id: string): string => createHash('sha256').update(id).digest('hex').slice(0, 16);
export const valeurEmpreinte = (id: string): string => `e:${empreinteId(id)}`;

export const hrefPiece = (d: { dossierId: number; filId: string; messageId: string; cle: string }): string =>
  `/api/piece?${new URLSearchParams({ dossier: String(d.dossierId), fil: valeurEmpreinte(d.filId), message: valeurEmpreinte(d.messageId), partie: d.cle }).toString()}`;
