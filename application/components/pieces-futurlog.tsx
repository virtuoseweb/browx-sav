// « Joindre les pièces de la cliente » dans les deux formulaires Futurlog (PIECES-FUTURLOG-1225). Composant serveur : des cases, aucun script. Seule l'empreinte d'une
// pièce est postée. Le nom du fichier est écrit par un tiers : affiché en texte (NomPiece).
import type { PiecePourFuturlog } from '../lib/pieces-futurlog.ts';
import { cleChoix } from '../lib/pieces-futurlog.ts';
import type { PreuveDemandee } from '../../core/preuves-futurlog.ts';
import { tailleLisible } from '../lib/pieces-jointes.ts';
import { quand } from '../lib/demandes.ts';
import { PIECES, PIECES_FUTURLOG } from '../lib/vocabulaire-pieces.ts';
import { AvisPiece, NomPiece } from './pieces-jointes.tsx';

export function PiecesPourFuturlog({ pieces, demandee, cochees, envoyees, maintenant }: {
  pieces: readonly PiecePourFuturlog[] | null; demandee: PreuveDemandee | null; cochees: ReadonlySet<string>; envoyees: ReadonlySet<string>; maintenant: Date;
}) {
  const demandees = demandee !== null;
  if (pieces === null) return <p className="caption secondaire marge-nulle" data-pieces-futurlog="illisibles">{PIECES_FUTURLOG.illisibles}</p>;
  if (pieces.length === 0) return demandees ? <p className="dm-raison marge-nulle" data-pieces-futurlog="aucune">{PIECES_FUTURLOG.demandeesSansPiece}</p> : null;
  return (
    <details className="dm-documents" open={demandees} data-pieces-futurlog={demandees ? 'demandees' : 'proposees'}>
      <summary>{PIECES_FUTURLOG.titre(pieces.length)}</summary>
      <div className="dm-documents-corps">
        <p className={`${demandees ? 'dm-raison' : 'caption secondaire'} marge-nulle`}>{demandee === 'attestation' ? PIECES_FUTURLOG.demandeesAttestation : cochees.size > 0 ? PIECES_FUTURLOG.demandees : demandees ? PIECES_FUTURLOG.demandeesAChoisir : PIECES_FUTURLOG.aide}</p>
        <ul className="dm-documents-liste" aria-label={PIECES_FUTURLOG.liste}>
          {pieces.map((p) => {
            const nom = p.nom === '' ? PIECES.sansNom : p.nom;
            const taille = tailleLisible(p.taille);
            return (
              <li key={p.valeur} className="pj-ligne" data-piece-futurlog={p.raison ?? 'admise'}>
                <label className="champ-case dm-document-case">
                  <input type="checkbox" name="piece" value={p.valeur} disabled={p.raison !== null} defaultChecked={cochees.has(p.valeur)} />
                  <span><NomPiece nom={nom} /> <span className="caption secondaire">{[taille, quand(new Date(p.le), maintenant)].filter((x) => x !== null).join(' · ')}</span>
                    {p.avis != null && <><br /><AvisPiece avis={p.avis} /></>}
                    {p.raison !== null && <><br /><span className="caption dm-raison">{PIECES_FUTURLOG.raison[p.raison]}</span></>}
                    {p.raison === null && envoyees.has(cleChoix(p.choix)) && <><br /><span className="caption secondaire">{PIECES_FUTURLOG.dejaEnvoyee}</span></>}</span>
                </label>
                <a className="pj-lien" href={p.href} target="_blank" rel="noopener noreferrer" aria-label={PIECES.ouvreDans(nom)}>{PIECES.ouvrir}</a>
              </li>
            );
          })}
        </ul>
      </div>
    </details>
  );
}
