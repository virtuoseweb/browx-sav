// Retour d'une commande, lu en base (store/logistique.ts retoursDesCommandes) : cellule de la colonne « Retour » des tableaux de commandes, bloc détaillé de la
// page commande, ligne de la page demande. Lien avec la cliente par le seul n° de commande ; aucun nom ni adresse ici. Composants serveur, aucune lecture.
import Link from 'next/link';
import { dateParis } from '../lib/affichage.tsx';
import { articlesDuRetour, adresseRetoursDeCommande } from '../lib/logistique.ts';
import { texteSurPourEquipe } from '../lib/mots-equipe.ts';
import { COLIS_REVENUS, LECTURE, RETOUR_FICHE } from '../lib/vocabulaire-logistique.ts';
import type { RetourDeCommande } from '../../store/logistique.ts';
import { MarqueurRetour } from './marqueur-retour.tsx';

const jour = (d: Date): string => dateParis(d).slice(0, 10);

// État, date de retour (ou « pas encore revenu ») et lien vers « Colis revenus » ; plusieurs retours d'une même commande : une ligne chacun, un seul lien.
export function CelluleRetour({ numero, retours }: { numero: string; retours: readonly RetourDeCommande[] | undefined }) {
  if (retours === undefined || retours.length === 0) return null;
  return (
    <span className="pile" data-retours-commande={retours.length}>
      {retours.map((r) => (
        <span key={r.annonceLe.toISOString()} className="rangee rangee-serree" data-retour-commande={r.commande}>
          <MarqueurRetour code={r.etatCode} />
          <span className="caption secondaire">{r.revenuLe === null ? RETOUR_FICHE.pasEncoreRevenu : RETOUR_FICHE.revenuLe(jour(r.revenuLe))}</span>
        </span>
      ))}
      <Link href={adresseRetoursDeCommande(numero)} className="caption" data-lien-retours>{RETOUR_FICHE.voir}</Link>
    </span>
  );
}

// Page d'une commande : tout ce que le service a gardé du retour, avec la date de la dernière lecture à l'entrepôt.
export function BlocRetourCommande({ numero, retours }: { numero: string; retours: readonly RetourDeCommande[] }) {
  return (
    <div className="pile" data-bloc-retour>
      {retours.map((r) => {
        const a = articlesDuRetour(r.lignes);
        return (
          <div key={r.annonceLe.toISOString()} className="carte" data-retour-commande={r.commande}>
            <dl className="paires-ligne">
              <div><dt>{RETOUR_FICHE.champs.etat}</dt><dd><MarqueurRetour code={r.etatCode} /></dd></div>
              <div><dt>{RETOUR_FICHE.champs.annonce}</dt><dd>{jour(r.annonceLe)}</dd></div>
              <div><dt>{RETOUR_FICHE.champs.revenu}</dt><dd>{r.revenuLe === null ? <span className="vide">{COLIS_REVENUS.pasEncore}</span> : jour(r.revenuLe)}</dd></div>
              <div><dt>{RETOUR_FICHE.champs.transporteur}</dt><dd>{r.transporteur === null ? <span className="vide">{COLIS_REVENUS.transporteurInconnu}</span> : texteSurPourEquipe(r.transporteur, COLIS_REVENUS.transporteurInconnu)}</dd></div>
              <div><dt>{RETOUR_FICHE.champs.suivi}</dt><dd>{r.numeroSuivi === null ? <span className="vide">{COLIS_REVENUS.pasEncore}</span> : <span className="code">{r.numeroSuivi}</span>}</dd></div>
              <div><dt>{RETOUR_FICHE.champs.articles}</dt><dd data-articles={`${a.revenus ?? ''}/${a.abimes ?? ''}`}>{COLIS_REVENUS.articles(a.revenus, a.abimes)}</dd></div>
            </dl>
            <p className="caption secondaire marge-nulle" data-lecture-retour={r.vuLe.toISOString()}>{LECTURE.le(dateParis(r.vuLe))}</p>
          </div>
        );
      })}
      <Link href={adresseRetoursDeCommande(numero)} data-lien-retours>{RETOUR_FICHE.voir}</Link>
    </div>
  );
}

// « 1 retour en cours », en tête de la fiche cliente ; rien s'il n'y en a aucun.
export function RetoursEnCours({ n }: { n: number }) {
  if (n <= 0) return null;
  return <p className="fort marge-nulle" data-retours-en-cours={n}>{RETOUR_FICHE.enCours(n)}</p>;
}
