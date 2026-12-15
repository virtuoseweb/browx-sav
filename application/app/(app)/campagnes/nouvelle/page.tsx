// Nouvelle campagne SAV (lot L9, docs/application.md §3) : critères fermés en paramètres d'URL (formulaire GET), aperçu de la sélection en une
// requête (dossiers, fil retenu, exclusions et motif), puis formulaire de création réservé à l'administration. La sélection est RECALCULÉE par
// le serveur à la création : ce que la page affiche n'est qu'un aperçu, le nombre de la case de confirmation est revérifié.
import Link from 'next/link';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { exigerAdmin } from '../../../../lib/role.ts';
import { NOM_CAMPAGNES } from '../../../../lib/noms-ecrans.ts';
import { APERCU_MAX, CIBLES_MAX, apercuDe, codeCritere, depotSuggestionsReel, suggestions } from '../../../../lib/campagnes.ts';
import type { Apercu } from '../../../../lib/campagnes.ts';
import { EnTete, EtatVide, Section, Vide } from '../../../../lib/affichage.tsx';
import { LIBELLE_ROUTE, libelleFlux, libelleMotif } from '../../../../lib/libelles.ts';
import { MOTIFS_DU_GRAPHE } from '../../../../../core/route/graphe.ts';
import { ROUTES } from '../../../../../core/route/types.ts';
import { CRITERES_VIDES, lireApercu, validerCriteres } from '../../../../../store/campagnes.ts';
import type { Criteres } from '../../../../../store/campagnes.ts';
import { FLUX, reglagesEnvoiManuel } from '../../../../../store/db.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import { FormulaireCampagne } from '../campagne-client.tsx';
import { Suggestions } from '../suggestions.tsx';
import '../../reglages/reglages.css';
import '../campagnes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Nouvelle campagne · SAV Brow.X' };

const NOMS = ['flux', 'etat', 'route', 'motif', 'exception', 'du', 'au', 'commande'] as const;
const EXCLUSIONS: Record<string, string> = {
  sans_fil: 'aucun fil', sans_demandeur: 'demandeur inconnu', fil_deja_cible: 'fil déjà ciblé par un dossier plus récent',
  meme_demandeur: 'même cliente qu\'un dossier plus récent', envoi_automatique_en_attente: 'envoi automatique en attente', message_manuel_en_attente: 'envoi manuel en attente',
  message_manuel_incertain: 'envoi manuel incertain', ticket_f1_en_cours: 'ticket F1 en cours', reponse_deja_partie: 'réponse déjà partie',
  reponse_en_cours_autre_fil: 'réponse en cours sur un autre fil du dossier',
};

// Valeurs en clair dans les listes (la valeur envoyée reste le code) : flux, réponse, motif.
const route = (v: string): string => (Object.hasOwn(LIBELLE_ROUTE, v) ? LIBELLE_ROUTE[v as keyof typeof LIBELLE_ROUTE] : v);
const motif = (v: string): string => libelleMotif(v) ?? v;

function Choix({ nom, libelle, valeurs, valeur, enClair = (v) => v }: {
  nom: string; libelle: string; valeurs: readonly string[]; valeur: string | null; enClair?: (v: string) => string;
}) {
  return (
    <label className="filtre">
      <span className="caption-mono secondaire">{libelle}</span>
      <select name={nom} defaultValue={valeur ?? ''} className="champ champ-filtre">
        <option value="">Tous</option>
        {valeurs.map((v) => <option key={v} value={v}>{enClair(v)}</option>)}
      </select>
    </label>
  );
}

function Jour({ nom, libelle, valeur }: { nom: string; libelle: string; valeur: string | null }) {
  return (
    <label className="filtre">
      <span className="caption-mono secondaire">{libelle}</span>
      <input type="date" name={nom} defaultValue={valeur ?? ''} className="champ champ-filtre" />
    </label>
  );
}

