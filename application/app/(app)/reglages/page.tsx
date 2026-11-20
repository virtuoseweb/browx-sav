// Réglages (docs/ux-equipe.md §3.8, lot U7 ; docs/application.md §2, phase 6 pour les réglages techniques).
// Équipe : quatre choses seulement, en mots. Le service (phrase d'état de la barre, état par sujet, « Mettre en pause » avec sa confirmation),
// vos envois depuis l'application (« Couper »), l'agent (« Couper », usage du jour), les réponses types (lien) et la signature (texte fixe). Ce qui
// rouvre (relancer le service, rouvrir les envois ou l'agent) n'est pas dessiné : une phrase dit que Simon s'en charge. Les sections techniques ne
// sont pas rendues du tout pour l'équipe. Administration : la même vue, puis, sous « Détails techniques », les réglages d'avant inchangés (interrupteur,
// envoi réel, alertes, plafond, modes et disjoncteurs, lancement, journal), plus l'agent (ouvrir, modèle, plafonds) et l'enquête par dossier.
// Chaque geste passe par changer (commandes-reglages.ts → changerReglage, store/reglages.ts) : le sens de sûreté et le droit admin sont jugés par le
// magasin, la confirmation est revérifiée côté serveur. Les retours (?fait, ?refus) se disent en mots pour l'équipe (texteSurPourEquipe).
import Link from 'next/link';
import type { ReactNode } from 'react';
import { count, eq, sql } from 'drizzle-orm';
import { auth } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { jetonDeclencheur } from '../../../lib/declencheur.ts';
import { EnTete, EtatVide, Marqueur, Section, Vide, dateParis } from '../../../lib/affichage.tsx';
import type { EtatSujet, PhraseEtat } from '../../../lib/etat-service.ts';
import { MODE_PASSAGE, SIGNATURE_EQUIPE, libelleFlux } from '../../../lib/libelles.ts';
import type { Famille } from '../../../lib/affichage.tsx';
import { CODES_EQUIPE } from '../../../lib/modeles.ts';
import { texteSurPourEquipe } from '../../../lib/mots-equipe.ts';
import { roleCourant } from '../../../lib/role.ts';
import {
  BOUTONS, FAIT_REGLAGE_AUTRE, FAIT_REGLAGE_EQUIPE, INCHANGE_REGLAGE, NAVIGATION, REFUS_INCONNU, REFUS_REGLAGE, REGLAGES_EQUIPE,
} from '../../../lib/vocabulaire-equipe.ts';
import { DOSSIER_MODELES_APP } from '../../../lib/dossier-modeles.ts';
import { FLUX, reglagesEnvoiManuel } from '../../../../store/db.ts';
import { JETONS_JOUR_MAX, QUESTIONS_JOUR_MAX, comptesDuJour, jourDeParis } from '../../../../store/agent.ts';
import type { ComptesDuJour } from '../../../../store/agent.ts';
import { modelesEffectifs } from '../../../../store/modeles.ts';
import { CLE_CAMPAGNE_JOURNAL, CLE_ENQUETE, CLE_LANCEMENT, CLE_PROPOSITION, CLE_SOUS_CATEGORIE, CLE_LECTURE_PIECES, CLE_LEVEE_MANUEL, CLE_FILS_REJOUES, CLE_MAIN_PRISE, CLE_MAIN_RENDUE, CLE_RELANCE_FIL, CLE_DELAI_RELANCE, CLE_ECHEANCES, CLE_VALEURS_RELECTURE, CLE_GESTE_REPONSE_BASE, reglagesAffiches, requeteJournal } from '../../../../store/reglages.ts';
import { LIBELLES_AGENT, LIBELLE_ENQUETE, LIBELLE_PROPOSITION, LIBELLE_SOUS_CATEGORIE, LIBELLE_LECTURE_PIECES, LIBELLE_OMBRE_FILS, LIBELLE_ECHEANCES, LIBELLE_DELAI_RELANCE, LIBELLE_RELECTURE_VALEURS, MODELES_AGENT, etatEnvois, libelleCleJournal, phraseJournal } from '../../../lib/journal-reglages.ts';
import type { ReglageAffiche, Role } from '../../../../store/reglages.ts';
import { MODELES_AGENT_BASE, MODES_PASSAGE, agentQuestions } from '../../../../store/schema.ts';
import { changer, lancer } from './commandes-reglages.ts';
import { CLES_GESTES } from '../../../../store/reglages.ts';
import { TYPES_GESTE } from '../../../../core/gestes-positions.ts';
import type { TypeGeste } from '../../../../core/gestes-positions.ts';
import { GESTE } from '../../../lib/vocabulaire-equipe.ts';
import { ChampOmbreFils } from './champ-ombre-fils.tsx';
import { ChampDelaiRelance } from './champ-delai-relance.tsx';
import { lireEtatService } from './etat-lu.ts';
import './reglages.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: `${NAVIGATION.reglages} · SAV Brow.X` };

const LIGNES_JOURNAL = 50;

const REFUS: Record<string, string> = {
  reserve_admin: 'Refusé : ce changement peut faire partir des envois, il est réservé aux adresses d\'administration.',
  confirmation_requise: 'Refusé : la case de confirmation n\'était pas cochée.',
  verification_requise: 'Refusé : fermer un disjoncteur demande de cocher la vérification du jeu d\'or et des 20 actions en ombre.',
  valeur_invalide: 'Refusé : valeur invalide (destinataires des alertes : des adresses e-mail valides, 10 au plus ; conversations rejouées : un nombre entier de 1 à 100 ; relance de la cliente : un nombre entier de 1 à 30 jours).',
  cle_inconnue: 'Refusé : réglage inconnu.',
  auto_non_construit: 'Refusé : la position automatique n\'existe pas encore.',
  auteur_invalide: 'Refusé : adresse de session illisible.',
  jeton_absent: 'Refusé : le serveur n\'a pas de jeton de déclenchement.',
};
const LANCEMENT: Record<string, { texte: string; famille: Famille }> = {
  accepte: { texte: 'Passage demandé : GitHub a accepté le lancement (le passage apparaît dans quelques secondes).', famille: 'etat-envoi' },
  ambigu: { texte: 'Issue inconnue : GitHub n\'a pas répondu à temps. Vérifier l\'onglet Actions avant de relancer.', famille: 'etat-attention' },
};

// Nom de chaque réglage en clair ; la clé technique (envoi_actif, mode_flux_1…) n'apparaît qu'en infobulle (docs/design.md §7).
const LIBELLES: Record<string, string> = {
  ...LIBELLES_AGENT, [CLE_ENQUETE]: LIBELLE_ENQUETE, [CLE_PROPOSITION]: LIBELLE_PROPOSITION, [CLE_SOUS_CATEGORIE]: LIBELLE_SOUS_CATEGORIE, [CLE_LECTURE_PIECES]: LIBELLE_LECTURE_PIECES, [CLE_FILS_REJOUES]: LIBELLE_OMBRE_FILS,
  [CLE_ECHEANCES]: LIBELLE_ECHEANCES, [CLE_DELAI_RELANCE]: LIBELLE_DELAI_RELANCE, [CLE_VALEURS_RELECTURE]: LIBELLE_RELECTURE_VALEURS,
  interrupteur_arret: 'Interrupteur d\'arrêt', envoi_actif: 'Envoi réel', envoi_manuel_actif: 'Envoi manuel depuis les dossiers',
  alertes_actives: 'Alertes par e-mail', alertes_destinataires: 'Destinataires des alertes', mode_cron: 'Mode du passage planifié',
  plafond_envois_passage: 'Plafond d\'envois par passage', [CLE_LANCEMENT]: 'Passage lancé', [CLE_RELANCE_FIL]: 'Flux relancé pour un fil',
  [CLE_LEVEE_MANUEL]: 'Levée d\'une issue incertaine', [CLE_MAIN_PRISE]: 'Prise de main', [CLE_MAIN_RENDUE]: 'Retour au service', [CLE_CAMPAGNE_JOURNAL]: 'Campagne',
};
// « le Flux 1 », « le flux Précision » : un flux nommé par son numéro garde sa majuscule, Précision se lit avec « flux ».
const leFlux = (f: string): string => (/^flux_\d+$/.test(f) ? `le ${libelleFlux(f)}` : `le flux ${libelleFlux(f)}`);
const duFlux = (f: string): string => leFlux(f).replace(/^le /, 'du ');
const libelle = (cle: string): string => LIBELLES[cle] ?? libelleCleJournal(cle)
  ?? (cle.startsWith('mode_') ? `Mode ${duFlux(cle.slice(5))}` : cle.startsWith('disjoncteur_') ? `Disjoncteur ${duFlux(cle.slice(12))}` : cle);
