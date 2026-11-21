// H13, lot A : réglages des actions du service dans « Détails techniques » de /reglages (administration), dans le style des cartes existantes.
// Une carte par action (annulation, changement d'adresse, renvoi, remboursement, réponse tirée de ce que le service sait) : sa position, l'effet réel
// en évidence (lib/actions-reglages.ts carteAction → core/gestes.ts effetReel, la porte de l'exécuteur), ce qui l'accompagne, « Couper » (aussi pour
// l'équipe), « Préparer puis confirmer » (administration) et le panneau « Ce qui partira seul » (administration, case `panneau` exigée par le
// magasin : panneau_requis ; H13, fin : proposé pour chaque action). Puis les plafonds (dont ceux de la réponse tirée de la base, §4 : l'équipe les
// baisse, l'administration les monte), les preuves du premier appel, l'arrêt de sûreté des actions et la version de l'API Shopify. Chaque formulaire passe par changer (commandes-reglages.ts → changerReglage, journalisé).
import type { ReactNode } from 'react';
import { Marqueur } from '../../../lib/affichage.tsx';
import type { Famille } from '../../../lib/affichage.tsx';
import {
  ACTIONS_CARTES, carteAction, phrasesPlafond, phraseVersionApi, PREUVE_EFFET, PREUVE_TEXTE,
} from '../../../lib/actions-reglages.ts';
import type { CarteAction, FaitsReglages } from '../../../lib/actions-reglages.ts';
import { libelleCleJournal } from '../../../lib/journal-reglages.ts';
import { CLES_PLAFONDS, CLES_PLAFONDS_BASE, CLES_PREUVES_LISTE, CLE_DISJONCTEUR_GESTES, CLE_RENVOI_APRES_PERTE, PLAFONDS, PLAFONDS_BASE } from '../../../../core/gestes-positions.ts';
import { euros } from '../../../../core/remboursement.ts';
import type { ReglageAffiche, Role } from '../../../../store/reglages.ts';
import { changer } from './commandes-reglages.ts';

const POSITION: Record<string, { texte: string; famille: Famille }> = {
  coupe: { texte: 'coupé', famille: 'etat-ombre' },
  confirme: { texte: 'à confirmer', famille: 'etat-envoi' },
  auto: { texte: 'automatique', famille: 'etat-attention' },
};
const AUCUNE_MESURE = 'Aucune mesure n’est affichée pour cette action : le passage en automatique se fait sur votre seule décision.';
const nom = (cle: string): string => libelleCleJournal(cle) ?? cle;
const argent = (cle: string): boolean => cle.endsWith('_centimes');

function Case({ effet, name = 'confirme' }: { effet: string; name?: string }) {
  return (
    <label className="rg-case">
      <input type="checkbox" name={name} value="oui" required />
      <span>{effet}</span>
    </label>
  );
}
function Reserve({ quoi }: { quoi: string }) {
  return <p className="secondaire marge-nulle rg-reserve">{quoi} : réservé aux adresses d&apos;administration.</p>;
}

// Panneau « Ce qui partira seul » : replié, il nomme l'effet avec les réglages actuels avant la case du panneau et la confirmation.
function Panneau({ cle, valeur, ouvrir, effet, bouton, champ }: { cle: string; valeur?: string; ouvrir: string; effet: string; bouton: string; champ?: ReactNode }) {
  return (
    <details className="rg-panneau" data-panneau={cle}>
      <summary className="bouton bouton-secondaire">{ouvrir}</summary>
      <form action={changer} className="rg-form" data-cle={cle} data-valeur={valeur ?? ''}>
        <input type="hidden" name="cle" value={cle} />
        {valeur !== undefined && <input type="hidden" name="valeur" value={valeur} />}
        <div className="rg-panneau-effet" data-effet-annonce>
          <p className="dm-etiquette marge-nulle">Ce qui partira seul</p>
          <p className="marge-nulle">{effet}</p>
          <p className="caption secondaire marge-nulle">{AUCUNE_MESURE}</p>
        </div>
        {champ}
        <Case name="panneau" effet="J’ai lu ce qui partira seul." />
        <Case effet="Je confirme ce changement ; il est journalisé à mon nom." />
        <button type="submit" className="bouton bouton-secondaire">{bouton}</button>
      </form>
    </details>
  );
}

