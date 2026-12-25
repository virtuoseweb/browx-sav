// Liste des pièces jointes d'un message de cliente (lot B). Composant serveur : aucun script, aucun module client. Le nom du fichier est écrit
// par un tiers : il est affiché comme texte, porté par `data-texte-cliente` (la porte des mots de l'équipe ne le lit pas comme vocabulaire).
// Les liens passent par la route /api/piece (session, fil du dossier, lecture seule) ; aucun identifiant Gmail brut dans la page.
import type { ReactNode } from 'react';
import { genreIcone, hrefPiece, peutEtreEnLigne, tailleLisible } from '../lib/pieces-jointes.ts';
import type { GenreIcone } from '../lib/pieces-jointes.ts';
import type { PieceAffichee } from '../lib/lecture-directe.ts';
import type { AvisAffiche } from '../lib/avis-pieces.ts';
import { AVIS_PIECE, PIECES } from '../lib/vocabulaire-pieces.ts';
import './pieces-jointes.css';

const TRAITS: Record<GenreIcone, ReactNode> = {
  image: <><rect x="2" y="2" width="12" height="12" rx="2" /><circle cx="6" cy="6" r="1" /><path d="M2 12l4-4 3 3 2-2 3 3" /></>,
  pdf: <><path d="M4 1.5h5l3.5 3.5v9.5H4z" /><path d="M9 1.5V5h3.5" /><path d="M6 10.5h4" /></>,
  document: <><path d="M4 1.5h5l3.5 3.5v9.5H4z" /><path d="M9 1.5V5h3.5" /><path d="M6 8h4M6 10.5h4" /></>,
  tableur: <><rect x="2" y="2" width="12" height="12" rx="1.5" /><path d="M2 6.5h12M2 10h12M7 2v12" /></>,
  archive: <><rect x="2" y="2" width="12" height="3" rx="1" /><path d="M3 5v8.5h10V5M6.5 8h3" /></>,
  email: <><rect x="1.5" y="3" width="13" height="10" rx="1.5" /><path d="M2 4l6 5 6-5" /></>,
  fichier: <><path d="M4 1.5h5l3.5 3.5v9.5H4z" /><path d="M9 1.5V5h3.5" /></>,
};

function Icone({ genre }: { genre: GenreIcone }) {
  return <svg className="pj-icone" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-icone={genre}>{TRAITS[genre]}</svg>;
}

// Nom d'une pièce écrit par la cliente, porté par `data-texte-cliente` : repris par la fiche de validation (components/fiche-validation.tsx).
export const NomPiece = ({ nom }: { nom: string }) => <span className="pj-nom" data-texte-cliente="">{nom}</span>;

// Avis du service sur la pièce (AVIS-PIECES-1225), sous son nom ; absent : pas encore lue.
export function AvisPiece({ avis }: { avis: AvisAffiche | null | undefined }) {
  if (avis == null) return null;
  return <span className={`caption pj-avis ${avis.ton === 'attention' ? 'dm-raison' : 'secondaire'}`} data-avis-piece={avis.ton}>{AVIS_PIECE.prefixe} : {avis.texte}</span>;
}

export function PiecesJointes({ dossierId, filId, messageId, pieces }: { dossierId: number; filId: string; messageId: string; pieces: PieceAffichee[] | undefined }) {
  if (pieces === undefined || pieces.length === 0) return null;
  return (
    <ul className="pj-liste" aria-label={PIECES.titre} data-pieces-jointes>
      {pieces.map((p) => {
        const nom = p.nom === '' ? (p.emailJoint ? PIECES.emailJoint : PIECES.sansNom) : p.nom;
        const href = hrefPiece({ dossierId, filId, messageId, cle: p.cle });
        const taille = tailleLisible(p.taille);
        const apercu = !p.emailJoint && peutEtreEnLigne(p.type);
        return (
          <li key={p.cle} className="pj-ligne" data-piece={p.cle}>
            <Icone genre={genreIcone(p.type, p.nom)} />
            <span className="pj-nom" data-texte-cliente="">{nom}</span>
            {taille !== null && <span className="caption secondaire pj-taille">{taille}</span>}
            {!p.telechargeable ? <span className="caption secondaire">{PIECES.indisponible}</span> : (
              <span className="pj-actions">
                {apercu && <a className="pj-lien" href={href} target="_blank" rel="noopener noreferrer" aria-label={PIECES.ouvreDans(nom)}>{PIECES.ouvrir}</a>}
                <a className="pj-lien" href={`${href}&telecharger=1`} download aria-label={PIECES.telechargeNom(nom)}>{PIECES.telecharger}</a>
              </span>
            )}
            <AvisPiece avis={p.avis} />
          </li>
        );
      })}
    </ul>
  );
}
