// Briques de la vue client (docs/application.md §3, docs/design.md §7) : dates, liens, marqueurs d'état, tableau des dossiers et état
// « indisponible » d'une lecture en direct. Composants sans état, rendus côté serveur.
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { DossierResume } from '../../store/vue-client.ts';
import { estOuvert } from '../../store/vue-client.ts';
import type { Indisponible } from '../lib/lecture-directe.ts';

const fmtDate = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });
export const dateParis = (d: Date | number): string => fmtDate.format(d);

// Lien de fiche commande sans « # » (un « # » dans le chemin deviendrait un fragment).
export const hrefCommande = (numero: string): string => `/commandes/${encodeURIComponent(numero.replace(/^#/, ''))}`;
export const hrefClient = (empreinte: string): string => `/clients/${empreinte}`;
// Fiche du client Shopify : l'identifiant numérique seul (jamais un nom ni une adresse) est permis dans l'URL.
export const hrefClientShopify = (id: string): string => `/clients/shopify/${id}`;

const fmtMontant = (devise: string) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: devise });
// Montant dépensé (chaîne décimale de Shopify) ; devise inconnue d'Intl : le montant brut et son code.
export function formaterMontant(montant: string, devise: string): string {
  try {
    return fmtMontant(devise).format(Number(montant));
  } catch {
    return `${montant} ${devise}`;
  }
}

export function Tags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return <span className="secondaire">aucun</span>;
  return <span className="crm-liens">{tags.map((t) => <span key={t} className="marqueur etat-ombre">{t}</span>)}</span>;
}
// Empreinte affichée : ses 12 premiers caractères suffisent à distinguer deux clients à l'œil ; le lien porte l'empreinte entière.
export const empreinteCourte = (e: string): string => e.slice(0, 12);

export function Marqueur({ classe, children }: { classe: string; children: ReactNode }) {
  return <span className={`marqueur ${classe}`}><span className="pastille" aria-hidden="true" />{children}</span>;
}

export function EtatDossier({ d, maintenant }: { d: Pick<DossierResume, 'closLe' | 'majLe' | 'dernierEtat'>; maintenant: Date }) {
  const ouvert = estOuvert(d, maintenant);
  return (
    <span className="crm-etat">
      <Marqueur classe={ouvert ? 'etat-envoi' : 'etat-clos'}>{ouvert ? 'ouvert' : 'clos'}</Marqueur>
      <span className="code secondaire">{d.dernierEtat}</span>
    </span>
  );
}

export function LiensCommandes({ numeros }: { numeros: string[] }) {
  if (numeros.length === 0) return <span className="secondaire">aucune</span>;
  return <span className="crm-liens">{numeros.map((n) => <Link key={n} href={hrefCommande(n)} className="code">{n}</Link>)}</span>;
}

// Tableau des dossiers ; sous 600 px, chaque ligne devient une carte (data-label donne l'intitulé de la cellule).
export function TableDossiers({ dossiers, maintenant, sansClient = false }: { dossiers: DossierResume[]; maintenant: Date; sansClient?: boolean }) {
  return (
    <div className="tableau-cadre crm-cadre">
      <table className="crm-table">
        <thead>
          <tr>
            <th>Dossier</th><th>État</th><th>Flux</th>{!sansClient && <th>Client</th>}<th>Commandes</th>
            <th className="nombre">Décisions</th><th className="nombre">Envois</th><th className="nombre">Tickets</th><th>Dernier message</th>
          </tr>
        </thead>
        <tbody>
          {dossiers.map((d) => (
            <tr key={d.id} data-dossier={d.id}>
              <td data-label="Dossier"><Link href={`/dossiers/${d.id}`} className="code crm-fort">n° {d.id}</Link></td>
              <td data-label="État"><EtatDossier d={d} maintenant={maintenant} /></td>
              <td data-label="Flux" className="code">{d.flux ?? 'aucun'}</td>
              {!sansClient && (
                <td data-label="Client">{d.client === null ? <span className="secondaire">inconnu</span> : <Link href={hrefClient(d.client)} className="code">{empreinteCourte(d.client)}</Link>}</td>
              )}
              <td data-label="Commandes"><LiensCommandes numeros={d.commandes} /></td>
              <td data-label="Décisions" className="nombre">{d.decisions}</td>
              <td data-label="Envois" className="nombre">{d.envois}</td>
              <td data-label="Tickets" className="nombre">{d.tickets}</td>
              <td data-label="Dernier message" className="code">{dateParis(d.majLe)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const RAISONS: Record<Indisponible['raison'], string> = {
  non_configure: 'variables du serveur absentes, aucune lecture faite',
  delai: 'pas de réponse dans le délai',
  refus: 'accès refusé',
  erreur: 'erreur de lecture',
};

// Lecture en direct impossible : dit pourquoi, avec le code court du connecteur s'il y en a un. Jamais une donnée inventée.
export function SourceIndisponible({ source, lecture }: { source: string; lecture: Indisponible }) {
  return (
    <div className="crm-indisponible" role="status" data-source={source.toLowerCase()} data-raison={lecture.raison}>
      <Marqueur classe="etat-attention">{source} indisponible</Marqueur>
      <span className="secondaire">{RAISONS[lecture.raison]}{lecture.code && <> · <span className="code">{lecture.code}</span></>}</span>
    </div>
  );
}

// Squelette de chargement (docs/design.md §8) : immobile si prefers-reduced-motion (règle globale).
export function Squelette({ lignes = 3, libelle }: { lignes?: number; libelle: string }) {
  return (
    <div className="crm-squelette" aria-busy="true" aria-label={libelle}>
      {Array.from({ length: lignes }, (_, i) => <span key={i} />)}
    </div>
  );
}

export function Section({ titre, id, children, action }: { titre: string; id: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="crm-section" aria-labelledby={id}>
      <div className="crm-section-tete">
        <h2 id={id} className="display-sm">{titre}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