function Simple({ cle, valeur, bouton, effet, arret, verifie }: { cle: string; valeur: string; bouton: string; effet: string; arret: boolean; verifie?: string }) {
  return (
    <form action={changer} className="rg-form" data-cle={cle} data-valeur={valeur}>
      <input type="hidden" name="cle" value={cle} />
      <input type="hidden" name="valeur" value={valeur} />
      {verifie !== undefined && <Case name="verifie" effet={verifie} />}
      <Case effet={`Je confirme : ${effet}`} />
      <button type="submit" className={`bouton ${arret ? 'rg-destructif' : 'bouton-secondaire'}`}>{bouton}</button>
    </form>
  );
}

function CarteActionReglee({ c, role }: { c: CarteAction; role: Role }) {
  const p = c.position === null ? null : POSITION[c.position] ?? null;
  const titre = nom(c.cle);
  return (
    <div className="carte" data-reglage={c.cle} data-action={c.action} data-effet={c.effet.code}>
      <h3 className="display-sm" title={c.cle}>{titre}</h3>
      {p === null
        ? <Marqueur famille="etat-echec">illisible en base : rien ne part</Marqueur>
        : <Marqueur famille={p.famille}>{p.texte}{c.parDefaut ? ' (par défaut)' : ''}</Marqueur>}
      <p className="rg-effet marge-nulle" data-effet-reel={c.effet.code}>{c.effet.phrase}</p>
      {c.complements.length > 0 && <ul className="rg-complements">{c.complements.map((x) => <li key={x}>{x}</li>)}</ul>}
      {c.position !== 'coupe' && (
        <Simple cle={c.cle} valeur="coupe" bouton="Couper" arret effet={`${titre.toLocaleLowerCase('fr-FR')} : plus rien n’est préparé ni fait, même une fiche déjà confirmée qui n’a pas commencé`} />
      )}
      {c.position !== 'confirme' && (role === 'admin'
        ? <Simple cle={c.cle} valeur="confirme" bouton="Préparer puis confirmer" arret={false}
          effet={c.action === 'reponse_base' ? 'une réponse tirée de ce que le service sait peut être insérée, jamais envoyée sans clic' : 'le service prépare chaque fiche, une personne la confirme, puis le service agit'} />
        : <Reserve quoi="Préparer puis confirmer" />)}
      {c.positionsOffertes.includes('auto') && c.position !== 'auto' && c.effetSiAuto !== null && (role === 'admin'
        ? <Panneau cle={c.cle} valeur="auto" ouvrir="Passer en automatique…" effet={c.effetSiAuto} bouton="Passer en automatique" />
        : <Reserve quoi="Automatique" />)}
    </div>
  );
}

const valeurPlafond = (cle: string, v: string | null): string =>
  v === null ? 'illisible' : v === 'aucun' ? 'aucun plafond' : argent(cle) ? euros(Number(v)) : v;

function CartePlafond({ cle, r, role }: { cle: string; r: ReglageAffiche; role: Role }) {
  const b = PLAFONDS[cle]!;
  const v = r.effective;
  const sans = v === null || v === 'aucun';
  const ph = phrasesPlafond(cle);
  const id = `plafond-${cle}`;
  const champ = (
    <div className="rg-champ">
      <label htmlFor={id} className="dm-etiquette">{argent(cle) ? 'Montant en euros' : 'Nombre'}</label>
      {argent(cle)
        ? <input id={id} className="champ" name="euros" inputMode="decimal" required pattern="[0-9 ]{1,9}([,.][0-9]{1,2})?" aria-describedby={`${id}-aide`} />
        : <input id={id} className="champ" name="valeur" type="number" min={b.min} max={b.max} step={1} required aria-describedby={`${id}-aide`} />}
      <p id={`${id}-aide`} className="caption secondaire marge-nulle">{argent(cle) ? `De ${euros(b.min)} à ${euros(b.max)}.` : `De ${b.min} à ${b.max}.`}</p>
    </div>
  );
  return (
    <div className="carte" data-reglage={cle}>
      <h3 className="display-sm" title={cle}>{nom(cle)}</h3>
      <Marqueur famille={v === null ? 'etat-echec' : sans ? 'etat-ombre' : 'etat-envoi'}>{valeurPlafond(cle, v)}</Marqueur>
      <p className="secondaire marge-nulle">{sans ? ph.sans : ph.avec}</p>
      {role !== 'admin' ? <Reserve quoi="Fixer le plafond" /> : (
        <>
          <Panneau cle={cle} ouvrir={sans ? 'Fixer le plafond…' : 'Changer le plafond…'} bouton="Fixer le plafond" champ={champ}
            effet={ph.fixer} />
          {!sans && <Panneau cle={cle} valeur="aucun" ouvrir="Retirer le plafond…" bouton="Retirer le plafond"
            effet={ph.retirer} />}
        </>
      )}
    </div>
  );
}