const modeEnClair = (m: string): string => (Object.hasOwn(MODE_PASSAGE, m) ? MODE_PASSAGE[m as keyof typeof MODE_PASSAGE].libelle : m);
// Titre de carte : le nom en clair, la clé en infobulle.
const Titre = ({ cle }: { cle: string }) => <h3 className="display-sm" title={cle}>{libelle(cle)}</h3>;

function Valeur({ r, rendu }: { r: ReglageAffiche; rendu: (v: string) => { texte: string; famille: Famille } }) {
  if (r.effective === null) return <Marqueur famille="etat-echec">illisible en base : écritures arrêtées, correction réservée à l&apos;administration</Marqueur>;
  const v = rendu(r.effective);
  return <Marqueur famille={v.famille}>{v.texte}{r.brute === null ? ' (par défaut)' : ''}</Marqueur>;
}

// Case de confirmation obligatoire, qui nomme l'effet ; le serveur la revérifie (confirme=oui).
function Confirmer({ effet }: { effet: string }) {
  return (
    <label className="rg-case">
      <input type="checkbox" name="confirme" value="oui" required />
      <span>Je confirme : {effet}</span>
    </label>
  );
}

// Un changement vers une valeur fixe : un formulaire, sa confirmation et son bouton (destructif pour un arrêt, secondaire sinon : la seule
// action principale de l'écran est « Lancer le passage maintenant », docs/design.md §1).
function Bascule({ cle, valeur, bouton, effet, arret, reserve, role, children }: {
  cle: string; valeur: string; bouton: string; effet: string; arret: boolean; reserve: boolean; role: Role; children?: ReactNode;
}) {
  if (reserve && role !== 'admin') return <p className="secondaire marge-nulle rg-reserve" data-reserve={cle} title="Réservé aux adresses d'administration (ADRESSES_ADMIN)">{bouton} : réservé aux adresses d&apos;administration (ce changement peut faire partir des envois).</p>;
  return (
    <form action={changer} className="rg-form" data-cle={cle} data-valeur={valeur}>
      <input type="hidden" name="cle" value={cle} />
      <input type="hidden" name="valeur" value={valeur} />
      {children}
      <Confirmer effet={effet} />
      <button type="submit" className={`bouton ${arret ? 'rg-destructif' : 'bouton-secondaire'}`}>{bouton}</button>
    </form>
  );
}

const ouiNon = (actif: Famille, coupe: Famille, texteOui: string, texteNon: string) => (v: string) =>
  (v === 'oui' ? { texte: texteOui, famille: actif } : { texte: texteNon, famille: coupe });

// Lot 3 : job d'échéance des conversations (interrupteur echeances_actives, administration seule dans les deux sens). Ouvert, aucun e-mail ne part.
function Echeances({ r, role }: { r: ReglageAffiche; role: Role }) {
  const ouvert = r.effective === 'oui';
  return (
    <div className="carte" data-reglage={CLE_ECHEANCES}>
      <Titre cle={CLE_ECHEANCES} />
      <Valeur r={r} rendu={ouiNon('etat-envoi', 'etat-ombre', 'ouvertes', 'coupées')} />
      <p className="secondaire marge-nulle">
        Ouvertes, les échéances des conversations sont jouées à chaque passage : relance unique de la cliente notée en ombre (aucun e-mail ne part),
        puis fin d&apos;attente. Une attente de Futurlog n&apos;a jamais d&apos;échéance.
      </p>
      {ouvert
        ? <Bascule cle={CLE_ECHEANCES} valeur="non" bouton="Couper les échéances" effet="les échéances ne sont plus jouées" arret reserve role={role} />
        : <Bascule cle={CLE_ECHEANCES} valeur="oui" bouton="Ouvrir les échéances" effet="les échéances sont jouées à chaque passage, sans aucun envoi" arret={false} reserve role={role} />}
    </div>
  );
}

// Lot V (H12 a) : relecture des pages publiques des valeurs proposées (job jobs/valeurs-relecture.ts, étape de veille.yml), administration seule dans
// les deux sens. Coupée par défaut : aucune requête. Ouverte, elle lit les fiches produit et la politique de livraison du site, rien d'autre.
function RelectureValeurs({ r, role }: { r: ReglageAffiche; role: Role }) {
  const ouvert = r.effective === 'oui';
  return (
    <div className="carte" data-reglage={CLE_VALEURS_RELECTURE}>
      <Titre cle={CLE_VALEURS_RELECTURE} />
      <Valeur r={r} rendu={ouiNon('etat-envoi', 'etat-ombre', 'ouverte', 'coupée')} />
      <p className="secondaire marge-nulle">
        Ouverte, le service relit chaque jour ouvré les pages du site d&apos;où viennent les valeurs proposées (fiches produit, politique de livraison).
        Une page changée suspend sa valeur et crée une alerte ; aucun e-mail ne part.
      </p>
      {ouvert
        ? <Bascule cle={CLE_VALEURS_RELECTURE} valeur="non" bouton="Couper la relecture" effet="les sources ne sont plus relues" arret reserve role={role} />
        : <Bascule cle={CLE_VALEURS_RELECTURE} valeur="oui" bouton="Ouvrir la relecture" effet="les pages du site sont relues chaque jour ouvré" arret={false} reserve role={role} />}
    </div>
  );
}

// Parcours réel du lot K/V (défaut 3) : position du geste « réponse tirée de ce que le service sait » (geste_reponse_base). Deux positions offertes,
// coupée et préparée puis confirmée ; « automatique » n'est jamais proposé (le magasin le refuse : auto_non_construit). Ouvrir : administration seule.
function GesteReponseBase({ r, role }: { r: ReglageAffiche; role: Role }) {
  return (
    <div className="carte" data-reglage={CLE_GESTE_REPONSE_BASE}>
      <Titre cle={CLE_GESTE_REPONSE_BASE} />
      <Valeur r={r} rendu={(v) => (v === 'confirme' ? { texte: 'préparée puis confirmée', famille: 'etat-envoi' } : v === 'coupe' ? { texte: 'coupée', famille: 'etat-ombre' } : { texte: v, famille: 'etat-echec' })} />
      <p className="secondaire marge-nulle">
        Préparée puis confirmée, « Proposer une réponse » peut insérer une réponse tirée de ce que le service sait ; elle ne part qu&apos;au clic Envoyer
        d&apos;un membre de l&apos;équipe. Santé, allergie et litige restent à l&apos;équipe. La position automatique n&apos;existe pas.
      </p>
      {r.effective === 'confirme'
        ? <Bascule cle={CLE_GESTE_REPONSE_BASE} valeur="coupe" bouton="Couper" effet="« Proposer une réponse » n'utilise plus ce que le service sait" arret reserve={false} role={role} />
        : <Bascule cle={CLE_GESTE_REPONSE_BASE} valeur="confirme" bouton="Préparer puis confirmer" effet="une réponse tirée de ce que le service sait peut être insérée, jamais envoyée sans clic" arret={false} reserve role={role} />}
    </div>
  );
}

