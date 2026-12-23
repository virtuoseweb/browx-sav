// Fiche de validation d'une réclamation Futurlog (migration 0038, docs/flux-erreur-produit.md, docs/flux-livre-non-recu.md) dans la page d'une
// demande. Composant pur, rendu par ses tests sans la page (« server-only ») : les actions (commandes-validation.ts) et les données viennent de la page.
// Ouverte seulement quand le service a rattaché les photos ou pièces demandées (store/validations.ts ficheDeDecision) ; elle montre les pièces de la
// cliente (au plus 3 retenues, chacune « Ouvrir » par /api/piece ; une pièce écartée l'est avec sa raison, jamais cachée), les champs de la
// réclamation et, une fois validée, son sort (en attente, envoyée avec son n°, à vérifier, refusée). Aucun identifiant Gmail : des empreintes.
// Ne pas valider est un refus humain : rien ne part.
import { BoutonAction } from './conversation-client.tsx';
import { NomPiece } from './pieces-jointes.tsx';
import { tailleLisible } from '../lib/pieces-jointes.ts';
import type { MessageProposee, PieceProposee, RaisonPiece } from '../lib/validation-dossier.ts';
import { RECLAMATION_EQUIPE, STATUT_TICKET_EQUIPE } from '../lib/vocabulaire-equipe.ts';
import { AUTEUR_SERVICE } from '../../store/validations.ts';
import type { ValidationDuDossier } from '../../store/validations.ts';

type Action = (donnees: FormData) => void | Promise<void>;
type Code = 'F2' | 'F3';

// Lien « Ouvrir » d'une pièce proposée : la même route que la conversation (lib/pieces-jointes.ts hrefPiece), avec les empreintes déjà calculées.
export function hrefPieceProposee(dossierId: number, fil: string, valeur: string): string {
  const i = valeur.indexOf('/');
  return `/api/piece?${new URLSearchParams({ dossier: String(dossierId), fil, message: valeur.slice(0, i), partie: valeur.slice(i + 1) }).toString()}`;
}

export const FICHE = {
  titre: 'Réclamation Futurlog à valider',
  intro: {
    F2: 'Erreur de préparation : la cliente a envoyé ses photos. Vérifiez-les, retenez au plus 3 pièces et complétez la réclamation.',
    F3: 'Livré non reçu : la cliente a envoyé ses pièces. Vérifiez-les, retenez au plus 3 pièces et complétez la réclamation.',
  },
  commande: (n: string) => `Commande ${n}`,
  pieces: 'Pièces jointes à la réclamation (3 au plus)',
  aucunePiece: 'La cliente n’a envoyé aucune pièce lisible : la réclamation ne peut pas être validée.',
  gmailIllisible: 'Les messages de la cliente ne sont pas lisibles pour le moment : rechargez la page.',
  ouvrir: 'Ouvrir',
  raison: {
    piece_type_refuse: 'Format non accepté par Futurlog (jpg, png ou pdf seulement)',
    piece_trop_lourde: 'Plus de 5 Mo : non accepté par Futurlog',
    piece_illisible: 'Pièce illisible',
  } satisfies Record<RaisonPiece, string>,
  cite: 'Message de la cliente repris dans la réclamation',
  messageDu: (le: string) => `Son message du ${le}`,
  champs: {
    sku: 'Référence du produit (SKU)',
    quantite: 'Quantité concernée',
    produit_et_quantite_commandes: 'Produit et quantité commandés',
    produit_et_quantite_recus: 'Produit et quantité reçus',
    date_livraison: 'Date de livraison indiquée',
    signature_livraison: 'Livraison avec ou sans signature',
  } as Record<string, string>,
  signatures: ['avec signature', 'sans signature'],
  confirme: 'Je confirme : les pièces et les informations sont justes',
  valider: 'Valider la réclamation',
  envoiCoupe: 'L’envoi automatique est coupé pour ce type de demande : la validation est gardée, la réclamation ne part pas tant qu’il reste coupé.',
  envoiOuvert: 'Une fois validée, le service relit tout et envoie la réclamation, puis la réponse type à la cliente.',
  // F3 seul (core/route.ts, rupture 9) : aucun e-mail à la cliente à l'envoi de la réclamation (revue de l'intégration, 2026-11-21).
  envoiOuvertF3: 'Une fois validée, le service relit tout et envoie la réclamation à Futurlog. Aucun e-mail ne part à la cliente : quand Futurlog a répondu, c’est à vous de lui écrire.',
  indisponible: 'Validation indisponible : le service ne peut pas être lancé depuis l’application pour le moment.',
  priseEnMain: 'Vous vous occupez de cette demande : rendez-la au service pour valider la réclamation.',
  refusHumain: 'Ne pas valider ne fait rien partir : la demande reste à vous.',
  validee: (nom: string, par: string, le: string) => `Réclamation (${nom}) ${par === AUTEUR_SERVICE ? 'ouverte par le service après lecture des documents' : `validée par ${par}`}, ${le}`,
  enAttente: 'En attente du service',
  gardee: 'Gardée : l’envoi est coupé pour ce type de demande',
  annulee: 'Validation annulée',
  numero: (n: string) => `n° ${n}`,
  relancer: 'Relancer',
  annuler: 'Annuler la validation',
} as const;

