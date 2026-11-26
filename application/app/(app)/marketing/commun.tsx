// Éléments communs des pages Marketing (lot M1) : onglets (Listes, Campagnes, Contenu : l'atelier de contenu du lot M2), bandeau de
// l'état du module (mode, quota, fréquence, pause, adresse publique du lien de désinscription) avancement d'une campagne et (lot M3) ses ventes
// attribuées et réponses. Système existant (globals.css, campagnes.css) : aucune couleur ni taille ici.
import Link from 'next/link';
import { EtatVide, Marqueur, Vide, dateParis } from '../../../lib/affichage.tsx';
import { ISSUES_EN_CLAIR, RAISONS_EN_CLAIR } from '../../../lib/marketing.ts';
import { MENTION_OMBRE, ligneVentes, phraseReponses, regleAttribution } from '../../../lib/marketing-ventes.ts';
import type { VentesDesModes } from '../../../lib/marketing-ventes.ts';
import type { ReglagesCourants } from '../../../lib/marketing.ts';

export function Onglets({ courant }: { courant: 'listes' | 'campagnes' | 'contenu' }) {
  return (
    <nav className="onglets onglets-soulignes" aria-label="Marketing">
      <Link href="/marketing" className="onglet" aria-current={courant === 'listes' ? 'page' : undefined}>Listes</Link>
      <Link href="/marketing/campagnes" className="onglet" aria-current={courant === 'campagnes' ? 'page' : undefined}>Campagnes</Link>
      <Link href="/marketing/contenu" className="onglet" aria-current={courant === 'contenu' ? 'page' : undefined}>Contenu</Link>
    </nav>
  );
}

export function EtatModule({ r, urlPublique }: { r: ReglagesCourants; urlPublique: string | null }) {
  return (
    <div className="rangee" data-mode-marketing={r.envoi}>
      {r.envoi === 'ombre'
        ? <Marqueur famille="etat-ombre" titre="marketing_envoi = ombre">J’observe : aucun e-mail ne part</Marqueur>
        : <Marqueur famille="etat-envoi" titre="marketing_envoi = envoi">E-mails réels</Marqueur>}
      <span className="secondaire">{r.quota} e-mail{r.quota > 1 ? 's' : ''} par jour au plus · {r.frequenceJours} jours entre deux e-mails à une cliente</span>
      {r.arret && <Marqueur famille="etat-echec" titre="interrupteur_arret">Service en pause : rien ne progresse</Marqueur>}
      {urlPublique === null && <Marqueur famille="etat-attention" titre="MARKETING_URL_PUBLIQUE">Adresse publique absente : aucun e-mail réel possible</Marqueur>}
    </div>
  );
}

// Comptes d'une campagne par issue : envoyés, simulés, en attente, en cours, échecs, puis exclus par raison.
export function Avancement({ comptes, nonAbonnees }: { comptes: Record<string, number>; nonAbonnees: number | null }) {
  const exclus = Object.entries(comptes).filter(([k]) => k.startsWith('exclu_')).map(([k, n]) => [k.slice('exclu_'.length), n] as const);
  if (nonAbonnees !== null && nonAbonnees > 0) exclus.unshift(['non_abonnee_liste', nonAbonnees]);
  return (
    <dl className="paires-ligne carte" aria-label="Avancement">
      {Object.keys(ISSUES_EN_CLAIR).map((k) => (
        <div key={k} data-issue={k}><dt>{ISSUES_EN_CLAIR[k]}</dt><dd className="code">{comptes[k] ?? 0}</dd></div>
      ))}
      {exclus.map(([k, n]) => (
        <div key={k} data-exclu={k}>
          <dt>Exclues · {k === 'non_abonnee_liste' ? 'non abonnées de la liste' : (RAISONS_EN_CLAIR[k] ?? k).toLowerCase()}</dt>
          <dd className="code">{n}</dd>
        </div>
      ))}
    </dl>
  );
}

// Ventes attribuées et réponses d'une campagne (lot M3) : commandes, chiffre, taux, la règle en clair et, en mode « J'observe », la mention que rien
// n'est parti. Les phrases sont dans lib/marketing-ventes.ts (testées).
export function VentesEtReponses({ ventes, comptes, reponses, jours, calculeLe }: {
  ventes: VentesDesModes | undefined; comptes: Record<string, number>; reponses: { clientes: number; messages: number; desinscriptions: number } | undefined;
  jours: number; calculeLe: Date | null;
}) {
  const l = ligneVentes(ventes, comptes);
  return (
    <>
      {l === null
        ? <EtatVide variante="ligne">Aucun e-mail envoyé ni simulé : aucune vente à attribuer.</EtatVide>
        : (
          <dl className="paires-ligne carte" aria-label="Ventes attribuées" data-ventes-mode={l.mode}>
            <div><dt>{l.mode === 'ombre' ? 'Commandes qui auraient été attribuées' : 'Commandes attribuées'}</dt><dd className="code fort" data-commandes-attribuees={l.commandes}>{l.commandes}</dd></div>
            <div><dt>{l.mode === 'ombre' ? 'Chiffre qui aurait été attribué' : 'Chiffre attribué'}</dt><dd className="code" data-chiffre-attribue>{l.chiffre ?? <Vide>montant illisible</Vide>}</dd></div>
            <div><dt>Taux (commandes / {l.mode === 'ombre' ? 'simulés' : 'envoyés'})</dt><dd className="code" data-taux>{l.taux ?? <Vide />} <span className="secondaire">sur {l.destinataires}</span></dd></div>
            {l.sansMontant > 0 && <div><dt>Commandes sans montant lisible</dt><dd className="code">{l.sansMontant}</dd></div>}
            <div><dt>Réponses</dt><dd data-reponses={reponses?.messages ?? 0}>{phraseReponses(reponses)}</dd></div>
          </dl>
        )}
      {l?.mode === 'ombre' && <p className="cp-alerte" role="note" data-mention-ombre>{MENTION_OMBRE}</p>}
      <p className="secondaire marge-nulle" data-regle-attribution>{regleAttribution(jours)}</p>
      <p className="secondaire marge-nulle">{calculeLe === null ? 'Ventes pas encore relues dans Shopify : le prochain passage du module les calcule.' : `Ventes relues dans Shopify le ${dateParis(calculeLe)}.`}</p>
    </>
  );
}
