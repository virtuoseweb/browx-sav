// Blocs propres aux clients et aux commandes (docs/application.md §3, docs/design.md §7) : liens de fiche, montant, tags, état d'un dossier,
// commandes citées et tableau des dossiers. Les primitives (marqueur, date, section, squelette, lecture indisponible) viennent de
// lib/affichage.tsx, seule source ; ce module n'en redéfinit aucune. Composants sans état, rendus côté serveur.
import { EtiquetteEcran } from './etiquette-ecran.tsx';
import { perimetreActif } from '../lib/perimetre.ts';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import type { CommandeLegere } from '../../connectors/shopify.ts';
import type { LigneEtatFuturlog } from '../../store/etats-futurlog.ts';
import type { DossierResume } from '../../store/vue-client.ts';
import { estOuvert, numeroDeRecherche } from '../../store/vue-client.ts';
import type { Famille } from '../lib/affichage.tsx';
import { LienDossier, Marqueur, SourceIndisponible, StatutMarqueur, Vide, dateParis } from '../lib/affichage.tsx';
import type { Indisponible } from '../lib/lecture-directe.ts';
import { GROUPE_ILLISIBLE } from '../lib/vocabulaire-shopify.ts';
import { dateCourte, dateLongue, dateLue, fraicheurFuturlog, moisAnnee, retoursEquipe, sujetDemandeEquipe, suiviFuturlog } from '../lib/fiche-cliente.ts';
import type { Achats } from '../lib/fiche-cliente.ts';
import type { Intentions } from '../lib/intentions-dossiers.ts';
import type { SousCategorieLue } from '../../store/sous-categories-lues.ts';
import { etatEnMots } from '../lib/demandes.ts';
import { STATUT_DE_GROUPE, demandesVisibles } from '../lib/demandes-etat.ts';
import type { Statut } from '../lib/demandes-etat.ts';
import type { GroupeDemandes } from '../lib/vocabulaire-equipe.ts';
import { OUVERTURE, libelleFlux, minusculeInitiale, statut } from '../lib/libelles.ts';
import type { CommandeAffichee, NomDeClient } from '../lib/lecture-directe.ts';
import { ETATS_DEMANDE, EXPEDITION_EQUIPE, FICHE_CLIENTE, LIVRAISON, OUVERTURE_EQUIPE, PHRASES, transporteurEquipe } from '../lib/vocabulaire-equipe.ts';
import { baseDeReexpedition } from '../lib/livraison.ts';
import type { RetourDeCommande } from '../../store/logistique.ts';
import { CelluleRetour } from './retour-commande.tsx';
import { RETOUR_FICHE } from '../lib/vocabulaire-logistique.ts';