// H12 b, lot F : position de chaque action préparée (annulation, changement d'adresse, renvoi ; store/reglages.ts CLES_GESTES), trois positions
// dites : coupé (l'équipe coupe), à confirmer (administration), automatique (jamais proposé : le magasin le refuse tant que la mesure n'est pas levée,
// et toujours pour l'adresse). Absent = coupé. Refonte de la page : lot suivant.
const FAMILLE_POSITION: Record<string, Famille> = { coupe: 'etat-ombre', confirme: 'etat-envoi', auto: 'etat-echec' };
function PositionAction({ type, r, role }: { type: TypeGeste; r: ReglageAffiche; role: Role }) {
  const cle = CLES_GESTES[type];
  const nom = GESTE.type[type];
  return (
    <div className="carte" data-reglage={cle}>
      <Titre cle={cle} />
      <Valeur r={r} rendu={(v) => ({ texte: Object.hasOwn(GESTE.reglages.position, v) ? GESTE.reglages.position[v as keyof typeof GESTE.reglages.position] : v, famille: FAMILLE_POSITION[v] ?? 'etat-echec' })} />
      <p className="secondaire marge-nulle">{GESTE.reglages.phrase}</p>
      <p className="secondaire marge-nulle" data-auto-absente>{type === 'adresse' ? GESTE.reglages.autoAbsenteAdresse : GESTE.reglages.autoAbsente}</p>
      {r.effective !== 'coupe' && (
        <Bascule cle={cle} valeur="coupe" bouton={GESTE.reglages.couper(nom)} arret reserve={false} role={role} effet={GESTE.reglages.confirmerCouper(nom)} />
      )}
      {r.effective !== 'confirme' && (
        <Bascule cle={cle} valeur="confirme" bouton="Préparer puis confirmer" arret={false} reserve role={role}
          effet={`${nom.toLocaleLowerCase('fr-FR')} : le service prépare, une personne confirme, puis le service agit dans Shopify ou chez Futurlog`} />
      )}
    </div>
  );
}

function Interrupteurs({ r, role }: { r: Record<string, ReglageAffiche>; role: Role }) {
  const arret = r.interrupteur_arret!;
  const envoi = r.envoi_actif!;
  const manuel = r.envoi_manuel_actif!;
  const alertes = r.alertes_actives!;
  return (
    <div className="cartes rg-cartes">
      <div className="carte" data-reglage="interrupteur_arret">
        <Titre cle="interrupteur_arret" />
        <Valeur r={arret} rendu={ouiNon('etat-echec', 'etat-envoi', 'arrêt demandé', 'aucun arrêt')} />
        {arret.effective !== 'oui' && (
          <Bascule cle="interrupteur_arret" valeur="oui" bouton="Arrêter le service" arret reserve={false} role={role}
            effet="aucune écriture (e-mail, ticket, brouillon) ne part tant que l'arrêt est actif" />
        )}
        {arret.effective !== 'non' && (
          <Bascule cle="interrupteur_arret" valeur="non" bouton="Lever l'arrêt" arret={false} reserve role={role}
            effet="les écritures reprennent, selon l'envoi réel, le mode de chaque flux et les disjoncteurs" />
        )}
      </div>
      <div className="carte" data-reglage="envoi_actif">
        <Titre cle="envoi_actif" />
        <Valeur r={envoi} rendu={ouiNon('etat-envoi', 'etat-ombre', 'actif', 'coupé')} />
        {envoi.effective !== 'non' && (
          <Bascule cle="envoi_actif" valeur="non" bouton="Couper l'envoi" arret reserve={false} role={role} effet="plus aucun e-mail ni ticket réel ne part" />
        )}
        {envoi.effective !== 'oui' && (
          <Bascule cle="envoi_actif" valeur="oui" bouton="Activer l'envoi" arret={false} reserve role={role}
            effet="les flux en mode envoi, disjoncteur fermé, écrivent réellement (e-mails aux clients, tickets Futurlog)" />
        )}
        {/* Le plafond borne l'envoi réel : il vit dans sa carte (quatre cartes, sans rangée à trou). */}
        <Plafond r={r.plafond_envois_passage!} role={role} />
      </div>
      <div className="carte" data-reglage="envoi_manuel_actif">
        <Titre cle="envoi_manuel_actif" />
        <Valeur r={manuel} rendu={ouiNon('etat-envoi', 'etat-ombre', 'actif', 'coupé')} />
        {manuel.effective !== 'non' && (
          <Bascule cle="envoi_manuel_actif" valeur="non" bouton="Couper l'envoi manuel" arret reserve={false} role={role}
            effet="plus aucun message écrit dans un dossier ne part (ceux en attente restent en attente)" />
        )}
        {manuel.effective !== 'oui' && (
          <Bascule cle="envoi_manuel_actif" valeur="oui" bouton="Activer l'envoi manuel" arret={false} reserve role={role}
            effet="un message écrit par l'équipe dans un dossier part réellement à la cliente, au passage suivant, quel que soit le mode des flux" />
        )}
      </div>
      <div className="carte" data-reglage="alertes_actives">
        <Titre cle="alertes_actives" />
        <Valeur r={alertes} rendu={ouiNon('etat-envoi', 'etat-ombre', 'actives', 'coupées')} />
        {alertes.effective !== 'non' && (
          <Bascule cle="alertes_actives" valeur="non" bouton="Couper les alertes" arret reserve={false} role={role} effet="les alertes restent en base, aucun e-mail ne part" />
        )}
        {alertes.effective !== 'oui' && (
          <Bascule cle="alertes_actives" valeur="oui" bouton="Activer les alertes" arret={false} reserve role={role}
            effet="les alertes partent par e-mail aux destinataires des alertes" />
        )}
        <Destinataires r={r.alertes_destinataires!} role={role} />
      </div>
    </div>
  );
}

// Lot L13 : liste d'adresses de l'ÉQUIPE (jamais une cliente), au plus 10 ; elle ne s'affiche que sur cette page, et seulement à l'administration (qui
// seule peut la changer) ; l'équipe voit le nombre et peut vider la liste (plus aucune alerte). Vide, aucune alerte ne part, même actives.
function Destinataires({ r, role }: { r: ReglageAffiche; role: Role }) {
  const n = r.effective === null ? null : r.effective === '' ? 0 : r.effective.split(',').length;
  return (
    <div className="rg-sous" data-reglage="alertes_destinataires" data-destinataires={n ?? 'illisible'}>
      <Titre cle="alertes_destinataires" />
      {n === null
        ? <Marqueur famille="etat-echec">illisible en base : aucune alerte ne partira, correction réservée à l&apos;administration</Marqueur>
        : n === 0
          ? <Marqueur famille="etat-attention">aucun destinataire : aucune alerte ne partira</Marqueur>
          : <Marqueur famille="etat-envoi">{n} destinataire{n > 1 ? 's' : ''}</Marqueur>}
      {role === 'admin' ? (
        <form action={changer} className="rg-form" data-cle="alertes_destinataires">
          <input type="hidden" name="cle" value="alertes_destinataires" />
          <label className="rg-champ">
            <span className="caption-mono secondaire">Adresses de l&apos;équipe, une par ligne (10 au plus)</span>
            <textarea className="champ" name="valeur" rows={4} spellCheck={false} autoComplete="off" defaultValue={(r.effective ?? '').split(',').join('\n')} />
          </label>
          <Confirmer effet="les alertes partent à ces adresses de l'équipe, et à elles seules (laisser vide : aucune alerte ne part)" />
          <button type="submit" className="bouton bouton-secondaire">Changer les destinataires</button>
        </form>
      ) : (
        <>
          {n !== null && n !== 0 && (
            <Bascule cle="alertes_destinataires" valeur="" bouton="Vider la liste" arret reserve={false} role={role} effet="plus aucune alerte ne part par e-mail (elles restent en base)" />
          )}
          <p className="secondaire marge-nulle">Changer les adresses est réservé aux adresses d&apos;administration ; vider la liste est permis à toute l&apos;équipe.</p>
        </>
      )}
    </div>
  );
}