// Retours de `?validation=` : liste fermée ; un code inconnu dit seulement que la validation n'a pas abouti.
export const RETOUR_VALIDATION: Readonly<Record<string, { texte: string; erreur: boolean }>> = {
  lancee: { texte: 'Réclamation validée : le service la relit et l’envoie dans quelques minutes si l’envoi est ouvert.', erreur: false },
  lancement_ambigu: { texte: 'Réclamation validée, mais le lancement du service n’a pas répondu à temps : réessayez avec « Relancer ».', erreur: true },
  lancement_refuse: { texte: 'Réclamation validée, mais le service n’a pas pu être lancé : réessayez avec « Relancer ».', erreur: true },
  jeton_absent: { texte: FICHE.indisponible, erreur: true },
  annulee: { texte: 'Validation annulée : rien n’est parti.', erreur: false },
  annulation_impossible: { texte: 'Annulation impossible : la réclamation est déjà partie ou en cours.', erreur: true },
  rien_a_relancer: { texte: 'Rien à relancer : aucune validation en attente.', erreur: true },
  fil_pris_en_main: { texte: FICHE.priseEnMain, erreur: true },
  fil_humain: { texte: 'L’équipe a répondu dans Gmail : la réclamation n’est pas validée ici.', erreur: true },
  fiche_inconnue: { texte: 'Cette demande n’attend plus de validation.', erreur: true },
  validation_perimee: { texte: 'La cliente a écrit entre-temps : relisez son message avant de valider.', erreur: true },
  saisie_invalide: { texte: 'Une information est vide ou mal écrite : vérifiez le champ signalé.', erreur: true },
  message_cite_absent: { texte: 'Choisissez le message de la cliente repris dans la réclamation.', erreur: true },
  aucune_piece: { texte: 'Retenez au moins une pièce.', erreur: true },
  trop_de_pieces: { texte: 'Futurlog accepte 3 pièces au plus.', erreur: true },
  piece_en_double: { texte: 'Une pièce est retenue deux fois.', erreur: true },
  piece_introuvable: { texte: 'Une pièce n’existe plus dans la conversation : rechargez la page.', erreur: true },
  piece_type_refuse: { texte: 'Une pièce n’est ni jpg, ni png, ni pdf : Futurlog la refuserait.', erreur: true },
  piece_trop_lourde: { texte: 'Une pièce dépasse 5 Mo : Futurlog la refuserait.', erreur: true },
  piece_illisible: { texte: 'Une pièce n’a pas pu être lue : réessayez dans un instant.', erreur: true },
  deja_validee: { texte: 'Cette réclamation est déjà validée.', erreur: true },
  autre_validation: { texte: 'Une autre réclamation est déjà validée pour cette demande.', erreur: true },
  ticket_existant: { texte: 'Une réclamation existe déjà pour cette commande.', erreur: true },
  arret_actif: { texte: 'Le service est en pause : rien ne peut être validé.', erreur: true },
  gmail_indisponible: { texte: 'Gmail ne répond pas : réessayez dans un instant.', erreur: true },
  confirmation_requise: { texte: 'Cochez la confirmation avant de valider.', erreur: true },
};
const RETOUR_INCONNU = { texte: 'La validation n’a pas abouti : rien n’est parti.', erreur: true };
export const retourValidation = (code: string | null) => (code === null || code === '' ? null : Object.hasOwn(RETOUR_VALIDATION, code) ? RETOUR_VALIDATION[code]! : RETOUR_INCONNU);

