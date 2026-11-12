// Éléments d'affichage partagés par les pages de lecture (docs/design.md §7) : marqueurs d'état, dates de Paris, libellés en clair,
// tableau des décisions, pagination, états vides et squelettes. Composants serveur, aucune lecture de la base ici : les pages lisent par
// store/tableau.ts. Les tables de libellés et de statuts vivent dans lib/libelles.ts (testées) ; ce module les rend.
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { ModePassage, StatutEnvoi, StatutPassage } from '../../store/schema.ts';
import type { LigneFile } from '../../store/tableau.ts';
import { MODE_PASSAGE, STATUT_ENVOI, STATUT_PASSAGE, libelleIntention, libelleMotif, libelleReponse, minusculeInitiale } from './libelles.ts';
import type { Famille, Statut } from './libelles.ts';

export type { Famille, Statut } from './libelles.ts';
export { STATUTS, STATUT_PASSAGE, statut } from './libelles.ts';

const formatDate = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });
export const dateParis = (d: Date): string => formatDate.format(d);

// Âge d'une ligne : minutes, heures ou jours entiers.
export function age(d: Date, maintenant: Date): string {
  const min = Math.max(0, Math.floor((maintenant.getTime() - d.getTime()) / 60_000));
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.floor(min / 60)} h`;
  return `${Math.floor(min / 1440)} j`;
}

export function Marqueur({ famille, children, titre }: { famille: Famille; children: ReactNode; titre?: string }) {
  return <span className={`marqueur ${famille}`} title={titre}><span className="pastille" aria-hidden="true" />{children}</span>;
}

export const StatutMarqueur = ({ s }: { s: Statut }) => <Marqueur famille={s.famille}>{s.libelle}</Marqueur>;

// Compatibilité : tables d'origine, désormais tirées de lib/libelles.ts.
export const ENVOI: Record<StatutEnvoi, Statut> = STATUT_ENVOI;
export const FAMILLE_MODE: Record<ModePassage, Famille> = { ombre: 'etat-ombre', brouillon: 'etat-brouillon', envoi: 'etat-envoi' };
// Mode lu en base (chaîne libre ou illisible) : famille du mode connu, échec si illisible.
export const familleMode = (mode: string | null | undefined): Famille =>
  mode === null || mode === undefined ? 'etat-echec' : Object.hasOwn(FAMILLE_MODE, mode) ? FAMILLE_MODE[mode as ModePassage] : 'etat-ombre';

export const StatutPassageMarqueur = ({ statut }: { statut: StatutPassage }) => <StatutMarqueur s={STATUT_PASSAGE[statut]} />;
export const ModeMarqueur = ({ mode }: { mode: ModePassage }) => <StatutMarqueur s={MODE_PASSAGE[mode]} />;

// Valeur absente : écrite moins fort que les valeurs (caption, couleur body), jamais laissée vide.
export const Vide = ({ children = 'aucun' }: { children?: ReactNode }) => <span className="vide">{children}</span>;

// Motif d'une décision : la phrase en clair, le code en infobulle ; un motif hors des tables s'affiche par son code.
export function Motif({ motif, regle }: { motif: string; regle?: string }) {
  const l = libelleMotif(motif);
  const titre = regle === undefined ? motif : `${motif} · ${regle}`;
  return l === null ? <span className="code" title={regle}>{motif}</span> : <span title={titre}>{l}</span>;
}

// Intentions A et B (classifieurs) : une seule si elles concordent, la lecture de B en marqueur d'attention si elles divergent.
function Intentions({ a, b }: { a: string | null; b: string | null }) {
  if (a === null && b === null) return <Vide>sans classification</Vide>;
  const nom = (i: string | null) => (i === null ? 'aucune' : libelleIntention(i) ?? i);
  const titre = `A : ${a ?? 'aucune'} · B : ${b ?? 'aucune'}`;
  if (a === b) return <span title={titre}>{nom(a)}</span>;
  return (
    <span className="intentions" title={titre}>
      <span>{nom(a)}</span>
      <Marqueur famille="etat-attention">B : {minusculeInitiale(nom(b))}</Marqueur>
    </span>
  );
}

// Réponse : le modèle (« Modèle T1 », nom du fichier en infobulle) ou la route en clair ; la route du jour quand elle diffère (T2 bloqué).
function Reponse({ d }: { d: LigneFile }) {
  return (
    <span className="intentions">
      <span title={d.modele ?? d.route}>{libelleReponse(d.route, d.codeMessage)}</span>
      {d.routeAujourdhui !== d.route && <Marqueur famille="etat-attention" titre={d.routeAujourdhui}>aujourd&apos;hui : {minusculeInitiale(libelleReponse(d.routeAujourdhui, null))}</Marqueur>}
    </span>
  );
}

export const LienDossier = ({ id }: { id: number | null }) => (id === null ? <Vide /> : <Link href={`/dossiers/${id}`} className="code">n°&nbsp;{id}</Link>);

// Tableau des décisions (file des e-mails, décisions d'un passage). Une ligne par décision : le message en clair d'abord (motif et règle
// en infobulle, fil en infobulle sur la table et en caption dans la carte), puis la lecture, la réponse et l'envoi. Sous 1300 px, une
// carte de trois rangées : date et dossier, message, marqueurs.
export function TableauDecisions({ lignes, legende }: { lignes: LigneFile[]; legende: string }) {
  return (
    <div className="tableau-cadre">
      <table className="empilable tableau-decisions">
        <caption className="masque">{legende}</caption>
        <thead>
          <tr><th>Date</th><th>Message</th><th>Demande</th><th>Réponse</th><th>Envoi</th><th>Dossier</th></tr>
        </thead>
        <tbody>
          {lignes.map((d) => (
            <tr key={d.id} data-decision={d.id}>
              <td data-libelle="Date" className="code td-date">{dateParis(d.decideLe)}</td>
              <td data-libelle="Message" className="td-message" title={`fil ${d.filId}`}>
                <span className="intentions">
                  <Motif motif={d.motif} regle={d.regle} />
                  {d.urgente && <Marqueur famille="etat-echec">urgente</Marqueur>}
                  <span className="caption td-fil">fil&nbsp;{d.filId}</span>
                </span>
              </td>
              <td data-libelle="Demande" className="td-marque"><Intentions a={d.intentionA} b={d.intentionB} /></td>
              <td data-libelle="Réponse" className="td-marque"><Reponse d={d} /></td>
              <td data-libelle="Envoi" className="td-marque">{d.envoi === null ? <Vide /> : <StatutMarqueur s={STATUT_ENVOI[d.envoi]} />}</td>
              <td data-libelle="Dossier" className="td-dossier"><LienDossier id={d.dossierId} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Pagination par curseur : « Page suivante » quand la page est pleine, « Retour au début » dès la deuxième page.
export function Pagination({ premiere, suivante }: { premiere: string | null; suivante: string | null }) {
  if (premiere === null && suivante === null) return null;
  return (
    <nav className="pagination" aria-label="Pages">
      {premiere !== null && <Link href={premiere} className="bouton bouton-secondaire">Retour au début</Link>}
      {suivante !== null && <Link href={suivante} className="bouton bouton-secondaire">Page suivante</Link>}
    </nav>
  );
}

// État vide (docs/design.md §7) : « page » quand toute la page est vide (boîte, 48 px de marge, une action au plus), « ligne » pour une
// sous-section ou un tableau vide (une phrase dans le cadre, 16 px de marge).
export function EtatVide({ children, variante = 'page', action }: { children: ReactNode; variante?: 'page' | 'ligne'; action?: ReactNode }) {
  return (
    <div className={variante === 'page' ? 'etat-vide' : 'etat-vide-ligne'}>
      <p>{children}</p>
      {action}
    </div>
  );
}

// Squelettes de chargement (docs/design.md §8), calqués sur la page : cartes de mesure, puis tableau. Immobiles si prefers-reduced-motion.
export function Squelette({ lignes = 6, hauteur = 40 }: { lignes?: number; hauteur?: number }) {
  return (
    <div className="squelette-pile" aria-busy="true" aria-label="Chargement">
      {Array.from({ length: lignes }, (_, i) => <div key={i} className="squelette" style={{ height: hauteur }} />)}
    </div>
  );
}

export function SqueletteCartes({ cartes = 4 }: { cartes?: number }) {
  return (
    <div className="cartes" aria-busy="true" aria-label="Chargement des mesures">
      {Array.from({ length: cartes }, (_, i) => <div key={i} className="carte squelette-carte"><span className="squelette" /><span className="squelette" /></div>)}
    </div>
  );
}

export function SqueletteTableau({ lignes = 8, filtres = false }: { lignes?: number; filtres?: boolean }) {
  return (
    <div className="squelette-pile" aria-busy="true" aria-label="Chargement du tableau">
      {filtres && <div className="squelette squelette-filtres" />}
      <div className="tableau-cadre squelette-tableau">
        <div className="squelette squelette-tete" />
        {Array.from({ length: lignes }, (_, i) => <div key={i} className="squelette-ligne"><span className="squelette" /></div>)}
      </div>
    </div>
  );
}

// En-tête de page : fil d'Ariane facultatif (« Passages / n° 1 »), titre, phrase.
export function EnTete({ titre, phrase, ariane }: { titre: string; phrase?: string; ariane?: { href: string; libelle: string }[] }) {
  return (
    <header className="entete-page">
      {ariane && ariane.length > 0 && (
        <nav aria-label="Fil d'Ariane" className="ariane">
          <ol>
            {ariane.map((a) => <li key={a.href}><Link href={a.href}>{a.libelle}</Link></li>)}
            <li aria-current="page">{titre}</li>
          </ol>
        </nav>
      )}
      <h1 className="display-md">{titre}</h1>
      {phrase && <p className="secondaire marge-nulle">{phrase}</p>}
    </header>
  );
}