// H13, fin (§4) : plafonds de la réponse tirée de ce que le service sait, toujours un nombre (absent : le défaut). Baisser : l'équipe aussi (moins de
// réponses parties seules) ; monter : administration, panneau (store/reglages.ts sensDuChangement). Une valeur illisible : rien ne part seul.
function CartePlafondBase({ cle, r, role }: { cle: string; r: ReglageAffiche; role: Role }) {
  const b = PLAFONDS_BASE[cle]!;
  const v = r.effective;
  const n = v === null ? null : Number(v);
  const id = `plafond-${cle}`;
  const champ = (max: number) => (
    <div className="rg-champ">
      <label htmlFor={`${id}-${max}`} className="dm-etiquette">Nombre</label>
      <input id={`${id}-${max}`} className="champ" name="valeur" type="number" min={b.min} max={max} step={1} required aria-describedby={`${id}-${max}-aide`} />
      <p id={`${id}-${max}-aide`} className="caption secondaire marge-nulle">De {b.min} à {max}.</p>
    </div>
  );
  return (
    <div className="carte" data-reglage={cle} data-plafond-base>
      <h3 className="display-sm" title={cle}>{nom(cle)}</h3>
      <Marqueur famille={n === null ? 'etat-echec' : 'etat-envoi'}>{n === null ? 'illisible : rien ne part seul' : String(n)}{r.brute === null ? ' (par défaut)' : ''}</Marqueur>
      <p className="secondaire marge-nulle">Au-delà, la question reçoit la réponse d’attente et la demande vous revient ; le compte du jour repart à minuit, heure de Paris.</p>
      {n !== null && n > b.min && (
        <form action={changer} className="rg-form" data-cle={cle} data-sens="baisser">
          <input type="hidden" name="cle" value={cle} />
          {champ(n - 1)}
          <Case effet="Je confirme : moins de réponses partent seules ; ce changement est journalisé à mon nom." />
          <button type="submit" className="bouton bouton-secondaire">Baisser</button>
        </form>
      )}
      {role !== 'admin' ? <Reserve quoi="Monter la limite" />
        : <Panneau cle={cle} ouvrir="Changer la limite…" bouton="Fixer la limite" champ={champ(b.max)}
          effet={`Dans cette limite, les réponses tirées de ce que le service sait partent seules quand leur position est automatique (de ${b.min} à ${b.max}).`} />}
    </div>
  );
}

function CartePreuve({ cle, r, role }: { cle: string; r: ReglageAffiche; role: Role }) {
  const oui = r.effective === 'oui';
  return (
    <div className="carte" data-reglage={cle}>
      <h3 className="display-sm" title={cle}>{nom(cle)}</h3>
      <Marqueur famille={r.effective === null ? 'etat-echec' : oui ? 'etat-envoi' : 'etat-ombre'}>{r.effective === null ? 'illisible' : oui ? 'prouvé' : 'non prouvé'}</Marqueur>
      <p className="secondaire marge-nulle">{PREUVE_TEXTE[cle]}</p>
      {role !== 'admin' ? <Reserve quoi="Preuve" /> : oui
        ? <Panneau cle={cle} valeur="non" ouvrir="Retirer la preuve…" bouton="Retirer la preuve" effet="Le service ne fait plus cet appel lui-même : une personne s’en charge de nouveau." />
        : <Panneau cle={cle} valeur="oui" ouvrir="Poser la preuve…" bouton="Poser la preuve" effet={PREUVE_EFFET[cle]!} />}
    </div>
  );
}

// H13, fin : renvoi après une perte confirmée par Futurlog (réglage protégé : administration, panneau, journalisé). Fermé : seul le constat d'une erreur
// de préparation prépare un renvoi (store/gestes.ts preparerRenvoiReel, core/gestes.ts conclureRenvoi).
function CarteRenvoiPerte({ r, role }: { r: ReglageAffiche; role: Role }) {
  const oui = r.effective === 'oui';
  return (
    <div className="carte" data-reglage={CLE_RENVOI_APRES_PERTE}>
      <h3 className="display-sm" title={CLE_RENVOI_APRES_PERTE}>{nom(CLE_RENVOI_APRES_PERTE)}</h3>
      <Marqueur famille={r.effective === null ? 'etat-echec' : oui ? 'etat-attention' : 'etat-ombre'}>{r.effective === null ? 'illisible : fermé' : oui ? 'ouvert' : 'fermé'}{r.brute === null ? ' (par défaut)' : ''}</Marqueur>
      <p className="secondaire marge-nulle">{oui
        ? 'Quand Futurlog confirme la perte d’un colis, une personne peut préparer un renvoi depuis la page de la demande ; il suit la position du renvoi.'
        : 'Fermé : un colis perdu ne donne lieu à aucun renvoi préparé par le service ; seul le renvoi après une erreur de préparation est proposé.'}</p>
      {role !== 'admin' ? <Reserve quoi="Renvoi après une perte" /> : oui
        ? <Panneau cle={CLE_RENVOI_APRES_PERTE} valeur="non" ouvrir="Fermer…" bouton="Fermer" effet="Plus aucun renvoi n’est préparé après une perte ; les fiches déjà préparées restent à leur place." />
        : <Panneau cle={CLE_RENVOI_APRES_PERTE} valeur="oui" ouvrir="Ouvrir…" bouton="Ouvrir"
          effet="Quand une personne dit que Futurlog confirme la perte, un renvoi gratuit est préparé ; il part selon la position du renvoi (à confirmer ou automatique, dans ses limites)." />}
    </div>
  );
}