// Lien de fiche commande sans « # » (un « # » dans le chemin deviendrait un fragment).
export const hrefCommande = (numero: string): string => `/commandes/${encodeURIComponent(numero.replace(/^#/, ''))}`;
// Lien vers la fiche commande seulement pour un n° que la page /commandes/[numero] sait afficher (numeroDeRecherche : 1 à 10 chiffres, « # »
// facultatif). Une référence non standard (CMDSORTIEBXRU, S-CONSO, 14975BIS sauf ci-dessous) mènerait à une page introuvable : texte simple.
export const commandeAffichable = (numero: string): boolean => numeroDeRecherche(numero) !== null;
// Exception : « <chiffres>BIS » est la réexpédition de la commande de base (Futurlog) : le lien mène à cette commande, avec la mention.
export function LienCommande({ numero, className }: { numero: string; className?: string }) {
  if (commandeAffichable(numero)) return <Link href={hrefCommande(numero)} className={className}>{numero}</Link>;
  const base = baseDeReexpedition(numero);
  if (base === null) return <span className={className}>{numero}</span>;
  return <><Link href={hrefCommande(base)} className={className}>{numero}</Link> <span className="caption secondaire">({LIVRAISON.reexpedition})</span></>;
}
// Groupe de clientes illisible (Shopify ne répond pas) : dit la cause, propose de réessayer (`href` : la même adresse) et, pour l'administration,
// mène à la vue « Avec un dossier SAV ». Jamais la liste des dossiers SAV sous le titre d'un groupe : ces clientes ne sont pas « à risque ».
// CRM-AUDIT-VISUEL-1203 : « Réessayer » seulement pour une panne passagère (délai, erreur, quota) ; Shopify non branché ou accès refusé dit
// « Prévenez Simon », qu'un nouvel essai ne change pas : le bouton contredirait la phrase.
const PANNE_PASSAGERE: readonly Indisponible['raison'][] = ['delai', 'erreur', 'quota'];
export function GroupeIllisible({ groupe, href, lecture, role }: { groupe: string; href: string; lecture: Indisponible; role: 'admin' | 'equipe' }) {
  const reessayer = PANNE_PASSAGERE.includes(lecture.raison);
  return (
    <div className="groupe-illisible" data-groupe-illisible>
      <SourceIndisponible source="Shopify" lecture={lecture} role={role} />
      <p className="fort marge-nulle">{GROUPE_ILLISIBLE.titre(groupe)}</p>
      {(reessayer || role === 'admin') && (
        <p className="groupe-illisible-actions marge-nulle">
          {reessayer && <Link className="bouton bouton-principal" href={href} data-reessayer>{GROUPE_ILLISIBLE.reessayer}</Link>}
          {role === 'admin' && <Link className={`bouton ${reessayer ? 'bouton-secondaire' : 'bouton-principal'}`} href="/clients?vue=sav">{GROUPE_ILLISIBLE.dossiers}</Link>}
        </p>
      )}
    </div>
  );
}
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

// Montant en centimes (calculs du lot L17) ; devise inconnue : null rendu par l'appelant.
export const formaterCentimes = (centimes: number, devise: string): string => formaterMontant((centimes / 100).toFixed(2), devise);
const fmtNombre = new Intl.NumberFormat('fr-FR');
// Compte en chiffres français (« 1 177 »).
export const formaterNombre = (n: number): string => fmtNombre.format(n);

// Tags Shopify : un marqueur ombre sans pastille chacun (une étiquette, pas un état).
export function Tags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return <Vide />;
  return <span className="rangee">{tags.map((t) => <span key={t} className="marqueur etat-ombre">{t}</span>)}</span>;
}
// Empreinte affichée : ses 12 premiers caractères suffisent à distinguer deux clients à l'œil ; le lien porte l'empreinte entière.
export const empreinteCourte = (e: string): string => e.slice(0, 12);

// Ouvert ou clos (règle d'estClos), puis l'état du fil en clair (« pris par l'équipe ») ; le code de l'état en infobulle. `libelle` : autre
// lecture du même état sur une page qui en sait plus (dossier : AUTO suivi d'une exception devient « réponse auto envoyée »).
export function EtatDossier({ d, maintenant, libelle }: { d: Pick<DossierResume, 'closLe' | 'majLe' | 'dernierEtat'>; maintenant: Date; libelle?: string }) {
  const ouvert = estOuvert(d, maintenant);
  const etat = { ...statut('dossier', d.dernierEtat), ...(libelle ? { libelle } : {}) };
  return (
    <span className="rangee rangee-serree">
      <StatutMarqueur s={OUVERTURE[ouvert ? 'ouvert' : 'clos']} />
      {/* Clos : l'état « clos » du fil répéterait le marqueur. */}
      {!(d.dernierEtat === 'CLOS' && !ouvert) && <span className="secondaire" title={d.dernierEtat}>{etat.libelle}</span>}
    </span>
  );
}

export function LiensCommandes({ numeros }: { numeros: string[] }) {
  if (numeros.length === 0) return <Vide>aucune</Vide>;
  return <span className="rangee">{numeros.map((n) => <LienCommande key={n} numero={n} className="code" />)}</span>;
}