export interface OffreValidation { fil: string; code: Code; vu: string; commande: string }
export interface PropsFiche {
  dossierId: number;
  offre: OffreValidation | null;
  proposees: { messages: MessageProposee[]; pieces: PieceProposee[] } | null; // null : Gmail illisible
  validations: ValidationDuDossier[];
  filValidation: string | null; // valeur du fil de la validation en attente (Relancer)
  envoiOuvert: Readonly<Record<Code, boolean>>;
  priseEnMain: boolean;
  lancement: boolean; // un passage peut être lancé
  retour: string | null;
  champ: string | null;
  quand: (d: Date) => string;
  valider: Action;
  relancer: Action;
  annuler: Action;
}

const CHAMPS_DU_CODE: Readonly<Record<Code, readonly string[]>> = {
  F2: ['sku', 'quantite', 'produit_et_quantite_commandes', 'produit_et_quantite_recus'],
  F3: ['date_livraison', 'signature_livraison'],
};

function EtatValidation({ v, p }: { v: ValidationDuDossier; p: PropsFiche }) {
  const code = v.codeAction as Code;
  // Une réclamation partie, en cours ou d'issue inconnue (ticket hors `echec`) l'emporte sur « annulée » : la fiche ne dit jamais « annulée » quand la
  // réclamation existe (revue adverse du 2026-11-17 ; store/validations.ts annulerValidation l'empêche, la fiche ne le cache pas s'il arrivait).
  const ticket = v.ticket !== null && (v.statut === 'validee' || v.ticket.statut !== 'echec') ? v.ticket : null;
  const sort = ticket !== null ? `${STATUT_TICKET_EQUIPE[ticket.statut]}${ticket.numero !== null && ticket.statut === 'cree' ? `, ${FICHE.numero(ticket.numero)}` : ''}`
    : v.statut === 'annulee' ? FICHE.annulee
      : p.envoiOuvert[code] ? FICHE.enAttente : FICHE.gardee;
  const enAttente = v.statut === 'validee' && v.ticket === null;
  return (
    <li className="dm-fait" data-validation={v.id} data-sort={ticket?.statut ?? (v.statut === 'annulee' ? 'annulee' : p.envoiOuvert[code] ? 'attente' : 'gardee')}>
      <span>{FICHE.validee(RECLAMATION_EQUIPE[code] ?? '', v.auteur, p.quand(v.creeLe))}</span>
      <span className="caption secondaire">{sort}</span>
      {enAttente && (
        <span className="form-ligne">
          {p.lancement && p.filValidation !== null && (
            <form action={p.relancer} className="form-ligne">
              <input type="hidden" name="dossier" value={p.dossierId} />
              <input type="hidden" name="fil" value={p.filValidation} />
              <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-relancer-validation': String(v.id) }}>{FICHE.relancer}</BoutonAction>
            </form>
          )}
          <form action={p.annuler} className="form-ligne">
            <input type="hidden" name="dossier" value={p.dossierId} />
            <input type="hidden" name="id" value={v.id} />
            <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-annuler-validation': String(v.id) }}>{FICHE.annuler}</BoutonAction>
          </form>
        </span>
      )}
    </li>
  );
}