function CarteArret({ r, role }: { r: ReglageAffiche; role: Role }) {
  const ouvert = r.effective !== 'ferme';
  return (
    <div className="carte" data-reglage={CLE_DISJONCTEUR_GESTES}>
      <h3 className="display-sm" title={CLE_DISJONCTEUR_GESTES}>{nom(CLE_DISJONCTEUR_GESTES)}</h3>
      <Marqueur famille={r.effective === null ? 'etat-echec' : ouvert ? 'etat-echec' : 'etat-envoi'}>{r.effective === null ? 'illisible' : ouvert ? 'ouvert : rien ne part seul' : 'fermé'}{r.brute === null ? ' (par défaut)' : ''}</Marqueur>
      <p className="secondaire marge-nulle">Ouvert, aucune action automatique ne part ; les fiches attendent un clic. L’équipe peut l’ouvrir ; seule l’administration le referme.</p>
      {ouvert
        ? (role === 'admin' ? <Simple cle={CLE_DISJONCTEUR_GESTES} valeur="ferme" bouton="Refermer" arret={false} verifie="J’ai vérifié les dernières actions et leurs plafonds."
          effet="les actions en position automatique peuvent de nouveau partir seules" /> : <Reserve quoi="Refermer" />)
        : <Simple cle={CLE_DISJONCTEUR_GESTES} valeur="ouvert" bouton="Ouvrir l’arrêt de sûreté" arret effet="plus aucune action automatique ne part" />}
    </div>
  );
}

export function SectionActions({ r, role, faits }: { r: Readonly<Record<string, ReglageAffiche>>; role: Role; faits: FaitsReglages | null }) {
  const f: FaitsReglages = faits ?? { aujourdhui: {}, versionApi: null, compteIllisible: true };
  return (
    <div className="rg-actions-reglees">
      {faits === null && <p className="message-etat etat-attention marge-nulle">Les comptes du jour et la version de l’API n’ont pas pu être lus : les cartes le disent.</p>}
      <div className="cartes rg-cartes">{ACTIONS_CARTES.map((a) => <CarteActionReglee key={a} c={carteAction(a, r, f)} role={role} />)}</div>
      <h3 className="display-sm marge-nulle" id="titre-plafonds">Plafonds</h3>
      <div className="cartes rg-cartes">
        {CLES_PLAFONDS.filter((k) => r[k] !== undefined).map((k) => <CartePlafond key={k} cle={k} r={r[k]!} role={role} />)}
        {CLES_PLAFONDS_BASE.filter((k) => r[k] !== undefined).map((k) => <CartePlafondBase key={k} cle={k} r={r[k]!} role={role} />)}
      </div>
      <h3 className="display-sm marge-nulle" id="titre-preuves">Preuves du premier appel</h3>
      <div className="cartes rg-cartes">
        {CLES_PREUVES_LISTE.filter((k) => r[k] !== undefined).map((k) => <CartePreuve key={k} cle={k} r={r[k]!} role={role} />)}
        {r[CLE_DISJONCTEUR_GESTES] !== undefined && <CarteArret r={r[CLE_DISJONCTEUR_GESTES]} role={role} />}
        {r[CLE_RENVOI_APRES_PERTE] !== undefined && <CarteRenvoiPerte r={r[CLE_RENVOI_APRES_PERTE]} role={role} />}
        <div className="carte" data-version-api><h3 className="display-sm">Version de l’API Shopify</h3><p className="secondaire marge-nulle">{phraseVersionApi(f.versionApi)}</p></div>
      </div>
    </div>
  );
}