// Cliente d'une ligne : « Prénom Nom » (Shopify) puis son empreinte courte en lien vers la fiche par empreinte ; l'empreinte seule sans nom.
export function Cliente({ empreinte, noms }: { empreinte: string; noms: Record<string, NomDeClient> | null }) {
  const nom = noms?.[empreinte]?.nom ?? null;
  return (
    <span className="rangee rangee-serree">
      {nom !== null && <span className="fort">{nom}</span>}
      <Link href={hrefClient(empreinte)} className={nom !== null ? 'code secondaire' : 'code'} title={empreinte}>{empreinteCourte(empreinte)}</Link>
    </span>
  );
}

// Tableau des dossiers : une ligne de 40 px au bureau ; de 601 à 1099 px, une carte compacte de trois rangées (n°, état, dernier message ;
// flux, client, commandes ; comptes) ; au téléphone, le motif commun des tableaux empilés (data-libelle donne l'intitulé de chaque cellule).
// `noms` (lot L13) : nom Shopify de la cliente par empreinte (lib/noms-clients.ts), affiché devant l'empreinte courte ; absent ou sans correspondance,
// l'empreinte courte seule (Shopify indisponible, empreinte non confirmée). La fiche client Shopify ne le passe pas : l'empreinte y distingue les adresses.
export function TableDossiers({ dossiers, maintenant, sansClient = false, legende, noms = null }: {
  dossiers: DossierResume[]; maintenant: Date; sansClient?: boolean; legende: string; noms?: Record<string, NomDeClient> | null;
}) {
  return (
    <div className="tableau-cadre">
      <table className="empilable tableau-dossiers">
        <caption className="masque">{legende}</caption>
        <thead>
          <tr>
            <th>Dossier</th><th>État</th><th>Flux</th>{!sansClient && <th>Client</th>}<th>Commandes</th>
            <th className="nombre">Décisions</th><th className="nombre">Envois</th><th className="nombre">Tickets</th><th>Dernier message</th>
          </tr>
        </thead>
        <tbody>
          {dossiers.map((d) => (
            <tr key={d.id} data-dossier={d.id}>
              <td data-libelle="Dossier" className="td-court td-num"><LienDossier id={d.id} /></td>
              <td data-libelle="État" className="td-court td-etat"><EtatDossier d={d} maintenant={maintenant} /></td>
              <td data-libelle="Flux" className="td-court td-flux">{d.flux === null ? <Vide /> : <span title={d.flux}>{libelleFlux(d.flux)}</span>}</td>
              {!sansClient && (
                <td data-libelle="Client" className="td-court td-client">{d.client === null ? <Vide>inconnu</Vide> : <Cliente empreinte={d.client} noms={noms} />}</td>
              )}
              <td data-libelle="Commandes" className="td-commandes"><LiensCommandes numeros={d.commandes} /></td>
              <td data-libelle="Décisions" className="nombre td-compte">{d.decisions}</td>
              <td data-libelle="Envois" className="nombre td-compte">{d.envois}</td>
              <td data-libelle="Tickets" className="nombre td-compte">{d.tickets}</td>
              <td data-libelle="Dernier message" className="code td-maj">{dateParis(d.majLe)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- Vue de l'équipe (lot U5, docs/ux-equipe.md §3.4 et §3.5) ----------
// Composants rendus pour Myriam et Cindy : aucun code, aucun identifiant technique, aucune empreinte (ni texte, ni title, ni lien) ; la
// vue de l'administration garde les composants ci-dessus, sans changement.

// En-tête de page de l'équipe : même dessin qu'EnTete (lib/affichage.tsx), mais le repère de navigation s'annonce « Vous êtes ici ».
// L'intitulé d'EnTete contient le mot « fil », interdit pour l'équipe (lib/mots-equipe.ts) ; EnTete appartient au lot U1.
export function EnTeteEquipe({ titre, courant, ariane, marqueurs, actions, phrase }: {
  titre: ReactNode; courant: string; ariane: { href: string; libelle: string }[]; marqueurs?: ReactNode; actions?: ReactNode; phrase?: ReactNode;
}) {
  return (
    <header className="entete-page">
      <nav aria-label="Vous êtes ici" className="ariane">
        <ol>
          {ariane.map((a) => <li key={a.href}><Link href={a.href}>{a.libelle}</Link></li>)}
          <li aria-current="page">{courant}</li>
        </ol>
      </nav>
      <div className="entete-ligne">
        <div className="entete-titre">
          <h1 className="display-md">{titre}</h1>
          <EtiquetteEcran />
          {marqueurs}
        </div>
        {actions && <div className="entete-actions">{actions}</div>}
      </div>
      {phrase}
    </header>
  );
}

// Sujet d'une demande, d'après le sujet de la réponse (flux), sinon l'intention classée (lib/fiche-cliente.ts) ; sans sujet connu : « Demande ».
export const sujetDemande = (flux: string | null, intention: string | null = null, categorie: string | null = null, sous: SousCategorieLue | null = null): string => sujetDemandeEquipe(flux, intention, categorie, sous);

// Ses demandes : une ligne par demande, avec le même marqueur et les mêmes mots que la liste Demandes (Marqueur FAMILLE_GROUPE + etatEnMots). Ordre :
// à vous de répondre, puis en cours (la plus ancienne d'abord, comme la liste), puis autre, puis réglée (la plus récente d'abord). `nom` (page commande) :
// « Camille Exemple, suivi de colis ». `intentions` (lib/intentions-dossiers.ts) : le sujet d'une demande hors des quatre flux.
// `groupes` (lib/demandes-base.ts, groupesDesDemandes) donne l'état de chaque demande par la règle des Demandes ; sans lui (repli de Suspense), l'ancien
// calcul par l'ouverture du dossier et l'état du fil reste : deux statuts seulement (en cours, réglée).
export type GroupesDemandes = ReadonlyMap<number, { groupe: GroupeDemandes; prise: boolean; exclue?: boolean }>; // exclue : e-mail ignoré, ni listé ni compté
export const statutDemande = (d: DossierResume, maintenant: Date, groupes?: GroupesDemandes): Statut => {
  const g = groupes?.get(d.id);
  return g === undefined ? (estOuvert(d, maintenant) ? 'enCours' : 'reglee') : STATUT_DE_GROUPE[g.groupe];
};
// « Non réglée » : à vous de répondre ou en cours. Une « autre demande » n'en est pas une.
export const demandeNonReglee = (s: Statut): boolean => s === 'aVous' || s === 'enCours';
// Famille (couleur) du marqueur de chaque groupe : la table de components/dossiers-nommes.tsx (FAMILLE_GROUPE), recopiée parce que ce fichier
// 'server-only' ne s'importe pas ici sans cycle ; lib/fiche-demandes.spec.ts compare les deux textes.
export const FAMILLE_DU_GROUPE = { aVous: 'etat-attention', attente: 'etat-brouillon', traitees: 'etat-envoi', reglees: 'etat-clos', autre: 'etat-clos' } as const satisfies Record<GroupeDemandes, Famille>;
const RANG_STATUT: Record<Statut, number> = { aVous: 0, enCours: 1, autre: 2, reglee: 3 };
const ANCIENNES_D_ABORD: Record<Statut, boolean> = { aVous: true, enCours: true, autre: false, reglee: false };
export function ordreDemandes<T extends { majLe: Date }>(demandes: readonly T[], statut: (d: T) => Statut): T[] {
  return [...demandes].sort((a, b) => {
    const sa = statut(a);
    const sb = statut(b);
    if (sa !== sb) return RANG_STATUT[sa] - RANG_STATUT[sb];
    return (ANCIENNES_D_ABORD[sa] ? 1 : -1) * (a.majLe.getTime() - b.majLe.getTime());
  });
}
export function ListeDemandes({ demandes, maintenant, nom, intentions, groupes, categories, echanges }: {
  demandes: DossierResume[]; maintenant: Date; nom?: (d: DossierResume) => string | null; intentions?: Intentions; groupes?: GroupesDemandes;
  echanges?: ReadonlyMap<number, readonly string[]>; // « Ses échanges » : date du dernier message et réclamation Futurlog de chaque demande (lib/echanges-cliente.ts lignesEchanges)
  categories?: ReadonlyMap<number, string>; // catégorie du formulaire de chaque demande (store/identite.ts) : le sujet quand ni le flux ni l'intention n'en disent plus
}) {
  const triees = ordreDemandes(demandesVisibles(demandes, groupes), (d) => statutDemande(d, maintenant, groupes));
  return (
    <ul className="fc-demandes">
      {triees.map((d) => {
        const statut = statutDemande(d, maintenant, groupes);
        const ouvert = demandeNonReglee(statut);
        const g = groupes?.get(d.id);
        const sujet = sujetDemande(d.flux, intentions?.get(d.id)?.intention ?? null, categories?.get(d.id) ?? null, intentions?.get(d.id)?.sous ?? null);
        const n = nom?.(d) ?? null;
        // Sans groupe (repli) : l'ancien calcul. Avec : le marqueur dit déjà l'état, la ligne n'a plus à le répéter.
        const etat = g === undefined && ouvert && d.dernierEtat !== 'CLOS' ? `${ETATS_DEMANDE[d.dernierEtat]}, ` : '';
        return (
          <li key={d.id} className="fc-demande" data-demande-ouverte={ouvert ? 'oui' : 'non'} data-statut-demande={statut} data-groupe-demande={g?.groupe}>
            {g !== undefined
              ? <Marqueur famille={FAMILLE_DU_GROUPE[g.groupe]}>{etatEnMots(g.groupe, g.prise)}</Marqueur>
              : <Marqueur famille={ouvert ? 'etat-envoi' : 'etat-clos'}>{OUVERTURE_EQUIPE[ouvert ? 'ouvert' : 'clos']}</Marqueur>}
            <span className="fc-demande-corps">
              <Link href={`/dossiers/${d.id}`} className="fort fc-lien-carte">{n === null ? sujet : `${n}, ${minusculeInitiale(sujet)}`}</Link>
              <span className="secondaire">
                {etat}ouverte le {dateCourte(d.ouvertLe, maintenant)}
                {d.commandes.length > 0 && <>, commande{d.commandes.length > 1 ? 's' : ''} {d.commandes.map((n, i) => <span key={n}>{i > 0 && ', '}<LienCommande numero={n} /></span>)}</>}
              </span>
              {echanges?.get(d.id)?.map((ligne, i) => <span key={i} className="secondaire" data-echange>{ligne}</span>)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// Ce qu'elle achète : produits comptés en commandes qui les contiennent (lib/fiche-cliente.ts `achats`), jamais en quantités.
export function ProduitsAchetes({ a, nonLues }: { a: Achats; nonLues: boolean }) {
  if (a.produits.length === 0) return <p className="secondaire marge-nulle">{FICHE_CLIENTE.aucunProduit}</p>;
  return (
    <>
      <ol className="fc-produits">
        {a.produits.map((p) => (
          <li key={p.nom}>
            <span className="fc-produit-nom">{p.nom}</span>
            <span className="fc-produit-compte">{p.commandes === a.commandesLues && a.commandesLues > 1 ? 'à chaque commande' : `dans ${p.commandes} commande${p.commandes > 1 ? 's' : ''}`}</span>
          </li>
        ))}
      </ol>
      <p className="caption secondaire marge-nulle">
        {`Sur ${a.commandesLues > 1 ? `ses ${a.commandesLues} ${nonLues ? 'dernières commandes' : 'commandes'}` : 'sa commande'}${a.commandesAnnulees > 0 ? `, sans ${a.commandesAnnulees > 1 ? `les ${a.commandesAnnulees} annulées` : 'celle annulée'}` : ''}.`}
        {a.commandesSansLignes > 0 && ` ${a.commandesSansLignes} commande${a.commandesSansLignes > 1 ? 's' : ''} trop longue${a.commandesSansLignes > 1 ? 's' : ''} pour être lue${a.commandesSansLignes > 1 ? 's' : ''}.`}
      </p>
    </>
  );
}

// Frise du rythme d'achat : un trait par commande non annulée sur une ligne de temps, la date attendue en pointillé, aujourd'hui en trait fin.
// Étiquettes : la date attendue au-dessus ; le mois de la première commande et « aujourd'hui » en dessous (le mois s'efface s'il chevaucherait).
// En retard, l'écart entre la date attendue et aujourd'hui est teinté (famille attention). Dessin seul (aria-hidden) : les deux phrases au-dessus
// portent l'information. Positions en pour cent de la période (première commande, puis le plus tard d'aujourd'hui et de la date attendue).
export function FriseAchats({ commandes, prochaine, enRetard, maintenant }: { commandes: CommandeLegere[]; prochaine: Date | null; enRetard: boolean; maintenant: Date }) {
  const dates = commandes.filter((c) => c.annuleeLe === null).map((c) => ({ c, t: Date.parse(c.creeeLe) })).filter((x) => !Number.isNaN(x.t)).sort((a, b) => a.t - b.t);
  if (dates.length === 0) return null;
  const debut = dates[0]!.t;
  const fin = Math.max(maintenant.getTime(), prochaine?.getTime() ?? 0);
  const etendue = Math.max(fin - debut, 86_400_000);
  // 3 % de marge à chaque bout : un trait au bord ne touche pas le cadre.
  const x = (t: number): number => 3 + ((t - debut) / etendue) * 94;
  const pos = (t: number): CSSProperties => ({ left: `${x(t).toFixed(2)}%` });
  // Étiquette alignée à gauche près du début, à droite près de la fin, centrée ailleurs : jamais coupée par le cadre.
  const ancre = (t: number): string => (x(t) < 14 ? 'fc-a-gauche' : x(t) > 86 ? 'fc-a-droite' : 'fc-a-centre');
  const tAujourdhui = maintenant.getTime();
  return (
    <div className={`fc-frise${enRetard ? ' fc-frise-retard' : ''}`} aria-hidden="true" data-frise={dates.length}>
      <span className="fc-rail" />
      {enRetard && prochaine && <span className="fc-ecart" style={{ left: `${x(prochaine.getTime()).toFixed(2)}%`, width: `${(x(tAujourdhui) - x(prochaine.getTime())).toFixed(2)}%` }} />}
      {dates.map(({ c, t }) => <span key={c.numero} className="fc-trait" style={pos(t)} title={`Commande ${c.numero}, ${dateCourte(new Date(t), maintenant)}`} />)}
      {prochaine && <span className="fc-attendue" style={pos(prochaine.getTime())} />}
      <span className="fc-aujourdhui" style={pos(tAujourdhui)} />
      <span className={`fc-etiquette fc-bas ${ancre(tAujourdhui)}`} style={pos(tAujourdhui)}>{FICHE_CLIENTE.aujourdhui}</span>
      {x(tAujourdhui) - x(debut) > 30 && <span className={`fc-etiquette fc-bas ${ancre(debut)}`} style={pos(debut)}>{moisAnnee(new Date(debut))}</span>}
      {prochaine && <span className={`fc-etiquette fc-bas fc-etiquette-attendue ${ancre(prochaine.getTime())}`} style={pos(prochaine.getTime())}>vers le {dateLongue(prochaine, maintenant)}</span>}
    </div>
  );
}

// Ses commandes : n°, date, montant, expédition en mots, transporteur en clair (jamais le code, jamais de lien de suivi), fraîcheur Futurlog.
// Futurlog suit la règle unique de lib/fiche-cliente.ts `suiviFuturlog` (la même que la page commande) : une commande annulée ou de plus de
// 60 jours n'attend rien (cellules vides, et une seule note sous le tableau) ; seule une commande récente non vue dit « pas encore ».
// Au téléphone, une carte par commande (app/(app)/clients/clientes.css).
export function CommandesCliente({ commandes, montants, futurlog, maintenant, retours }: {
  commandes: CommandeAffichee[]; montants: Map<string, string> | null; futurlog: Map<string, LigneEtatFuturlog>; maintenant: Date;
  retours?: ReadonlyMap<string, readonly RetourDeCommande[]>; // retours gardés par commande (RETOURS-FICHE-1202) ; absent ou vide : colonne vide
}) {
  const lignes = commandes.map((c) => ({ c, l: futurlog.get(c.numero), suivi: suiviFuturlog(c, futurlog.has(c.numero), maintenant) }));
  const horsSuivi = lignes.some((x) => x.suivi === 'hors-suivi');
  return (
    <>
      <div className="tableau-cadre fc-cadre">
        <table className="fc-commandes">
          <caption className="masque">Ses commandes, les plus récentes d&apos;abord</caption>
          <thead><tr><th>Commande</th><th>Passée le</th><th className="nombre">Montant</th><th>Expédition</th><th>Transporteur</th><th>Futurlog</th><th>{RETOUR_FICHE.colonne}</th></tr></thead>
          <tbody>
            {lignes.map(({ c, l, suivi }) => {
              const colis = l?.expeditions.flatMap((e) => e.colis) ?? [];
              const transporteurs = [...new Set(colis.map((x) => transporteurEquipe(x.transporteur)))];
              const retour = retoursEquipe(c.statutsRetours);
              const montant = montants?.get(c.numero);
              const passee = dateLue(c.creeeLe);
              const attendu = suivi === 'attente' || suivi === 'inconnu';
              return (
                <tr key={c.numero} data-commande={c.numero} data-suivi={suivi}>
                  <td className="fc-c-numero"><LienCommande numero={c.numero} className="code fort fc-lien-carte" /></td>
                  <td className="fc-c-date">{passee === null ? <Vide>date inconnue</Vide> : dateCourte(passee, maintenant)}</td>
                  <td className="nombre fc-c-montant">{montants === null ? null : montant ?? <Vide>montant inconnu</Vide>}</td>
                  <td className="fc-c-expedition">
                    {c.annuleeLe ? <Marqueur famille="etat-clos">{FICHE_CLIENTE.annulee}</Marqueur> : <span>{EXPEDITION_EQUIPE[c.statutExpedition] ?? 'état inconnu'}</span>}
                    {c.remboursement && <span className="secondaire">, {FICHE_CLIENTE.remboursee}</span>}
                    {retour && <span className="secondaire">, {retour}</span>}
                  </td>
                  <td className="fc-c-transporteur" data-transporteur={transporteurs.join(',')}>
                    {transporteurs.length > 0 ? transporteurs.join(', ') : suivi === 'vue' ? <Vide>{FICHE_CLIENTE.transporteurPasEncore}</Vide> : attendu ? <Vide>{FICHE_CLIENTE.transporteurInconnu}</Vide> : null}
                  </td>
                  <td className="fc-c-futurlog">{l ? <span className="secondaire" title={dateParis(l.vuLe)}>{fraicheurFuturlog(l.vuLe, maintenant)}</span> : attendu ? <Vide>{PHRASES.futurlogAbsent}</Vide> : null}</td>
                  <td className="fc-c-retour"><CelluleRetour numero={c.numero} retours={retours?.get(c.numero)} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {horsSuivi && <p className="caption secondaire marge-nulle" data-futurlog-fenetre>{FICHE_CLIENTE.futurlogFenetre}</p>}
    </>
  );
}
