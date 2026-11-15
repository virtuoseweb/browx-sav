// Coûts IA (Espace Simon) : ce que coûte la clé API Claude du service. Lecture seule de appels_ia et des comptes des passages (store/appels-ia.ts),
// plafond mensuel réglé ici (administration seule, journalisé). Aucune donnée client : usage, modèle, dollars. Le crédit restant ne se lit que dans la
// Console Anthropic ; la page Cost de la Console fait foi.
import 'server-only';
import { EnTete, EtatVide, Marqueur, Section, Vide } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { exigerAdmin } from '../../../lib/role.ts';
import { COUTS, dollars, libelleModele, libelleUsage, montant, phrasePlafond } from '../../../lib/vocabulaire-couts.ts';
import { lireCouts } from '../../../../store/appels-ia.ts';
import type { CoutsLus, Fourchette } from '../../../../store/appels-ia.ts';
import { enregistrerPlafond } from './commandes-couts.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Coûts IA · SAV Brow.X' };

type Recherche = Record<string, string | string[] | undefined>;
const un = (v: string | string[] | undefined): string | null => (typeof v === 'string' ? v : null);
const parCout = (a: [string, Fourchette], b: [string, Fourchette]): number => b[1].haut - a[1].haut;

function Tableau({ lignes }: { lignes: [string, Fourchette][] }) {
  if (lignes.length === 0) return <EtatVide variante="ligne">{COUTS.vide}</EtatVide>;
  return (
    <div className="tableau-cadre">
      <table className="empilable">
        <tbody>
          {lignes.map(([nom, f]) => (
            <tr key={nom}><th scope="row">{nom}</th><td className="code" data-libelle="Coût">{montant(f)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function CoutsIA({ searchParams }: { searchParams: Promise<Recherche> }) {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  const r = await searchParams;
  let lus: CoutsLus | null = null;
  try {
    lus = await lireCouts(base().db, new Date());
  } catch {
    lus = null;
  }
  const refus = un(r.refus);
  const message = un(r.fait) !== null ? COUTS.plafondFait : un(r.inchange) !== null ? COUTS.plafondInchange : refus !== null ? (COUTS.plafondRefus[refus] ?? 'Refusé.') : null;
  const alerte = lus === null ? null : phrasePlafond(lus.etat, lus.synthese.mois.haut, lus.plafond);
  return (
    <>
      <EnTete titre={COUTS.titre} phrase={COUTS.phrase} />
      {message !== null && <p className={`message-etat ${refus !== null ? 'etat-echec' : 'etat-envoi'}`} role={refus !== null ? 'alert' : 'status'}>{message}</p>}
      <p className="caption" data-couts="source">{COUTS.creditSource}</p>
      {lus === null ? (
        <EtatVide>Les coûts n&apos;ont pas pu être lus. Réessayez dans une minute.</EtatVide>
      ) : (
        <>
          {alerte !== null && <p className="message-etat etat-attention" role="status" data-couts="alerte-plafond">{alerte}</p>}
          <Section titre="Dépense" id="couts-depense">
            <div className="cartes">
              {([[COUTS.jour, lus.synthese.jour], [COUTS.mois, lus.synthese.mois], [COUTS.trenteJours, lus.synthese.trenteJours]] as const).map(([libelle, f]) => (
                <div className="carte carte-synthese" key={libelle} data-carte={libelle}>
                  <p className="carte-libelle">{libelle}</p>
                  <span className="valeur">{montant(f)}</span>
                </div>
              ))}
            </div>
            {!(lus.synthese.jour.exact && lus.synthese.mois.exact && lus.synthese.trenteJours.exact) && <p className="caption" data-couts="estime">{COUTS.estimeNote}</p>}
          </Section>
          <Section titre={COUTS.parUsage} id="couts-usage">
            <Tableau lignes={Object.entries(lus.synthese.parUsage).sort(parCout).map(([u, f]) => [libelleUsage(u), f])} />
          </Section>
          <Section titre={COUTS.parModele} id="couts-modele">
            <Tableau lignes={Object.entries(lus.synthese.parModele).sort(parCout).map(([m, f]) => [libelleModele(m), f])} />
          </Section>
          <Section titre={COUTS.parDemande} id="couts-demande">
            {lus.synthese.coutTriParDemande === null
              ? <Vide>aucune demande classée sur la période</Vide>
              : <p><span className="valeur" data-couts="par-demande">{montant(lus.synthese.coutTriParDemande)}</span> <span className="caption">sur {lus.synthese.demandesClassees} demande(s). {COUTS.parDemandeNote}</span></p>}
          </Section>
          <Section titre={COUTS.plafondTitre} id="couts-plafond">
            <p>
              {lus.plafond === null
                ? COUTS.plafondAucun
                : <>Plafond fixé : <span className="valeur" data-couts="plafond">{dollars(lus.plafond)}</span> par mois. {lus.etat === 'ok' && <Marqueur famille="etat-envoi">sous 80 %</Marqueur>}</>}
            </p>
            <form action={enregistrerPlafond} className="form-ligne">
              <label>{COUTS.plafondChamp} <input type="text" inputMode="decimal" name="valeur" defaultValue={lus.plafond === null ? '0' : String(lus.plafond).replace('.', ',')} /></label>
              <label><input type="checkbox" name="confirme" value="oui" /> {COUTS.plafondConfirme}</label>
              <button type="submit" className="bouton bouton-secondaire">{COUTS.plafondBouton}</button>
            </form>
            <p className="caption">{COUTS.evolution}</p>
          </Section>
        </>
      )}
    </>
  );
}