function Plafond({ r, role }: { r: ReglageAffiche; role: Role }) {
  const actuel = r.effective === null ? null : Number(r.effective);
  return (
    <div className="rg-sous" data-reglage="plafond_envois_passage">
      <Titre cle="plafond_envois_passage" />
      <Valeur r={r} rendu={(v) => ({ texte: `${v} envois au plus`, famille: 'etat-ombre' })} />
      <form action={changer} className="rg-form" data-cle="plafond_envois_passage">
        <input type="hidden" name="cle" value="plafond_envois_passage" />
        <label className="rg-champ">
          <span className="caption-mono secondaire">Nouveau plafond</span>
          <input className="champ" type="number" name="valeur" inputMode="numeric" min={1} required
            max={role === 'admin' || actuel === null ? 9999 : Math.max(1, actuel - 1)} defaultValue={actuel ?? undefined} />
        </label>
        <Confirmer effet="le nombre d'envois réels par passage change" />
        <button type="submit" className="bouton bouton-secondaire">Changer le plafond</button>
      </form>
      {role !== 'admin' && <p className="secondaire marge-nulle">Baisser le plafond est permis à toute l&apos;équipe ; le monter est réservé aux adresses d&apos;administration.</p>}
    </div>
  );
}

const FAMILLE_MODE: Record<string, Famille> = { ombre: 'etat-ombre', brouillon: 'etat-brouillon', envoi: 'etat-envoi' };