function TableApercu({ a }: { a: Apercu }) {
  return (
    <div className="tableau-cadre">
      <table className="empilable compacte">
        <caption className="masque">Aperçu de la sélection : cibles et dossiers exclus</caption>
        <thead><tr><th>Dossier</th><th>Flux</th><th>Fil retenu</th><th>Dernière décision</th><th>Commande</th><th>Sélection</th></tr></thead>
        <tbody>
          {a.lignes.map((l) => (
            <tr key={l.dossierId} data-dossier={l.dossierId} data-exclusion={l.exclusion ?? 'cible'}>
              <td data-libelle="Dossier" data-rang="1" className="td-court"><Link href={`/dossiers/${l.dossierId}`} className="code fort">n°&nbsp;{l.dossierId}</Link></td>
              <td data-libelle="Flux" data-rang="2">{l.flux === null ? <Vide /> : <span title={l.flux}>{libelleFlux(l.flux)}</span>}</td>
              <td data-libelle="Fil retenu" data-rang="2" className="code">{l.filId ?? <Vide />}{l.nbFils > 1 ? ` (sur ${l.nbFils})` : ''}</td>
              <td data-libelle="Dernière décision" data-rang="3">
                {l.route === null ? <Vide>aucune</Vide> : <span title={`${l.route}${l.motif ? ` · ${l.motif}` : ''}`}>{route(l.route)}{l.motif ? <span className="secondaire"> · {motif(l.motif)}</span> : null}</span>}
              </td>
              <td data-libelle="Commande" data-rang="2">{l.commande === null ? 'non' : 'oui'}</td>
              <td data-libelle="Sélection" data-rang="1" className="td-souple">{l.exclusion === null ? <span className="fort">cible</span> : <span className="cp-exclu" title={l.exclusion}>exclu : {EXCLUSIONS[l.exclusion] ?? l.exclusion}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function NouvelleCampagne({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  const p = await searchParams;
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) ?? 'equipe';
  const brut = Object.fromEntries(NOMS.map((n) => [n, typeof p[n] === 'string' ? p[n] : undefined]));
  const demande = p.voir === '1';
  let criteres: Criteres = CRITERES_VIDES;
  let refusCritere: string | null = null;
  try {
    criteres = validerCriteres(brut);
  } catch (e) {
    const code = codeCritere(e);
    if (code === null) throw e;
    refusCritere = code;
  }
  const { db } = base();
  // Suggestions en haut de la page (lecture en échec : aucune, la page reste utilisable) ; réservées à l'administration comme la page.
  const proposees = role === 'admin' ? await suggestions(depotSuggestionsReel(db), new Date()).catch(() => []) : [];
  const a = demande && refusCritere === null ? apercuDe(await lireApercu(db, criteres, new Date())) : null;
  const r = a !== null && role === 'admin' ? await reglagesEnvoiManuel(db).catch(() => ({ arret: true, actif: false })) : null;
  const raison = a === null ? null
    : a.trop ? `Plus de ${APERCU_MAX} dossiers : affiner les critères.`
    : a.cibles.length > CIBLES_MAX ? `${a.cibles.length} cibles : au plus ${CIBLES_MAX} par campagne, affiner les critères.`
    : r?.arret ? 'Arrêt général actif : aucune campagne ne se crée.'
    : null;
  const posees = Object.fromEntries(NOMS.flatMap((n) => (criteres[n] === null ? [] : [[n, String(criteres[n])]])));
  return (
    <>
      <EnTete
        ariane={[{ href: '/campagnes', libelle: NOM_CAMPAGNES }]}
        titre="Nouvelle campagne"
        phrase={`Une campagne agit sur des dossiers existants, chacun dans son propre fil avec la cliente. Jamais un envoi hors fil. Au plus ${CIBLES_MAX} cibles.`}
      />

      <Suggestions suggestions={proposees} />

      <form className="filtres" method="get" aria-label="Critères de sélection">
        <input type="hidden" name="voir" value="1" />
        <Choix nom="flux" libelle="Flux" valeurs={FLUX} valeur={criteres.flux} enClair={libelleFlux} />
        <Choix nom="etat" libelle="État" valeurs={['ouvert', 'clos']} valeur={criteres.etat} />
        <Choix nom="route" libelle="Dernière réponse" valeurs={ROUTES} valeur={criteres.route} enClair={route} />
        <Choix nom="motif" libelle="Dernier motif" valeurs={MOTIFS_DU_GRAPHE} valeur={criteres.motif} enClair={motif} />
        <Choix nom="exception" libelle="En exception" valeurs={['oui', 'non']} valeur={criteres.exception} />
        <Choix nom="commande" libelle="Commande citée" valeurs={['oui', 'non']} valeur={criteres.commande} />
        <Jour nom="du" libelle="Dernière activité du" valeur={criteres.du} />
        <Jour nom="au" libelle="au" valeur={criteres.au} />
        <button type="submit" className="bouton bouton-principal">Voir la sélection</button>
      </form>

      {refusCritere !== null && <p className="cp-alerte" role="alert">Critère refusé ({refusCritere.replace(/^critere_/, '')}) : aucune sélection.</p>}

      {a !== null && (
        <Section titre={`${a.cibles.length} cible${a.cibles.length > 1 ? 's' : ''} sur ${a.lignes.length}${a.trop ? '+' : ''} dossier${a.lignes.length > 1 ? 's' : ''}`} id="titre-apercu">
          {a.lignes.length === 0 ? <EtatVide variante="ligne">Aucun dossier pour ces critères.</EtatVide> : <TableApercu a={a} />}
        </Section>
      )}

      {a !== null && (
        <Section titre="Créer la campagne" id="titre-creer">
          {role !== 'admin'
            ? <p className="secondaire marge-nulle rg-reserve" data-refus="reserve_admin">Réservé aux adresses d&apos;administration : une campagne peut faire partir des envois.</p>
            : <FormulaireCampagne criteres={posees} nombre={a.cibles.length} raison={raison} envoiManuelActif={r?.actif === true} />}
        </Section>
      )}
    </>
  );
}