function Formulaire({ p, o }: { p: PropsFiche; o: OffreValidation }) {
  const lisibles = p.proposees?.pieces.filter((x) => x.raison === null) ?? [];
  const bloque = p.priseEnMain ? FICHE.priseEnMain : !p.lancement ? FICHE.indisponible : p.proposees === null ? FICHE.gmailIllisible : lisibles.length === 0 ? FICHE.aucunePiece : null;
  return (
    <form action={p.valider} className="formulaire dm-fiche-formulaire" data-fiche-validation={o.code} data-etat={bloque === null ? 'actif' : 'coupe'}>
      <input type="hidden" name="dossier" value={p.dossierId} />
      <input type="hidden" name="fil" value={o.fil} />
      <input type="hidden" name="vu" value={o.vu} />
      <p className="marge-nulle">{FICHE.intro[o.code]}</p>
      <p className="caption secondaire marge-nulle"><span className="code">{FICHE.commande(o.commande)}</span></p>
      <fieldset className="dm-fiche-groupe" disabled={bloque !== null}>
        <legend className="dm-etiquette">{FICHE.pieces}</legend>
        {p.proposees === null ? <p className="secondaire marge-nulle">{FICHE.gmailIllisible}</p> : (
          <ul className="dm-fiche-pieces">
            {p.proposees.pieces.map((x) => {
              const taille = tailleLisible(x.taille);
              return (
                <li key={x.valeur} data-piece-proposee={x.raison ?? 'admise'}>
                  <label className="dm-fiche-case">
                    <input type="checkbox" name="piece" value={x.valeur} disabled={x.raison !== null} />
                    <NomPiece nom={x.nom} />
                    {taille !== null && <span className="caption secondaire">{taille}</span>}
                  </label>
                  {x.raison === null
                    ? <a className="caption" href={hrefPieceProposee(p.dossierId, o.fil, x.valeur)} target="_blank" rel="noopener noreferrer">{FICHE.ouvrir}</a>
                    : <span className="caption dm-raison" data-raison-piece={x.raison}>{FICHE.raison[x.raison]}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </fieldset>
      <fieldset className="dm-fiche-groupe" disabled={bloque !== null}>
        {o.code === 'F2' && p.proposees !== null && (
          <label className="champ-etiquete">
            <span className="dm-etiquette">{FICHE.cite}</span>
            <select name="cite" className="champ" required defaultValue={p.proposees.messages[0]?.valeur}>
              {p.proposees.messages.map((m) => <option key={m.valeur} value={m.valeur}>{FICHE.messageDu(p.quand(new Date(m.date)))}</option>)}
            </select>
          </label>
        )}
        {CHAMPS_DU_CODE[o.code].map((k) => (
          <label key={k} className="champ-etiquete" data-champ={k} data-champ-refuse={p.champ === k ? '' : undefined}>
            <span className="dm-etiquette">{FICHE.champs[k]}</span>
            {k === 'signature_livraison'
              ? <select name={k} className="champ" required defaultValue="">{['', ...FICHE.signatures].map((s) => <option key={s} value={s} disabled={s === ''}>{s}</option>)}</select>
              : <input name={k} className="champ" required maxLength={200} type={k === 'date_livraison' ? 'date' : 'text'} inputMode={k === 'quantite' ? 'numeric' : undefined} />}
          </label>
        ))}
        <label className="dm-fiche-case">
          <input type="checkbox" name="confirme" value="oui" required />
          <span>{FICHE.confirme}</span>
        </label>
      </fieldset>
      <p className="caption secondaire marge-nulle" data-envoi-reclamation={p.envoiOuvert[o.code] ? 'ouvert' : 'coupe'}>{p.envoiOuvert[o.code] ? (o.code === 'F3' ? FICHE.envoiOuvertF3 : FICHE.envoiOuvert) : FICHE.envoiCoupe}</p>
      <div className="dm-envoyer">
        <BoutonAction className="bouton bouton-principal" disabled={bloque !== null} decrit={bloque === null ? undefined : 'fiche-raison'} attributs={{ 'data-valider': '' }}>{FICHE.valider}</BoutonAction>
        {bloque !== null && <p id="fiche-raison" className="dm-raison marge-nulle" data-raison>{bloque}</p>}
        <p className="caption secondaire marge-nulle">{FICHE.refusHumain}</p>
      </div>
    </form>
  );
}

export function FicheValidation(p: PropsFiche) {
  if (p.offre === null && p.validations.length === 0) return null;
  const retour = retourValidation(p.retour);
  // Une validation en cours ou une réclamation existante ferme le formulaire : jamais deux réclamations pour une demande.
  const ouverte = p.validations.some((v) => v.statut === 'validee');
  return (
    <section className="section dm-fiche" aria-labelledby="titre-fiche-validation" data-fiche>
      <h2 id="titre-fiche-validation" className="display-sm">{FICHE.titre}</h2>
      {retour !== null && <p className={`message-etat ${retour.erreur ? 'etat-attention' : 'etat-envoi'}`} role="status" data-retour-validation={Object.hasOwn(RETOUR_VALIDATION, p.retour!) ? p.retour! : 'inconnu'}>{retour.texte}</p>}
      {p.validations.length > 0 && <ul className="dm-faits">{p.validations.map((v) => <EtatValidation key={v.id} v={v} p={p} />)}</ul>}
      {p.offre !== null && !ouverte && <Formulaire p={p} o={p.offre} />}
    </section>
  );
}