function Flux({ r, role }: { r: Record<string, ReglageAffiche>; role: Role }) {
  return (
    <div className="rg-flux">
      {FLUX.map((f) => {
        const mode = r[`mode_${f}`]!;
        const disj = r[`disjoncteur_${f}`]!;
        return (
          <div key={f} className="carte" data-flux={f}>
            <div className="rg-flux-tete">
              <h3 className="display-sm" title={f}>{libelleFlux(f)}</h3>
              <span className="rangee">
                <Valeur r={mode} rendu={(v) => ({ texte: `mode ${modeEnClair(v)}`, famille: FAMILLE_MODE[v] ?? 'etat-ombre' })} />
                <Valeur r={disj} rendu={(v) => (v === 'ouvert' ? { texte: 'disjoncteur ouvert', famille: 'etat-echec' } : { texte: 'disjoncteur fermé', famille: 'etat-envoi' })} />
              </span>
            </div>
            <form action={changer} className="rg-form" data-cle={`mode_${f}`}>
              <input type="hidden" name="cle" value={`mode_${f}`} />
              <label className="rg-champ">
                <span className="caption-mono secondaire">Mode du flux</span>
                {/* Équipe : ombre présélectionné (seul choix permis) ; l'option courante désactivée ne serait pas soumise. */}
                <select className="champ" name="valeur" defaultValue={role === 'admin' ? (mode.effective ?? 'ombre') : 'ombre'}>
                  {MODES_PASSAGE.map((m) => (
                    <option key={m} value={m} disabled={m !== 'ombre' && role !== 'admin'}>{modeEnClair(m)}{m !== 'ombre' && role !== 'admin' ? ' (administration)' : ''}</option>
                  ))}
                </select>
              </label>
              <Confirmer effet={`le mode ${duFlux(f)} change (brouillon et envoi : réservés à l'administration)`} />
              <button type="submit" className="bouton bouton-secondaire">Appliquer le mode</button>
            </form>
            {disj.effective !== 'ouvert' && (
              <Bascule cle={`disjoncteur_${f}`} valeur="ouvert" bouton="Ouvrir le disjoncteur" arret reserve={false} role={role}
                effet={`${leFlux(f)} n'écrit plus rien dehors jusqu'à sa fermeture`} />
            )}
            {disj.effective !== 'ferme' && (
              <Bascule cle={`disjoncteur_${f}`} valeur="ferme" bouton="Fermer le disjoncteur" arret={false} reserve role={role}
                effet={`${leFlux(f)} peut de nouveau écrire dehors, selon son mode`}>
                <label className="rg-case">
                  <input type="checkbox" name="verifie" value="oui" required />
                  <span>Le jeu d&apos;or passe à 0 erreur et les 20 dernières actions en ombre de ce flux ont été vérifiées (docs/routage.md §8.4).</span>
                </label>
                <p className="secondaire marge-nulle">
                  Fermer un flux ne remet pas à zéro le critère global : tant qu&apos;il tient sur ses 3 jours, le flux se rouvre au contrôle
                  suivant. Fermeture globale : <span className="code">jobs/disjoncteur.ts --fermer tous --accord-simon</span>.
                </p>
              </Bascule>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Lot L13 : plafond du passage planifié (mode_cron), réglé comme le mode d'un flux : ombre à toute l'équipe, brouillon et envoi à l'administration.
// Le moteur lit ce mode à chaque passage planifié et le prend comme plafond de chaque flux (store/db.ts, modeEffectif).
function PassagePlanifie({ r, role }: { r: ReglageAffiche; role: Role }) {
  return (
    <div className="cartes rg-cartes rg-cartes-une">
      <div className="carte" data-reglage="mode_cron">
        <Titre cle="mode_cron" />
        <Valeur r={r} rendu={(v) => ({ texte: `mode ${modeEnClair(v)}`, famille: FAMILLE_MODE[v] ?? 'etat-ombre' })} />
        <p className="secondaire marge-nulle">
          Plafond de chaque passage planifié, du bouton « Lancer le passage maintenant », des relances d&apos;un fil et des campagnes : un flux ne va jamais au-delà. En envoi, rien ne part encore tant que
          l&apos;envoi réel, le mode du flux et son disjoncteur ne l&apos;autorisent pas.
        </p>
        <form action={changer} className="rg-form" data-cle="mode_cron">
          <input type="hidden" name="cle" value="mode_cron" />
          <label className="rg-champ">
            <span className="caption-mono secondaire">Mode du passage planifié</span>
            <select className="champ" name="valeur" defaultValue={role === 'admin' ? (r.effective ?? 'ombre') : 'ombre'}>
              {MODES_PASSAGE.map((m) => (
                <option key={m} value={m} disabled={m !== 'ombre' && role !== 'admin'}>{modeEnClair(m)}{m !== 'ombre' && role !== 'admin' ? ' (administration)' : ''}</option>
              ))}
            </select>
          </label>
          <Confirmer effet="le mode des prochains passages (planifiés, lancés à la main, relances d'un fil et campagnes) change : en brouillon, ils écrivent des brouillons Gmail ; en envoi, les flux autorisés écrivent réellement (réservés à l'administration)" />
          <button type="submit" className="bouton bouton-secondaire">Appliquer le mode</button>
        </form>
      </div>
    </div>
  );
}

// Lot L7a : un seul choix, le passage dans le mode en vigueur (mode_cron en base, comme le planifié), lancé tout de suite et non planifié. Le mode
// affiché est relu en base ; illisible, le passage s'arrêterait sans rien décider (le moteur refuse une valeur inconnue).
function Lancement({ modeCron }: { modeCron: string | null }) {
  const jeton = jetonDeclencheur(process.env) !== null;
  const raison = !jeton ? 'Indisponible : le serveur n\'a pas de jeton de déclenchement.' : null; // lot L15 : ouvert à l'équipe
  return (
    <form action={lancer} className="carte rg-form" data-lancement={raison === null ? 'actif' : 'desactive'}>
      <p className="secondaire marge-nulle">
        Lance un passage tout de suite (hors horaires), dans le mode en vigueur, celui du passage planifié. Il décide les fils nouveaux comme le
        planifié l&apos;aurait fait. Le mode est un plafond : en envoi, rien ne part tant que l&apos;envoi réel, le mode du flux et son disjoncteur ne l&apos;autorisent pas.
      </p>
      <p className="marge-nulle">
        <span className="secondaire" title="mode_cron">Mode en vigueur : </span>
        {modeCron === null ? <Marqueur famille="etat-echec">illisible en base</Marqueur> : <span className="fort" data-mode-cron={modeCron}>{modeEnClair(modeCron)}</span>}
      </p>
      <fieldset className="rg-fieldset" disabled={raison !== null}>
        <Confirmer effet={`un passage démarre maintenant sur GitHub Actions, dans le mode en vigueur${modeCron === null ? '' : ` (${modeEnClair(modeCron)})`}`} />
        <button type="submit" className="bouton bouton-principal">Lancer le passage maintenant</button>
      </fieldset>
      {raison !== null && <p className="rg-raison marge-nulle" role="note" title={jeton ? undefined : 'GITHUB_JETON_DECLENCHEUR'}>{raison}</p>}
    </form>
  );
}

async function Journal() {
  const lignes = await requeteJournal(base().db, LIGNES_JOURNAL);
  if (lignes.length === 0) return <EtatVide variante="ligne">Aucun changement journalisé.</EtatVide>;
  return (
    <div className="tableau-cadre">
      <table className="empilable compacte">
        <caption className="masque">Journal des réglages et des passages lancés</caption>
        <thead><tr><th>Quand</th><th>Qui</th><th>Réglage</th><th>Changement</th><th>Issue</th></tr></thead>
        <tbody>
          {lignes.map((l) => {
            const p = phraseJournal(l);
            return (
              <tr key={l.id} data-journal={l.id}>
                <td data-libelle="Quand" data-rang="1" className="code">{dateParis(l.le)}</td>
                <td data-libelle="Qui" data-rang="2" className="code identifiant">{l.auteur}</td>
                <td data-libelle="Réglage" data-rang="1" className="td-souple" title={l.cle}>{libelle(l.cle)}</td>
                <td data-libelle="Changement" data-rang="3" className="rg-coupe" title={p.codes}>{p.changement}</td>
                <td data-libelle="Issue" data-rang="2" title={l.motif ?? undefined}>{p.motif ?? <Vide />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Message({ q }: { q: Record<string, string | string[] | undefined> }) {
  const un = (k: string): string | null => (typeof q[k] === 'string' ? q[k] : null);
  const refus = un('refus');
  const fait = un('fait');
  const inchange = un('inchange');
  const lancement = un('lancement');
  if (refus !== null) return <p className="rg-message etat-echec" role="alert">{REFUS[refus] ?? 'Refusé.'}</p>;
  if (fait !== null) return <p className="rg-message etat-envoi" role="status">Réglage enregistré et journalisé : {libelle(fait)}.</p>;
  if (inchange !== null) return <p className="rg-message etat-ombre" role="status">Aucun changement : {libelle(inchange)} avait déjà cette valeur.</p>;
  if (lancement !== null) {
    const l = LANCEMENT[lancement] ?? { texte: `Lancement refusé par GitHub (${lancement.replace(/^refus_/, '')}).`, famille: 'etat-echec' as const };
    return <p className={`rg-message ${l.famille}`} role="status">{l.texte}</p>;
  }
  return null;
}

// --- Administration : agent interrogeable (lot IA-7) et enquête par dossier (lot IA-2), réglages réservés à l'ouverture ---

function NombreAgent({ r, cle, max, unite }: { r: ReglageAffiche; cle: string; max: number; unite: string }) {
  return (
    <form action={changer} className="rg-form" data-cle={cle}>
      <input type="hidden" name="cle" value={cle} />
      <label className="rg-champ">
        <span className="caption-mono secondaire">Nouveau plafond ({unite})</span>
        <input className="champ" type="number" name="valeur" inputMode="numeric" min={1} max={max} required defaultValue={r.effective ?? undefined} />
      </label>
      <Confirmer effet="le plafond de l'agent change (le baisser arrête plus tôt, le relever permet plus de questions)" />
      <button type="submit" className="bouton bouton-secondaire">Changer le plafond</button>
    </form>
  );
}

function AgentTechnique({ r, role, usage }: { r: Record<string, ReglageAffiche>; role: Role; usage: UsageAgent | null }) {
  const actif = r.agent_actif!;
  const modele = r.agent_modele!;
  const jetons = r.agent_jetons_jour!;
  const plafond = jetons.effective === null ? null : Number(jetons.effective);
  return (
    <div className="cartes rg-cartes" data-section="agent">
      <div className="carte" data-reglage="agent_actif">
        <Titre cle="agent_actif" />
        <Valeur r={actif} rendu={ouiNon('etat-envoi', 'etat-ombre', 'ouvert', 'coupé')} />
        {actif.effective !== 'non' && <Bascule cle="agent_actif" valeur="non" bouton="Couper l'agent" arret reserve={false} role={role} effet="l'agent ne répond plus à aucune question" />}
        {actif.effective !== 'oui' && (
          <Bascule cle="agent_actif" valeur="oui" bouton="Ouvrir l'agent" arret={false} reserve role={role}
            effet="l'équipe peut poser des questions à l'agent ; chaque question appelle Claude avec la clé du projet, dans les plafonds ci-contre" />
        )}
      </div>
      <div className="carte" data-reglage="agent_modele">
        <Titre cle="agent_modele" />
        <Valeur r={modele} rendu={(v) => ({ texte: MODELES_AGENT[v] ?? v, famille: 'etat-ombre' })} />
        <form action={changer} className="rg-form" data-cle="agent_modele">
          <input type="hidden" name="cle" value="agent_modele" />
          <label className="rg-champ">
            <span className="caption-mono secondaire">Modèle</span>
            <select className="champ" name="valeur" defaultValue={modele.effective ?? MODELES_AGENT_BASE[0]}>
              {MODELES_AGENT_BASE.map((m) => <option key={m} value={m}>{MODELES_AGENT[m] ?? m}</option>)}
            </select>
          </label>
          <Confirmer effet="les prochaines questions utilisent ce modèle (coût et qualité changent)" />
          <button type="submit" className="bouton bouton-secondaire">Changer de modèle</button>
        </form>
      </div>
      <div className="carte" data-reglage="agent_questions_jour">
        <Titre cle="agent_questions_jour" />
        <Valeur r={r.agent_questions_jour!} rendu={(v) => ({ texte: `${v} par personne et par jour`, famille: 'etat-ombre' })} />
        <NombreAgent r={r.agent_questions_jour!} cle="agent_questions_jour" max={QUESTIONS_JOUR_MAX} unite="questions" />
      </div>
      <div className="carte" data-reglage="agent_jetons_jour">
        <Titre cle="agent_jetons_jour" />
        <Valeur r={jetons} rendu={(v) => ({ texte: `${new Intl.NumberFormat('fr-FR').format(Number(v))} jetons par jour`, famille: 'etat-ombre' })} />
        {usage !== null && plafond !== null && (
          <p className="secondaire marge-nulle" data-usage-jetons={usage.jetonsEquipe}>
            Aujourd&apos;hui : {new Intl.NumberFormat('fr-FR').format(usage.jetonsEquipe)} jetons comptés ({Math.min(100, Math.round((usage.jetonsEquipe / plafond) * 100))} %)
            {usage.enCours > 0 && `, dont ${usage.enCours} question${usage.enCours > 1 ? 's' : ''} en cours au forfait`}.
          </p>
        )}
        <NombreAgent r={jetons} cle="agent_jetons_jour" max={JETONS_JOUR_MAX} unite="jetons" />
      </div>
      <div className="carte" data-reglage={CLE_ENQUETE}>
        <Titre cle={CLE_ENQUETE} />
        <Valeur r={r[CLE_ENQUETE]!} rendu={ouiNon('etat-envoi', 'etat-ombre', 'ouverte', 'coupée')} />
        <p className="secondaire marge-nulle">Enquête des exceptions dans le passage (lot IA-2), en codes seulement ; coupée par défaut, aucun appel tant qu&apos;elle l&apos;est.</p>
        {r[CLE_ENQUETE]!.effective !== 'non' && <Bascule cle={CLE_ENQUETE} valeur="non" bouton="Couper l'enquête" arret reserve role={role} effet="le passage n'enquête plus aucun dossier" />}
        {r[CLE_ENQUETE]!.effective !== 'oui' && (
          <Bascule cle={CLE_ENQUETE} valeur="oui" bouton="Ouvrir l'enquête" arret={false} reserve role={role}
            effet="le passage enquête les dossiers en exception et appelle Claude avec la clé du projet" />
        )}
      </div>
      <div className="carte" data-reglage={CLE_PROPOSITION}>
        <Titre cle={CLE_PROPOSITION} />
        <Valeur r={r[CLE_PROPOSITION]!} rendu={ouiNon('etat-envoi', 'etat-ombre', 'ouverte', 'coupée')} />
        <p className="secondaire marge-nulle">Ouverte, cette proposition sert à deux choses : le passage rédige une proposition pour mesure après l&apos;enquête (jamais envoyée), et le bouton « Proposer une réponse » devient utilisable par l&apos;équipe dans Répondre (le texte ne part qu&apos;au clic sur Envoyer). On ne peut pas ouvrir l&apos;une sans l&apos;autre : à ouvrir avec l&apos;accord de Brow.X. Coupée par défaut : aucun appel, bouton grisé.</p>
        {r[CLE_PROPOSITION]!.effective !== 'non' && <Bascule cle={CLE_PROPOSITION} valeur="non" bouton="Couper la proposition" arret reserve role={role} effet="le passage ne rédige plus aucune proposition" />}
        {r[CLE_PROPOSITION]!.effective !== 'oui' && (
          <Bascule cle={CLE_PROPOSITION} valeur="oui" bouton="Ouvrir la proposition" arret={false} reserve role={role}
            effet="le passage rédige une proposition pour mesure et le bouton « Proposer une réponse » devient utilisable par l'équipe (appels à Claude avec la clé du projet)" />
        )}
      </div>
      <div className="carte" data-reglage={CLE_SOUS_CATEGORIE}>
        <Titre cle={CLE_SOUS_CATEGORIE} />
        <Valeur r={r[CLE_SOUS_CATEGORIE]!} rendu={ouiNon('etat-envoi', 'etat-ombre', 'ouverte', 'coupée')} />
        <p className="secondaire marge-nulle">À la fin du passage, un petit modèle range chaque message « Autre » (démarchage, partenariat, remerciement…) pour l&apos;affichage seulement ; 20 messages au plus par passage, coupé par défaut.</p>
        {r[CLE_SOUS_CATEGORIE]!.effective !== 'non' && <Bascule cle={CLE_SOUS_CATEGORIE} valeur="non" bouton="Couper le détail" arret reserve role={role} effet="les messages « Autre » ne sont plus rangés par sujet" />}
        {r[CLE_SOUS_CATEGORIE]!.effective !== 'oui' && (
          <Bascule cle={CLE_SOUS_CATEGORIE} valeur="oui" bouton="Ouvrir le détail" arret={false} reserve role={role}
            effet="le passage range les messages « Autre » par sujet et appelle Claude avec la clé du projet" />
        )}
      </div>
      <div className="carte" data-reglage={CLE_LECTURE_PIECES}>
        <Titre cle={CLE_LECTURE_PIECES} />
        <Valeur r={r[CLE_LECTURE_PIECES]!} rendu={ouiNon('etat-envoi', 'etat-ombre', 'ouverte', 'coupée')} />
        <p className="secondaire marge-nulle">Ouverte par défaut (consigne de Brow.X) : l&apos;IA lit seulement les pièces que nous avons demandées à la cliente (photos d&apos;une erreur de produit, attestation du livré non reçu, et la carte d&apos;identité si elle l&apos;y joint), en mémoire seulement. Une pièce envoyée sans demande n&apos;est jamais lue. Elle ne décide rien : le dossier reste à valider par l&apos;équipe. Aujourd&apos;hui, aucune pièce n&apos;est encore lue : le service ne repère pas encore qu&apos;une demande de pièces est en attente. Coupée : ces messages restent « pièce jointe à regarder ».</p>
        {r[CLE_LECTURE_PIECES]!.effective !== 'non' && <Bascule cle={CLE_LECTURE_PIECES} valeur="non" bouton="Couper la lecture des pièces" arret reserve={false} role={role} effet="l'IA ne lit plus aucune pièce jointe ; ces messages restent à regarder par l'équipe" />}
        {r[CLE_LECTURE_PIECES]!.effective !== 'oui' && (
          <Bascule cle={CLE_LECTURE_PIECES} valeur="oui" bouton="Rouvrir la lecture des pièces" arret={false} reserve role={role}
            effet="l'IA lit de nouveau les pièces jointes demandées par les flux et appelle Claude avec la clé du projet" />
        )}
      </div>
    </div>
  );
}

// --- Équipe (§3.8) ---

interface UsageAgent extends ComptesDuJour { questionsEquipe: number; enCours: number }

// Lu une fois par affichage, passé à la vue de l'équipe et aux détails techniques.
async function lireUsage(adresse: string): Promise<UsageAgent | null> {
  try {
    const { db } = base();
    const jour = jourDeParis(new Date());
    const [c, [e]] = await Promise.all([
      comptesDuJour(db, adresse, jour),
      db.select({ n: count(), enCours: sql<number>`count(*) filter (where ${agentQuestions.issue} = 'en_cours')::int` }).from(agentQuestions).where(eq(agentQuestions.jour, jour)),
    ]);
    return { ...c, questionsEquipe: e?.n ?? 0, enCours: e?.enCours ?? 0 };
  } catch {
    return null;
  }
}

const FAMILLE_SUJET: Record<EtatSujet, Famille> = { observe: 'etat-ombre', prepare: 'etat-brouillon', repond: 'etat-envoi', pause: 'etat-attention' };

// Confirmation d'un geste qui arrête : le bouton ouvre la phrase qui nomme l'effet, puis « Oui, … » envoie (confirme=oui, revérifié par le
// serveur). Sans JavaScript : <details>. Ouvert, le bouton devient « Annuler » et referme.
function GesteConfirme({ cle, bouton, oui, effet, destructif, valeur }: { cle: string; bouton: string; oui: string; effet: string; destructif: boolean; valeur?: string }) {
  return (
    <details className="rg-geste" data-geste={cle}>
      <summary className={`bouton ${destructif ? 'bouton-destructif' : 'bouton-secondaire'}`}>
        <span className="rg-geste-ferme">{bouton}</span>
        <span className="rg-geste-ouvert">{REGLAGES_EQUIPE.annuler}</span>
      </summary>
      <form action={changer} className={`rg-confirmation${destructif ? ' rg-confirmation-arret' : ''}`}>
        <input type="hidden" name="cle" value={cle} />
        <input type="hidden" name="valeur" value={valeur ?? (cle === 'interrupteur_arret' ? 'oui' : 'non')} />
        <input type="hidden" name="confirme" value="oui" />
        <p className="marge-nulle">{effet}</p>
        <button type="submit" className={`bouton ${destructif ? 'bouton-destructif' : 'bouton-secondaire'}`}>{oui}</button>
      </form>
    </details>
  );
}

// Lien de l'administration vers le geste réservé, dans les réglages techniques de la même page.
const VersTechnique = ({ role, ancre }: { role: Role; ancre: string }) =>
  role === 'admin' ? <Link className="rg-lien" href={`#${ancre}`}>{REGLAGES_EQUIPE.versTechnique}</Link> : null;

// Le service : la phrase de la barre, l'état par sujet, puis « Mettre en pause ». En pause, la phrase longue dit déjà tout (« Seul Simon peut le
// relancer ») : rien d'autre en pied, sauf, pour l'administration, le lien vers le geste réservé.
function LeService({ p, role }: { p: PhraseEtat; role: Role }) {
  return (
    <section className="carte rg-service" aria-labelledby="titre-le-service" data-cas={p.cas}>
      <h2 className="display-sm" id="titre-le-service">{REGLAGES_EQUIPE.service}</h2>
      <div className="rg-phrase">{p.longue.map((t) => <p key={t} className="marge-nulle">{t}</p>)}</div>
      {p.sujets.length > 0 && (
        <ul className="rg-sujets" aria-label={REGLAGES_EQUIPE.parSujet}>
          {p.sujets.map((x) => (
            <li key={x.flux} data-sujet={x.flux} data-etat={x.etat}>
              <span>{x.sujet}</span>
              <Marqueur famille={FAMILLE_SUJET[x.etat]}>{x.texte}</Marqueur>
            </li>
          ))}
        </ul>
      )}
      {p.arretActif
        ? role === 'admin' && <div className="rg-pied"><VersTechnique role={role} ancre="titre-service" /></div>
        : <div className="rg-pied"><GesteConfirme cle="interrupteur_arret" bouton={BOUTONS.mettreEnPause} oui={REGLAGES_EQUIPE.ouiPause} effet={REGLAGES_EQUIPE.confirmerPause} destructif /></div>}
    </section>
  );
}

// Une rangée de la liste : ce que c'est, son état en mots, puis un geste au plus.
function Rangee({ id, titre, etat, children, geste }: { id: string; titre: string; etat?: ReactNode; children?: ReactNode; geste?: ReactNode }) {
  return (
    <li className="rg-rangee" data-rangee={id}>
      <div className="rg-rangee-texte">
        <div className="rg-rangee-tete">
          <h3 className="rg-rangee-titre" id={`rangee-${id}`}>{titre}</h3>
          {etat}
        </div>
        {children}
      </div>
      {geste !== undefined && geste !== null && <div className="rg-rangee-geste">{geste}</div>}
    </li>
  );
}

const ENVOIS: Record<'ouverts' | 'coupes' | 'pause', { marque: string; famille: Famille; phrase: string }> = {
  ouverts: { marque: REGLAGES_EQUIPE.ouverts, famille: 'etat-envoi', phrase: REGLAGES_EQUIPE.envoisOuvertsPhrase },
  coupes: { marque: REGLAGES_EQUIPE.coupes, famille: 'etat-ombre', phrase: REGLAGES_EQUIPE.envoisCoupesPhrase },
  pause: { marque: REGLAGES_EQUIPE.enPause, famille: 'etat-echec', phrase: REGLAGES_EQUIPE.envoisPausePhrase },
};

async function VueEquipe({ r, role, usage }: { r: Record<string, ReglageAffiche>; role: Role; usage: UsageAgent | null }) {
  const manuel = r.envoi_manuel_actif!.effective;
  const agent = r.agent_actif!.effective;
  const plafondQuestions = r.agent_questions_jour!.effective;
  const geste = r[CLE_GESTE_REPONSE_BASE]?.effective ?? null; // null : illisible en base
  const [p, modeles] = await Promise.all([lireEtatService(), modelesEffectifs(base().db, DOSSIER_MODELES_APP).catch(() => null)]);
  // Une seule source : la rangée des envois suit la phrase du service (en pause, rien ne part, même envois ouverts).
  const envois = etatEnvois(p, manuel);
  const e = envois === 'illisible' ? null : ENVOIS[envois];
  const modifies = modeles === null ? 0 : modeles.filter((m) => (CODES_EQUIPE as readonly string[]).includes(m.code) && m.version !== null).length;
  return (
    <>
      <LeService p={p} role={role} />
      <ul className="carte rg-liste" aria-label={NAVIGATION.reglages}>
        <Rangee
          id="envois" titre={REGLAGES_EQUIPE.envois}
          etat={e === null ? undefined : <Marqueur famille={e.famille}>{e.marque}</Marqueur>}
          geste={manuel === 'oui'
            ? <GesteConfirme cle="envoi_manuel_actif" bouton={REGLAGES_EQUIPE.couper} oui={REGLAGES_EQUIPE.ouiCouper} effet={REGLAGES_EQUIPE.confirmerCouperEnvois} destructif={false} />
            : <VersTechnique role={role} ancre="titre-service" />}
        >
          <p className="marge-nulle secondaire" data-envois={envois}>{e === null ? REGLAGES_EQUIPE.illisible : e.phrase}</p>
        </Rangee>
        <Rangee
          id="agent" titre={REGLAGES_EQUIPE.agent}
          etat={agent === null ? undefined : <Marqueur famille={agent === 'oui' ? 'etat-envoi' : 'etat-ombre'}>{agent === 'oui' ? REGLAGES_EQUIPE.agentOuvert : REGLAGES_EQUIPE.agentCoupe}</Marqueur>}
          geste={agent === 'oui'
            ? <GesteConfirme cle="agent_actif" bouton={REGLAGES_EQUIPE.couper} oui={REGLAGES_EQUIPE.ouiCouper} effet={REGLAGES_EQUIPE.confirmerCouperAgent} destructif={false} />
            : <VersTechnique role={role} ancre="titre-agent" />}
        >
          <p className="marge-nulle secondaire">{agent === null ? REGLAGES_EQUIPE.agentIllisible : agent === 'oui' ? REGLAGES_EQUIPE.agentOuvertPhrase : REGLAGES_EQUIPE.agentCoupePhrase}</p>
          {usage === null
            ? <p className="marge-nulle secondaire">{REGLAGES_EQUIPE.usageIllisible}</p>
            : (
              <p className="marge-nulle rg-usage" data-usage={`${usage.questionsPersonne}/${plafondQuestions ?? '?'}/${usage.questionsEquipe}`}>
                <span className="fort">{REGLAGES_EQUIPE.usageTitre}.</span>{' '}
                {plafondQuestions !== null && `${REGLAGES_EQUIPE.usagePersonne(usage.questionsPersonne, Number(plafondQuestions))} `}
                {REGLAGES_EQUIPE.usageEquipe(usage.questionsEquipe)}
              </p>
            )}
        </Rangee>
        {/* Parcours réel du lot K/V (défaut 3) : l'équipe coupe, seule l'administration ouvre (store/reglages.ts) ; aucune position automatique. */}
        <Rangee
          id="reponse-base" titre={REGLAGES_EQUIPE.reponseBase}
          etat={geste === null ? undefined : <Marqueur famille={geste === 'confirme' ? 'etat-envoi' : 'etat-ombre'}>{geste === 'confirme' ? REGLAGES_EQUIPE.reponseBaseConfirmee : REGLAGES_EQUIPE.reponseBaseCoupee}</Marqueur>}
          geste={geste === 'confirme'
            ? <GesteConfirme cle={CLE_GESTE_REPONSE_BASE} valeur="coupe" bouton={REGLAGES_EQUIPE.couper} oui={REGLAGES_EQUIPE.ouiCouper} effet={REGLAGES_EQUIPE.confirmerCouperReponseBase} destructif={false} />
            : <VersTechnique role={role} ancre="titre-connaissance" />}
        >
          <p className="marge-nulle secondaire" data-geste-reponse-base={geste ?? 'illisible'}>{geste === null ? REGLAGES_EQUIPE.reponseBaseIllisible : geste === 'confirme' ? REGLAGES_EQUIPE.reponseBaseConfirmeePhrase : REGLAGES_EQUIPE.reponseBaseCoupeePhrase}</p>
        </Rangee>
        {/* H12 b, lot F : l'équipe coupe une action préparée ; « à confirmer » et « automatique » : administration (store/reglages.ts). */}
        <Rangee id="actions" titre={GESTE.reglages.titre}>
          <p className="marge-nulle secondaire">{GESTE.reglages.phrase}</p>
          <ul className="rg-sujets rg-actions" aria-label={GESTE.reglages.titre}>
            {TYPES_GESTE.map((t) => {
              const v = r[CLES_GESTES[t]]?.effective ?? null;
              return (
                <li key={t} data-action={t} data-position={v ?? 'illisible'}>
                  <span>{GESTE.type[t]}</span>
                  <Marqueur famille={v === null ? 'etat-echec' : FAMILLE_POSITION[v] ?? 'etat-echec'}>{v === null ? GESTE.reglages.illisible : GESTE.reglages.position[v as keyof typeof GESTE.reglages.position] ?? v}</Marqueur>
                  {v !== null && v !== 'coupe' && <GesteConfirme cle={CLES_GESTES[t]} valeur="coupe" bouton={REGLAGES_EQUIPE.couper} oui={REGLAGES_EQUIPE.ouiCouper} effet={GESTE.reglages.confirmerCouper(GESTE.type[t])} destructif={false} />}
                </li>
              );
            })}
          </ul>
        </Rangee>
        <Rangee id="relance" titre={REGLAGES_EQUIPE.relance}>
          <ChampDelaiRelance r={r[CLE_DELAI_RELANCE]!} action={changer} />
        </Rangee>
        <Rangee
          id="reponses" titre={REGLAGES_EQUIPE.reponsesTypes}
          geste={<Link className="bouton bouton-secondaire" href="/modeles" aria-describedby="rangee-reponses">{REGLAGES_EQUIPE.lesVoir}</Link>}
        >
          <p className="marge-nulle secondaire">{REGLAGES_EQUIPE.textes(CODES_EQUIPE.length, modifies)}</p>
        </Rangee>
        <Rangee id="signature" titre={REGLAGES_EQUIPE.signature}>
          <p className="marge-nulle rg-signature">{SIGNATURE_EQUIPE}</p>
          <p className="marge-nulle secondaire">{REGLAGES_EQUIPE.signaturePhrase}</p>
        </Rangee>
      </ul>
    </>
  );
}

// Retour d'un geste en mots d'équipe (le nom du bouton garde son effet) ; tout texte passe la garde des mots, repli sans code.
function MessageEquipe({ q }: { q: Record<string, string | string[] | undefined> }) {
  const un = (k: string): string | null => (typeof q[k] === 'string' ? q[k] : null);
  const [refus, fait, inchange] = [un('refus'), un('fait'), un('inchange')];
  if (refus !== null) {
    const t = Object.hasOwn(REFUS_REGLAGE, refus) ? REFUS_REGLAGE[refus as keyof typeof REFUS_REGLAGE] : REFUS_INCONNU;
    return <p className="rg-message etat-echec" role="alert" data-refus={refus}>{texteSurPourEquipe(t, REFUS_INCONNU)}</p>;
  }
  if (fait !== null) {
    const t = Object.hasOwn(FAIT_REGLAGE_EQUIPE, fait) ? FAIT_REGLAGE_EQUIPE[fait]! : FAIT_REGLAGE_AUTRE;
    return <p className="rg-message etat-envoi" role="status" data-fait={fait}>{texteSurPourEquipe(t, FAIT_REGLAGE_AUTRE)}</p>;
  }
  if (inchange !== null) return <p className="rg-message etat-ombre" role="status">{INCHANGE_REGLAGE}</p>;
  return null;
}

export default async function Reglages({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [session, role] = await Promise.all([auth(), roleCourant()]);
  const adresse = session?.user?.email ?? '';
  const [r, q] = await Promise.all([reglagesAffiches(base().db), searchParams]);
  if (role !== 'admin') {
    return (
      <div className="rg-equipe">
        <EnTete titre={NAVIGATION.reglages} />
        <MessageEquipe q={q} />
        <VueEquipe r={r} role="equipe" usage={await lireUsage(adresse)} />
      </div>
    );
  }
  const modeCron = r.mode_cron!.effective; // null : illisible en base
  const usage = await lireUsage(adresse);
  return (
    <>
      <div className="rg-equipe">
        <EnTete titre={NAVIGATION.reglages} />
        <Message q={q} />
        <VueEquipe r={r} role="admin" usage={usage} />
      </div>
      <section className="section rg-technique" aria-labelledby="titre-details-techniques">
        <div className="rg-technique-tete">
          <h2 className="display-md" id="titre-details-techniques">Détails techniques</h2>
          <p className="secondaire marge-nulle">
            Chaque changement est relu par le moteur et journalisé. Rôle : <span className="fort" data-role={role}>administration</span>. L&apos;équipe ne voit pas
            cette partie : elle peut arrêter (pause, envoi, agent), jamais rouvrir.
          </p>
        </div>
        <Section titre="Service" id="titre-service"><Interrupteurs r={r} role={role} /></Section>
        <Section titre="Agent IA" id="titre-agent"><AgentTechnique r={r} role={role} usage={usage} /></Section>
        <Section titre="Mesure d'ombre" id="titre-ombre"><div className="cartes rg-cartes"><ChampOmbreFils r={r[CLE_FILS_REJOUES]!} action={changer} /><Echeances r={r[CLE_ECHEANCES]!} role={role} />{r[CLE_VALEURS_RELECTURE] !== undefined && <RelectureValeurs r={r[CLE_VALEURS_RELECTURE]} role={role} />}</div></Section>
        {r[CLE_GESTE_REPONSE_BASE] !== undefined && <Section titre="Ce que le service sait" id="titre-connaissance"><div className="cartes rg-cartes"><GesteReponseBase r={r[CLE_GESTE_REPONSE_BASE]} role={role} /></div></Section>}
        <Section titre={GESTE.reglages.titre} id="titre-actions"><div className="cartes rg-cartes">{TYPES_GESTE.map((t) => <PositionAction key={t} type={t} r={r[CLES_GESTES[t]]!} role={role} />)}</div></Section>
        <Section titre="Passage planifié" id="titre-planifie"><PassagePlanifie r={r.mode_cron!} role={role} /></Section>
        <Section titre="Flux" id="titre-flux"><Flux r={r} role={role} /></Section>
        <Section titre="Lancer le passage maintenant" id="titre-lancement"><Lancement modeCron={modeCron} /></Section>
        <Section titre="Journal" id="titre-journal"><Journal /></Section>
      </section>
    </>
  );
}
