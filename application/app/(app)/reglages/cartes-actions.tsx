// H13, lot A : réglages des actions du service dans « Détails techniques » de /reglages (administration), dans le style des cartes existantes.
// Une carte par action (annulation, changement d'adresse, renvoi, remboursement, réponse tirée de ce que le service sait) : sa position, l'effet réel
// en évidence (lib/actions-reglages.ts carteAction → core/gestes.ts effetReel, la porte de l'exécuteur), ce qui l'accompagne, « Couper » (aussi pour
// l'équipe), « Préparer puis confirmer » (administration) et, seulement là où l'exécuteur sait agir seul, le panneau « Ce qui partira seul »
// (administration, case `panneau` exigée par le magasin : panneau_requis). Puis les plafonds, les preuves du premier appel, l'arrêt de sûreté des
// actions et la version de l'API Shopify. Chaque formulaire passe par changer (commandes-reglages.ts → changerReglage, journalisé).
import type { ReactNode } from 'react';
import { Marqueur } from '../../../lib/affichage.tsx';
import type { Famille } from '../../../lib/affichage.tsx';
import {
  ACTIONS_CARTES, carteAction, phraseVersionApi, plafondSansEffet, preuveSansEffet, PREUVE_EFFET, PREUVE_TEXTE, SANS_EFFET_PLAFOND, SANS_EFFET_PREUVE,
} from '../../../lib/actions-reglages.ts';
import type { CarteAction, FaitsReglages } from '../../../lib/actions-reglages.ts';
import { libelleCleJournal } from '../../../lib/journal-reglages.ts';
import { CLES_PLAFONDS, CLES_PREUVES_LISTE, CLE_DISJONCTEUR_GESTES, PLAFONDS } from '../../../../core/gestes-positions.ts';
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
      {c.autoIndisponible !== null && <p className="caption secondaire marge-nulle" data-auto-indisponible>{c.autoIndisponible}</p>}
    </div>
  );
}

const valeurPlafond = (cle: string, v: string | null): string =>
  v === null ? 'illisible' : v === 'aucun' ? 'aucun plafond' : argent(cle) ? euros(Number(v)) : v;

function CartePlafond({ cle, r, role }: { cle: string; r: ReglageAffiche; role: Role }) {
  const b = PLAFONDS[cle]!;
  const v = r.effective;
  const sans = v === null || v === 'aucun';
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
      <p className="secondaire marge-nulle">{plafondSansEffet(cle) ? SANS_EFFET_PLAFOND : sans
        ? 'Sans plafond, rien ne part seul : chaque fiche automatique attend un clic.'
        : 'Au-delà, la fiche suivante attend un clic ; le compte repart à minuit, heure de Paris.'}</p>
      {plafondSansEffet(cle) ? null : role !== 'admin' ? <Reserve quoi="Fixer le plafond" /> : (
        <>
          <Panneau cle={cle} ouvrir={sans ? 'Fixer le plafond…' : 'Changer le plafond…'} bouton="Fixer le plafond" champ={champ}
            effet="Dans la limite de ce plafond, les actions en position automatique partent seules, sans clic de l’équipe." />
          {!sans && <Panneau cle={cle} valeur="aucun" ouvrir="Retirer le plafond…" bouton="Retirer le plafond"
            effet="Plus rien ne part seul pour cette action : chaque fiche automatique attendra un clic." />}
        </>
      )}
    </div>
  );
}

function CartePreuve({ cle, r, role }: { cle: string; r: ReglageAffiche; role: Role }) {
  const oui = r.effective === 'oui';
  return (
    <div className="carte" data-reglage={cle}>
      <h3 className="display-sm" title={cle}>{nom(cle)}</h3>
      <Marqueur famille={r.effective === null ? 'etat-echec' : oui ? 'etat-envoi' : 'etat-ombre'}>{r.effective === null ? 'illisible' : oui ? 'prouvé' : 'non prouvé'}</Marqueur>
      <p className="secondaire marge-nulle">{preuveSansEffet(cle) ? SANS_EFFET_PREUVE : PREUVE_TEXTE[cle]}</p>
      {preuveSansEffet(cle) ? null : role !== 'admin' ? <Reserve quoi="Preuve" /> : oui
        ? <Panneau cle={cle} valeur="non" ouvrir="Retirer la preuve…" bouton="Retirer la preuve" effet="Le service ne fait plus cet appel lui-même : une personne s’en charge de nouveau." />
        : <Panneau cle={cle} valeur="oui" ouvrir="Poser la preuve…" bouton="Poser la preuve" effet={PREUVE_EFFET[cle]!} />}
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
      <div className="cartes rg-cartes">{CLES_PLAFONDS.filter((k) => r[k] !== undefined).map((k) => <CartePlafond key={k} cle={k} r={r[k]!} role={role} />)}</div>
      <h3 className="display-sm marge-nulle" id="titre-preuves">Preuves du premier appel</h3>
      <div className="cartes rg-cartes">
        {CLES_PREUVES_LISTE.filter((k) => r[k] !== undefined).map((k) => <CartePreuve key={k} cle={k} r={r[k]!} role={role} />)}
        {r[CLE_DISJONCTEUR_GESTES] !== undefined && <CarteArret r={r[CLE_DISJONCTEUR_GESTES]} role={role} />}
        <div className="carte" data-version-api><h3 className="display-sm">Version de l’API Shopify</h3><p className="secondaire marge-nulle">{phraseVersionApi(f.versionApi)}</p></div>
      </div>
    </div>
  );
}
