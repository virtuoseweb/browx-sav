// Gabarits de /reglages (conception `h12/reglages-h13.md` §5, maquette `reglages.html`) : rangée, contrôle à positions de Simon, panneau de
// confirmation (ouvert par :target, rien n'est posté avant « Oui, … »), geste confirmé de l'équipe, champ de valeur, retour d'un changement. Props
// pures, aucune lecture. Chaque formulaire poste l'ancre (`a`), jamais la clé ; l'action serveur la traduit (commandes-reglages.ts).
import type { ReactNode } from 'react';
import { Marqueur } from '../../../lib/affichage.tsx';
import type { Famille } from '../../../lib/affichage.tsx';
import { REGLAGES_EQUIPE } from '../../../lib/vocabulaire-equipe.ts';
import { RetourFocus } from './retour-focus.tsx';

export type Action = (f: FormData) => void | Promise<void>;
export const AUCUNE_MESURE = 'Aucune mesure n’est affichée pour ce changement : il se fait sur votre seule décision.';
export const CASE_PANNEAU = 'J’ai lu ce qui partira seul.';
export const CASE_PANNEAU_ARRET = 'J’ai lu ce que ce changement arrête.';
// Fragment d'une valeur dans l'identifiant du panneau (« » : vide).
export const fragment = (valeur: string): string => (valeur === '' ? 'vide' : valeur.replace(/[^a-z0-9]+/gi, '-'));
export const idPanneau = (ancre: string, valeur: string): string => `confirmer-${ancre}-${fragment(valeur)}`;
// Typographie française au rendu (phrases venues du code, core compris) : espace insécable avant ; : ? ! » et après «, pour qu'aucune ponctuation
// ne commence une ligne.
export const typo = (t: string): string => t.replace(/ ([;:?!»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');

// Sous-rangées (`sous`) : pleine largeur sous le texte et le geste de la rangée, après ses panneaux (un panneau s'ouvre sous le geste qui l'appelle).
// `retour` : message d'un changement de cette rangée, juste sous son état (la redirection mène à `#r-<ancre>`).
export function Rangee({ ancre, titre, titreInfobulle, etat, filet, controle, panneaux, sous, retour, children }: {
  ancre: string; titre: string; titreInfobulle?: string; etat?: ReactNode; filet?: boolean; controle?: ReactNode; panneaux?: ReactNode; sous?: ReactNode;
  retour?: ReactNode; children?: ReactNode;
}) {
  return (
    <li className={`rg-rangee${filet ? ' rg-filet' : ''}`} id={`r-${ancre}`} data-r={ancre}>
      <div className="rg-rangee-texte">
        <div className="rg-rangee-tete">
          <h3 className="carte-libelle rg-rangee-titre" title={titreInfobulle}>{titre}</h3>
          {etat}
          {filet && <span className="masque">, part sans votre clic</span>}
        </div>
        {retour}
        {children}
      </div>
      {controle !== undefined && controle !== null && <div className="rg-rangee-geste">{controle}</div>}
      {panneaux}
      {sous}
    </li>
  );
}

// Sous-rangée d'une rangée (renvoi après une perte, fiches remboursées, destinataires, pause d'un sujet) : sa propre ancre, jamais une seconde rangée.
export function SousRangee({ ancre, titre, titreInfobulle, etat, controle, panneaux, retour, children }: {
  ancre: string; titre: string; titreInfobulle?: string; etat?: ReactNode; controle?: ReactNode; panneaux?: ReactNode; retour?: ReactNode; children?: ReactNode;
}) {
  return (
    <div className="rg-sous" id={`r-${ancre}`} data-r={ancre}>
      <div className="rg-sous-texte">
        <div className="rg-sous-tete">
          <p className="rg-sous-titre" title={titreInfobulle}>{titre}</p>
          {etat}
        </div>
        {retour}
        {children}
      </div>
      {controle !== undefined && controle !== null && <div className="rg-sous-geste">{controle}</div>}
      {panneaux}
    </div>
  );
}

// État d'une rangée : marqueur, « (par défaut) » en légende quand la clé est absente.
export function Etat({ famille, mot, parDefaut }: { famille: Famille; mot: string; parDefaut?: boolean }) {
  return (
    <span className="rg-etat">
      <Marqueur famille={famille}>{mot}</Marqueur>
      {parDefaut === true && <span className="caption secondaire">{REGLAGES_EQUIPE.parDefaut}</span>}
    </span>
  );
}
export const ILLISIBLE_REGLAGE = 'Je n’arrive pas à lire ce réglage : par prudence, rien ne part.';

// Contrôle à positions (Simon) : la courante en texte, chaque autre en lien vers son panneau de confirmation.
export function Positions({ ancre, libelle, valeurs, courante }: {
  ancre: string; libelle: string; valeurs: readonly { valeur: string; mot: string }[]; courante: string | null;
}) {
  return (
    <div className="rg-positions" role="group" aria-label={`${libelle} : position`} style={{ ['--n' as string]: valeurs.length }}>
      {valeurs.map((v) => (v.valeur === courante
        ? <span key={v.valeur} className="rg-seg rg-seg-courant" aria-current="true">{v.mot}</span>
        : <a key={v.valeur} className="rg-seg" href={`#${idPanneau(ancre, v.valeur)}`}>{v.mot}</a>))}
    </div>
  );
}

// Panneau de confirmation d'une position (ou d'une valeur saisie) : ouvert par :target. Écriture protégée : titre « Ce qui partira seul », effet
// calculé sur les réglages du moment, case visible et obligatoire (`panneau`). Fermeture d'une pause : case de vérification (`verifie`).
export function Panneau({ ancre, valeur, effet, oui, action, protege, verifie, arret, arrete, champ, nom, titre }: {
  ancre: string; valeur: string | null; effet: string; oui: string; action: Action; protege: boolean; verifie?: string; arret?: boolean; champ?: ReactNode;
  nom?: string; // rangée du panneau, nommée dans le titre (le panneau s'ouvre parfois loin de son titre)
  arrete?: boolean; // écriture protégée qui arrête (couper, retirer une preuve) : le titre nomme ce qui s'arrête, pas ce qui partira
  titre?: string; // titre propre (périmètre : « ce qui change », ni un départ ni un arrêt)
}) {
  const id = idPanneau(ancre, valeur ?? 'saisie');
  const suite = titre ?? (arrete === true ? 'ce que ce changement arrête' : 'ce qui partira seul');
  return (
    <form action={action} className={`rg-conf${arret === true ? ' rg-conf-arret' : ''}${protege ? ' rg-conf-protege' : ''}`} id={id} tabIndex={-1} aria-labelledby={`${id}-effet`}>
      <input type="hidden" name="a" value={ancre} />
      {valeur !== null && <input type="hidden" name="valeur" value={valeur} />}
      <input type="hidden" name="confirme" value="oui" />
      {protege && <p className="rg-conf-titre">{nom === undefined ? suite.replace(/^./, (x) => x.toLocaleUpperCase('fr-FR')) : `${nom}\u00a0: ${suite}`}</p>}
      <p className="marge-nulle" id={`${id}-effet`} data-effet>{typo(effet)}</p>
      {protege && <p className="caption secondaire marge-nulle">{AUCUNE_MESURE}</p>}
      {champ}
      {protege && <Case name="panneau" texte={titre !== undefined ? `J’ai lu ${titre}.` : arrete === true ? CASE_PANNEAU_ARRET : CASE_PANNEAU} />}
      {verifie !== undefined && <Case name="verifie" texte={verifie} />}
      <div className="rg-conf-actions">
        <button type="submit" className={`bouton ${arret === true ? 'bouton-destructif' : 'bouton-secondaire'}`}>{oui}</button>
        <a className="bouton bouton-secondaire" href={`#r-${ancre}`}>{REGLAGES_EQUIPE.annuler}</a>
      </div>
    </form>
  );
}

export function Case({ name, texte, coche }: { name: string; texte: string; coche?: boolean }) {
  return (
    <label className="rg-case">
      <input type="checkbox" name={name} value="oui" required defaultChecked={coche === true ? true : undefined} />
      <span>{typo(texte)}</span>
    </label>
  );
}

// Geste de l'équipe : le bouton ouvre la phrase qui nomme l'effet, « Oui, … » envoie (confirme=oui, revérifié par le magasin). Sans JavaScript.
export function GesteConfirme({ ancre, valeur, bouton, oui, effet, destructif, action }: {
  ancre: string; valeur: string; bouton: string; oui: string; effet: string; destructif: boolean; action: Action;
}) {
  return (
    <details className="rg-geste" data-geste={ancre}>
      <summary className={`bouton ${destructif ? 'bouton-destructif' : 'bouton-secondaire'}`}>
        <span className="rg-geste-ferme">{bouton}</span>
        <span className="rg-geste-ouvert">{REGLAGES_EQUIPE.annuler}</span>
      </summary>
      <form action={action} className={`rg-confirmation${destructif ? ' rg-confirmation-arret' : ''}`}>
        <input type="hidden" name="a" value={ancre} />
        <input type="hidden" name="valeur" value={valeur} />
        <input type="hidden" name="confirme" value="oui" />
        <p className="marge-nulle">{typo(effet)}</p>
        <button type="submit" className={`bouton ${destructif ? 'bouton-destructif' : 'bouton-secondaire'}`}>{oui}</button>
      </form>
    </details>
  );
}

// Champ de valeur : « Changer » ouvre le champ aux bornes de l'inventaire, la phrase d'effet et « Enregistrer ». Un plafond d'argent se saisit en
// euros (champ `euros`, converti par l'action serveur). Écriture protégée : la case « J'ai lu ce qui partira seul » s'ajoute.
export function ChampValeur({ ancre, libelle, bornes, actuelle, effet, protege, euros, action, bouton = 'Changer' }: {
  ancre: string; libelle: string; bornes: { min: number; max: number }; actuelle: string | null; effet: string; protege: boolean; euros?: { min: string; max: string };
  action: Action; bouton?: string;
}) {
  const id = `champ-${ancre}`;
  return (
    <details className="rg-geste" data-champ={ancre}>
      <summary className="bouton bouton-secondaire">
        <span className="rg-geste-ferme">{bouton}</span>
        <span className="rg-geste-ouvert">{REGLAGES_EQUIPE.annuler}</span>
      </summary>
      <form action={action} className="rg-confirmation">
        <input type="hidden" name="a" value={ancre} />
        <input type="hidden" name="confirme" value="oui" />
        {protege && <p className="rg-conf-titre">Ce qui partira seul</p>}
        <label className="rg-champ" htmlFor={id}>
          <span className="rg-etiquette">{libelle}</span>
          {euros !== undefined
            ? <input id={id} className="champ" name="euros" inputMode="decimal" required pattern="[0-9 ]{1,9}([,.][0-9]{1,2})?" aria-describedby={`${id}-aide`} />
            : <input id={id} className="champ" name="valeur" type="number" inputMode="numeric" min={bornes.min} max={bornes.max} step={1} required
              defaultValue={actuelle ?? undefined} aria-describedby={`${id}-aide`} />}
          <span className="caption secondaire" id={`${id}-aide`}>{euros !== undefined ? `De ${euros.min} à ${euros.max}.` : `De ${bornes.min} à ${bornes.max}.`}</span>
        </label>
        <p className="marge-nulle" data-effet>{typo(effet)}</p>
        {protege && <p className="caption secondaire marge-nulle">{AUCUNE_MESURE}</p>}
        {protege && <Case name="panneau" texte={CASE_PANNEAU} />}
        <button type="submit" className="bouton bouton-secondaire">Enregistrer</button>
      </form>
    </details>
  );
}

// Retour d'un changement, en tête de la section de la rangée : refus en alerte, fait ou inchangé en statut ; focus posé dessus.
export function MessageReglage({ texte, famille, alerte, code }: { texte: string; famille: Famille; alerte: boolean; code?: string }) {
  return <RetourFocus className={`rg-message ${famille}`} role={alerte ? 'alert' : 'status'} code={code}>{typo(texte)}</RetourFocus>;
}
