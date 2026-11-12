// Éléments d'affichage partagés par les pages de lecture (docs/design.md §7) : marqueurs d'état, dates de Paris, tableau des décisions,
// pagination, squelettes. Composants serveur, aucune lecture de la base ici : les pages lisent par store/tableau.ts.
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { ModePassage, StatutEnvoi, StatutPassage } from '../../store/schema.ts';
import type { LigneFile } from '../../store/tableau.ts';

const formatDate = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });
export const dateParis = (d: Date): string => formatDate.format(d);

// Âge d'une ligne : minutes, heures ou jours entiers.
export function age(d: Date, maintenant: Date): string {
  const min = Math.max(0, Math.floor((maintenant.getTime() - d.getTime()) / 60_000));
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.floor(min / 60)} h`;
  return `${Math.floor(min / 1440)} j`;
}

// Familles des États du SAV (docs/design.md §7) : la couleur ne porte jamais l'information seule, le libellé est toujours écrit.
export type Famille = 'etat-ombre' | 'etat-brouillon' | 'etat-envoi' | 'etat-attention' | 'etat-echec' | 'etat-clos';

export function Marqueur({ famille, children }: { famille: Famille; children: ReactNode }) {
  return <span className={`marqueur ${famille}`}><span className="pastille" aria-hidden="true" />{children}</span>;
}

export const STATUT_PASSAGE: Record<StatutPassage, { libelle: string; famille: Famille }> = {
  reussi: { libelle: 'réussi', famille: 'etat-envoi' },
  echec: { libelle: 'en échec', famille: 'etat-echec' },
  en_cours: { libelle: 'en cours', famille: 'etat-attention' },
};

export const FAMILLE_MODE: Record<ModePassage, Famille> = { ombre: 'etat-ombre', brouillon: 'etat-brouillon', envoi: 'etat-envoi' };

export const ENVOI: Record<StatutEnvoi, { libelle: string; famille: Famille }> = {
  planifie: { libelle: 'planifié', famille: 'etat-brouillon' },
  prevu: { libelle: 'en cours d\'envoi', famille: 'etat-brouillon' },
  envoye: { libelle: 'envoyé', famille: 'etat-envoi' },
  ambigu: { libelle: 'ambigu', famille: 'etat-attention' },
  echec: { libelle: 'refusé', famille: 'etat-echec' },
  annule: { libelle: 'annulé', famille: 'etat-clos' },
};

export function StatutPassageMarqueur({ statut }: { statut: StatutPassage }) {
  const s = STATUT_PASSAGE[statut];
  return <Marqueur famille={s.famille}>{s.libelle}</Marqueur>;
}

export const ModeMarqueur = ({ mode }: { mode: ModePassage }) => <Marqueur famille={FAMILLE_MODE[mode]}>{mode}</Marqueur>;

// Intentions A et B (classifieurs) : concordance écrite en clair, l'écart en famille attention.
function Intentions({ a, b }: { a: string | null; b: string | null }) {
  if (a === null && b === null) return <span className="secondaire">sans classification</span>;
  const concordent = a === b;
  return (
    <span className="intentions">
      <span className="code">{a ?? 'aucune'}</span>
      {!concordent && <span className="code">{b ?? 'aucune'}</span>}
      <Marqueur famille={concordent ? 'etat-ombre' : 'etat-attention'}>{concordent ? 'A = B' : 'A ≠ B'}</Marqueur>
    </span>
  );
}

// Route : celle du routeur, et celle du jour quand elle diffère (décision bloquée aujourd'hui, ex. T2).
function RouteDecision({ d }: { d: LigneFile }) {
  return (
    <span className="intentions">
      <span className="code">{d.route}</span>
      {d.routeAujourdhui !== d.route && <Marqueur famille="etat-attention">aujourd&apos;hui : {d.routeAujourdhui}</Marqueur>}
    </span>
  );
}

const LienDossier = ({ id }: { id: number | null }) => (id === null ? <span className="secondaire">aucun</span> : <Link href={`/dossiers/${id}`} className="code">#{id}</Link>);

// Tableau des décisions (file des e-mails, décisions d'un passage). Chaque cellule porte son libellé pour l'empilement sur téléphone.
export function TableauDecisions({ lignes, legende }: { lignes: LigneFile[]; legende: string }) {
  return (
    <div className="tableau-cadre">
      <table className="empilable">
        <caption className="masque">{legende}</caption>
        <thead>
          <tr>
            <th>Date</th><th>Fil</th><th>Intention A et B</th><th>Route</th><th>Motif</th><th>Règle</th><th>Modèle prévu</th><th>Envoi</th><th>Dossier</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((d) => (
            <tr key={d.id} data-decision={d.id}>
              <td data-libelle="Date" className="code">{dateParis(d.decideLe)}</td>
              <td data-libelle="Fil" className="code identifiant">{d.filId}</td>
              <td data-libelle="Intentions"><Intentions a={d.intentionA} b={d.intentionB} /></td>
              <td data-libelle="Route"><RouteDecision d={d} /></td>
              <td data-libelle="Motif"><span className="intentions"><span className="code">{d.motif}</span>{d.urgente && <Marqueur famille="etat-echec">urgente</Marqueur>}</span></td>
              <td data-libelle="Règle" className="secondaire">{d.regle}</td>
              <td data-libelle="Modèle prévu">{d.modele === null ? <span className="secondaire">aucun</span> : <span className="code">{d.codeMessage ? `${d.codeMessage} · ` : ''}{d.modele}</span>}</td>
              <td data-libelle="Envoi">{d.envoi === null ? <span className="secondaire">aucun</span> : <Marqueur famille={ENVOI[d.envoi].famille}>{ENVOI[d.envoi].libelle}</Marqueur>}</td>
              <td data-libelle="Dossier"><LienDossier id={d.dossierId} /></td>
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

export function EtatVide({ children }: { children: ReactNode }) {
  return <div className="etat-vide"><p>{children}</p></div>;
}

// Squelette de chargement (docs/design.md §8) : immobile si prefers-reduced-motion (globals.css).
export function Squelette({ lignes = 6, hauteur = 40 }: { lignes?: number; hauteur?: number }) {
  return (
    <div className="squelette-pile" aria-busy="true" aria-label="Chargement">
      {Array.from({ length: lignes }, (_, i) => <div key={i} className="squelette" style={{ height: hauteur }} />)}
    </div>
  );
}

export function EnTete({ titre, phrase }: { titre: string; phrase: string }) {
  return (
    <header className="entete-page">
      <h1 className="display-md">{titre}</h1>
      <p className="secondaire marge-nulle">{phrase}</p>
    </header>
  );
}
