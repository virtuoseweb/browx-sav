// LANGUE-CLIENTE-1230 (Simon, 2026-12-30 : « Oui, prépare ») : la réponse automatique, écrite et contrôlée en français, traduite dans la langue de la cliente juste avant l'envoi
// (jobs/actions.ts executerUn, réglage `envoi_langue_cliente`, coupé par défaut). Personne ne relit : au moindre doute (langue mal lue, texte déjà français, traduction refusée par
// une garde, IA en panne) la réponse part en français, comme avant. Fonctions pures.
import { createHash } from 'node:crypto';
import { plier, stripQuoted } from './anonymize.ts';

// Langues comprises par le service hors du français (docs/decisions-delegation.md D11). Toute autre : en français.
export const LANGUES_ENVOI = ['en', 'es', 'it', 'de'] as const;
const MOTS_MIN = 3; // « Ok gracias » : trop court pour en être sûr

// Mots courants PROPRES à chaque langue. La détection du français de la voie C (core/redaction.ts francais) ne suffit pas ici : « la », « de », « que », « un », « si » sont aussi
// espagnols ou italiens, et un texte espagnol y passait pour du français. Un mot commun à deux de ces langues n'est dans aucune liste.
const PROPRES: Readonly<Record<string, ReadonlySet<string>>> = {
  fr: new Set(`les des du une et est je vous nous pour pas qui mon mes votre vos notre avec sur dans au aux cette elle merci bonjour bonsoir sont avez suis plus tres aussi depuis quand comment
    pourquoi deja etre fait commande colis recu mais ou serait voudrais j ai sera cordialement`.split(/\s+/)),
  en: new Set(`the and is my you i to for not have of it hello hi dear order thank thanks please with when this was are been would your we our received can could how what if from be has will`.split(/\s+/)),
  es: new Set(`el los las y es por para con mi mis su sus hola buenos buenas dias tardes gracias pedido lo esta estoy quiero quisiera muy cuando como pero del he ha he hay saludos ustedes usted
    puedo pueden paquete recibido no nuestro nuestra nuestros nuestras una equipo`.split(/\s+/)),
  it: new Set(`il di che non per una mio mia ciao buongiorno buonasera salve grazie ordine sono ho vorrei quando con gli della del dei nel anche pacco ricevuto posso potete cordiali saluti suo sua
    nostro nostra e questo`.split(/\s+/)),
  de: new Set(`der die das und ist ich nicht mein meine sie wir fur mit auf eine einen ein hallo guten tag danke bestellung habe wie wann bitte zu von es noch aber wurde ihre ihr unser unsere kann
    vielen dank paket erhalten`.split(/\s+/)),
};
const compter = (mots: readonly string[], langue: string): number => mots.filter((m) => PROPRES[langue]?.has(m) === true).length;
export function estDansLaLangue(texte: string, langue: string): boolean {
  const mots = plier(texte.replace(/https?:\/\/\S+|\S+@\S+/g, ' ')).match(/\p{L}+/gu) ?? [];
  return compter(mots, langue) > compter(mots, 'fr');
}

// Deux signes concordants : la langue lue par le classifieur (`decisions.langue`) ET les mots du message. Un message français qui porte un mot, un lien ou un nom de produit étranger
// a déjà été lu « en » ou « es » par A ou B (docs/decisions-delegation.md, ouverture `langue`).
export function langueDeReponse(lue: string | null | undefined, texte: string): string | null {
  if (lue == null || !(LANGUES_ENVOI as readonly string[]).includes(lue)) return null;
  const ecrit = stripQuoted(texte).trim();
  return (ecrit.match(/\p{L}{2,}/gu) ?? []).length >= MOTS_MIN && estDansLaLangue(ecrit, lue) ? lue : null;
}

// Vocabulaire imposé au traducteur : essai du 2026-12-30 sur 15 vraies réponses, aucun sens faux, mais « point relais » rendu par « punto relay ».
export const MOTS_IMPOSES: Readonly<Record<string, string>> = {
  es: 'Vouvoiement : usted. Mots à employer : point relais = punto de recogida ; colis = paquete ; attestation sur l’honneur = declaración jurada.',
  en: 'Mots à employer : point relais = pick-up point ; colis = parcel ; attestation sur l’honneur = signed declaration.',
  it: 'Vouvoiement : Lei. Mots à employer : point relais = punto di ritiro ; colis = pacco ; attestation sur l’honneur = autodichiarazione.',
  de: 'Vouvoiement : Sie. Mots à employer : point relais = Paketshop ; colis = Paket ; attestation sur l’honneur = eidesstattliche Erklärung.',
};

// Le prénom de la salutation est retiré avant l'appel et remis tel quel après : ni traduit (« Marie », « Mary »), ni montré à l'IA.
const SALUEE = /^Bonjour ([^\n,{}]{1,60}),/;
export function avantTraduction(corps: string): { source: string; prenom: string | null } {
  const prenom = SALUEE.exec(corps)?.[1] ?? null;
  return prenom === null ? { source: corps, prenom } : { source: corps.replace(SALUEE, 'Bonjour {prenom},'), prenom };
}
export const apresTraduction = (texte: string, prenom: string | null): string => (prenom === null ? texte : texte.replaceAll('{prenom}', () => prenom));

// En plus des chiffres, des liens et des variables (core/traduction.ts controlerTraduction) : la marque, les gammes et les codes en capitales sont recopiés, et le texte est bien
// dans la langue demandée.
export type RegleEnvoiTraduit = 'noms' | 'autre_langue';
const NOMS = /Brow\.?X|PURE K|StainMe|\b[A-Z][A-Z0-9]{3,}\b/g;
const tri = (t: string): string => (t.match(NOMS) ?? []).sort().join('\u0000');
export function controlerEnvoiTraduit(source: string, traduction: string, langue: string): RegleEnvoiTraduit[] {
  const r: RegleEnvoiTraduit[] = [];
  if (tri(source) !== tri(traduction)) r.push('noms');
  if (!estDansLaLangue(traduction, langue)) r.push('autre_langue');
  return r;
}

// Clé du français gardé d'une réponse traduite (table `traductions`), par Message-ID : choisi par nous avant l'appel et rendu tel quel par Gmail, quand le texte peut revenir replié.
export const cleEnvoiTraduit = (messageId: string): string => `message:${createHash('sha256').update(`envoi\n${messageId.trim()}`).digest('hex').slice(0, 40)}:fr`;
