// Éléments communs des pages Marketing (lot M1) : onglets (Listes, Campagnes, Contenu : l'atelier de contenu du lot M2), bandeau de
// l'état du module (mode, quota, fréquence, pause, adresse publique du lien de désinscription) et avancement d'une campagne. Système existant
// (globals.css, campagnes.css) : aucune couleur ni taille ici.
import Link from 'next/link';
import { Marqueur } from '../../../lib/affichage.tsx';
import { ISSUES_EN_CLAIR, RAISONS_EN_CLAIR } from '../../../lib/marketing.ts';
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
