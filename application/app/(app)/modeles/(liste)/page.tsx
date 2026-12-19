// Réponses types (docs/ux-equipe.md §3.8 bis, lot U7). Équipe : tous les textes que le service peut envoyer aux clientes (T1 à T13, T15, T16, T18, dérivés de MODELES), rangés par sujet (FLUX_DU_CODE, libellés
// FLUX_EQUIPE), chacun par son nom, jamais son code, avec l'état du sujet en mots tiré de la phrase de la barre (reglages/etat-lu.ts : en pause
// ou illisible, aucun état de sujet, la phrase est dite une fois en tête) et la date de sa dernière modification, sans adresse (« vous »,
// « Simon », « l'équipe »). Administration : la même liste, puis le tableau d'avant (lot L5a : les 21 modèles, tickets Futurlog
// compris, version active, empreinte, flux et mode), inchangé, sous « Détails techniques ». Groupe (liste) : son loading.tsx n'enveloppe pas
// /modeles/[code].
import Link from 'next/link';
import type { ReactNode } from 'react';
import { EnTeteEquipe } from '../../../../components/crm.tsx';
import { ReglagesEcran } from '../../../../components/reglages-ecran.tsx';
import { base } from '../../../../lib/base.ts';
import { DOSSIER_MODELES_APP } from '../../../../lib/dossier-modeles.ts';
import { Marqueur, dateParis, familleMode } from '../../../../lib/affichage.tsx';
import type { Famille } from '../../../../lib/affichage.tsx';
import type { EtatSujet, PhraseEtat } from '../../../../lib/etat-service.ts';
import { CODES_CATALOGUE_EQUIPE, CODES_EQUIPE, NOM_MODELE, aCompleter, decouperBloc, marqueursDuTexte, segmentsDe } from '../../../../lib/modeles.ts';
import { auth } from '../../../../auth.ts';
import { lireEtatService, quiPourEquipe } from '../../reglages/etat-lu.ts';
import { roleCourant } from '../../../../lib/role.ts';
import { ETAT_SUJET_EQUIPE, FLUX_EQUIPE, NAVIGATION, REPONSES_TYPES, VALEURS_EQUIPE } from '../../../../lib/vocabulaire-equipe.ts';
import { REPONDRE, REPONSES_EQUIPE, libelleVariable } from '../../../../lib/vocabulaire-repondre.ts';
import { listerReponses } from '../../../../../store/reponses-equipe.ts';
import type { ReponseEquipe } from '../../../../../store/reponses-equipe.ts';
import { renommer, supprimer } from '../commandes-reponses-equipe.ts';
import { corriger, couper } from '../commandes-appris.ts';
import { ModelesAppris } from '../../../../components/modeles-appris.tsx';
import { listerAppris } from '../../../../../store/redactions.ts';
import { CODES_MODELE, empreinteModele, estCodeTicket, fichierDuModele, lireMd } from '../../../../../core/modeles.ts';
import type { CodeModele } from '../../../../../core/modeles.ts';
import { FLUX_DU_CODE } from '../../../../../store/db.ts';
import { modelesEffectifs, requeteValidationsActives } from '../../../../../store/modeles.ts';
import type { ModeleEffectif } from '../../../../../store/modeles.ts';
import { reglagesAffiches } from '../../../../../store/reglages.ts';
import { Catalogue } from '../../../../components/catalogue-modeles.tsx';
import type { FiltreCatalogue, LigneCatalogue } from '../../../../components/catalogue-modeles.tsx';
import { ValeursManquantes } from '../../../../components/valeurs-modele.tsx';
import { FiltreReponsesTypes } from '../../../../components/filtre-reponses-types.tsx';
import { lireLignesValeurs } from '../../../../../store/valeurs-lecture.ts';
import { valeursVides } from '../../../../../core/valeurs.ts';
import { ToutesLesInformations } from '../../../../components/informations-textes.tsx';
import '../modeles.css';
import '../../reglages/reglages.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: `${REPONSES_TYPES.titre} · SAV Brow.X` };

const FAMILLE_SUJET: Record<EtatSujet, Famille> = { observe: 'etat-ombre', prepare: 'etat-brouillon', repond: 'etat-envoi', pause: 'etat-attention' };
const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' });

// Un sujet de plus de REPLI_AU_DELA réponses est replié (la page faisait plus de 20 000 px) ; la recherche en tête l'ouvre.
export const REPLI_AU_DELA = 6;
export function Repli({ n, ouvert = false, children }: { n: number; ouvert?: boolean; children: ReactNode }) {
  if (n <= REPLI_AU_DELA) return <>{children}</>;
  return (
    <details className="rt-replie" open={ouvert || undefined}>
      <summary className="bouton bouton-secondaire"><span className="rt-ferme">Voir les {n} réponses</span><span className="rt-ouvert">Replier</span></summary>
      {children}
    </details>
  );
}

function ListeEquipe({ modeles, p, courante }: { modeles: ModeleEffectif[]; p: PhraseEtat; courante: string }) {
  const par = new Map(modeles.map((m) => [m.code, m]));
  // En pause ou illisible, phraseEtat ne rend aucun sujet : aucun marqueur (jamais « Je réponds seule » pendant une pause).
  const etats = new Map(p.sujets.map((x) => [x.flux, x.etat]));
  const groupes = Object.keys(FLUX_EQUIPE)
    .map((flux) => ({ flux, codes: CODES_EQUIPE.filter((c) => FLUX_DU_CODE[c] === flux) }))
    .filter((g) => g.codes.length > 0);
  return (
    <div className="rt-groupes" id="rt-par-sujet">
      {groupes.map(({ flux, codes }) => {
        const etat = etats.get(flux) ?? null;
        return (
          <section key={flux} className="rt-groupe" aria-labelledby={`sujet-${flux}`} data-sujet={flux}>
            <div className="rt-groupe-tete">
              <h2 className="display-sm" id={`sujet-${flux}`}>{FLUX_EQUIPE[flux]}</h2>
              {etat !== null && <Marqueur famille={FAMILLE_SUJET[etat]}>{ETAT_SUJET_EQUIPE[etat]}</Marqueur>}
            </div>
            <Repli n={codes.length}>
            <ul className="rt-liste">
              {codes.map((c) => {
                const m = par.get(c);
                const v = m?.version ?? null;
                // Texte d'origine validé tel quel (copie identique au fichier) : « Texte d'origine, validé », jamais « Modifié ».
                const origine = v !== null && m!.empreinte === empreinteModele(lireMd(fichierDuModele(c), DOSSIER_MODELES_APP));
                return (
                  <li key={c} data-reponse={c}>
                    <Link className="rt-ligne" href={`/modeles/${c}`}>
                      <span className="rt-nom">{NOM_MODELE[c]}</span>
                      <span className="caption secondaire">{v === null ? REPONSES_TYPES.texteOrigine : origine ? VALEURS_EQUIPE.origineValidee : REPONSES_TYPES.modifiee(jour.format(v.creeLe), quiPourEquipe(v.auteur, courante))}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            </Repli>
          </section>
        );
      })}
    </div>
  );
}

const RETOUR_REPONSE: Record<string, string> = {
  renommee: REPONSES_EQUIPE.renommee, supprimee: REPONSES_EQUIPE.supprimee, introuvable: REPONSES_EQUIPE.introuvable, titre: REPONDRE.titreInvalide,
};

// Réponses enregistrées par l'équipe (lot « Répondre ») : usage manuel, dans « Répondre » sur une demande ; ici, renommer et supprimer.
function ReponsesEquipe({ reponses, courante, retour }: { reponses: ReponseEquipe[]; courante: string; retour: string | null }) {
  return (
    <section className="rt-groupe rt-equipe" aria-labelledby="titre-reponses-equipe" data-reponses-equipe>
      <div className="rt-groupe-tete">
        <h2 className="display-sm" id="titre-reponses-equipe">{REPONSES_EQUIPE.titre}</h2>
      </div>
      <p className="secondaire marge-nulle">{REPONSES_EQUIPE.intro}</p>
      {retour !== null && Object.hasOwn(RETOUR_REPONSE, retour) && (
        <p className={`rg-message marge-nulle ${retour === 'renommee' || retour === 'supprimee' ? 'etat-envoi' : 'etat-attention'}`} role="status">{RETOUR_REPONSE[retour]}</p>
      )}
      {reponses.length === 0 ? <p className="secondaire marge-nulle" data-vide>{REPONSES_EQUIPE.vide}</p> : (
        <ul className="rt-liste">
          {reponses.map((r) => (
            <li key={r.id} className="rt-equipe-ligne" data-reponse-equipe={r.id}>
              <div className="rt-equipe-tete">
                <span className="rt-nom">{r.titre}</span>
                <span className="caption secondaire">{REPONSES_EQUIPE.par(quiPourEquipe(r.creePar, courante), jour.format(r.creeLe))}</span>
              </div>
              <pre className="rt-equipe-texte">{segmentsDe(r.texte).map((x, i) => ('variable' in x ? <span key={i} className="rt-variable">{libelleVariable(x.variable)}</span> : 'marqueur' in x ? `{A_RENSEIGNER:${x.marqueur}}` : x.texte))}</pre>
              <div className="rt-equipe-actions">
                <form action={renommer} className="form-ligne">
                  <input type="hidden" name="id" value={r.id} />
                  <label className="champ-etiquete rt-equipe-nom">
                    <span className="caption secondaire">{REPONSES_EQUIPE.nouveauNom}</span>
                    <input name="titre" className="champ" type="text" maxLength={80} required defaultValue={r.titre} autoComplete="off" />
                  </label>
                  <button type="submit" className="bouton bouton-secondaire">{REPONSES_EQUIPE.renommer}</button>
                </form>
                <form action={supprimer} className="form-ligne">
                  <input type="hidden" name="id" value={r.id} />
                  <label className="rg-case">
                    <input type="checkbox" name="confirme" value="oui" required />
                    <span>{REPONSES_EQUIPE.confirmerSuppression}</span>
                  </label>
                  <button type="submit" className="bouton bouton-secondaire">{REPONSES_EQUIPE.supprimer}</button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { db } = base();
  const [role, session, p, modeles, reponses, recherche, actives] = await Promise.all([
    roleCourant(), auth(), lireEtatService(), modelesEffectifs(db, DOSSIER_MODELES_APP, CODES_MODELE), listerReponses(db).catch(() => []), searchParams,
    requeteValidationsActives(db),
  ]);
  // Lot V (H12 a) : valeurs proposées ; base sans la table 0051 (migration pas encore jouée) : aucune ligne, la page reste celle d'avant.
  const lignesValeurs = await lireLignesValeurs(db).catch(() => null);
  // Voie C : modèles appris ; base sans la table 0062 (migration pas encore jouée) : la section n'est pas montrée.
  const appris = await listerAppris(db).catch(() => null);
  const maintenant = new Date();
  const contenuDe = new Map(actives.map((a) => [a.code, a.contenu]));
  const versionDe = new Map(modeles.map((m) => [m.code as string, m.version]));
  // Revue adverse du lot V (V4) : marqueurs encore présents dans le texte actif de chaque réponse ; une valeur écrite dans le texte de toutes les
  // réponses qui la portent sort de « Ce qu'il me manque » (core/valeurs.ts valeursVides).
  const marqueursActifs = new Map<string, ReadonlySet<string>>();
  const lignes: LigneCatalogue[] = CODES_CATALOGUE_EQUIPE.map((code) => {
    const corps = decouperBloc(contenuDe.get(code) ?? lireMd(fichierDuModele(code as CodeModele), DOSSIER_MODELES_APP))?.corps ?? '';
    marqueursActifs.set(code, new Set(marqueursDuTexte(corps)));
    const v = versionDe.get(code) ?? null;
    const fichier = lireMd(fichierDuModele(code as CodeModele), DOSSIER_MODELES_APP);
    return { code, manque: aCompleter(code, corps, lignesValeurs ?? [], maintenant), quand: v === null ? REPONSES_TYPES.texteOrigine : contenuDe.get(code) === fichier ? VALEURS_EQUIPE.origineValidee : REPONSES_TYPES.modifiee(jour.format(v.creeLe), quiPourEquipe(v.auteur, session?.user?.email ?? '')) };
  });
  const filtre: FiltreCatalogue = recherche.voir === 'a-completer' ? 'a_completer' : recherche.voir === 'a-verifier' ? 'a_verifier' : 'tous';
  const retourValeur = typeof recherche.valeur === 'string' && typeof recherche.cle === 'string' ? { cle: recherche.cle, issue: recherche.valeur } : null;
  // Pause ou illisible : la phrase du service, une fois ; tout en observation : « J'observe », rien ne part seul.
  const etatDit = p.cas !== 'marche' ? p.longue[0] : p.sujets.every((x) => x.etat === 'observe') ? REPONSES_TYPES.introObserve : null;
  return (
    <>
      <EnTeteEquipe ariane={[{ href: '/reglages', libelle: NAVIGATION.reglages }]} titre={REPONSES_TYPES.titre} courant={REPONSES_TYPES.titre}
        phrase={<p className="secondaire marge-nulle">{REPONSES_TYPES.intro}</p>} />
      <ReglagesEcran ecran="reponses_types" q={recherche} />
      <FiltreReponsesTypes parties={[
        { ancre: 'rt-par-sujet', libelle: 'Par sujet' }, { ancre: 'titre-catalogue', libelle: 'Autres réponses' },
        ...(lignesValeurs === null ? [] : [{ ancre: 'titre-manques', libelle: 'À renseigner' }]),
        ...(appris === null ? [] : [{ ancre: 'titre-appris', libelle: 'Appris par le service' }]),
        { ancre: 'titre-reponses-equipe', libelle: 'Réponses de l’équipe' },
      ]} />
      {etatDit !== null && etatDit !== undefined && <p className={`rg-message rt-message rt-etat marge-nulle ${p.cas === 'marche' ? 'etat-ombre' : 'etat-echec'}`} data-cas={p.cas}>{etatDit}</p>}
      <ListeEquipe modeles={modeles} p={p} courante={session?.user?.email ?? ''} />
      <Catalogue lignes={lignes} filtre={filtre} valeursIllisibles={lignesValeurs === null} />
      {/* Parcours réel du lot V (défaut 4) : lecture en panne dite, jamais une liste retirée en silence. */}
      {lignesValeurs === null
        ? <p className="rg-message rt-message etat-echec marge-nulle" role="status" data-valeurs-illisibles="">{VALEURS_EQUIPE.lectureEnPanne}</p>
        : <ValeursManquantes vides={valeursVides(new Set(lignesValeurs.map((l) => l.cle)), marqueursActifs)} retour={retourValeur} />}
      {appris !== null && <ModelesAppris modeles={appris} retour={typeof recherche.appris === 'string' ? recherche.appris : null} corriger={corriger} couper={couper}
        filtre={recherche['appris-voir'] === 'a-personnaliser' ? 'a_personnaliser' : 'tous'} />}
      <ToutesLesInformations />
      <ReponsesEquipe reponses={reponses} courante={session?.user?.email ?? ''} retour={typeof recherche.reponse === 'string' ? recherche.reponse : null} />
      {role === 'admin' && <DetailsTechniques modeles={modeles} />}
    </>
  );
}

async function DetailsTechniques({ modeles }: { modeles: ModeleEffectif[] }) {
  const reglages = await reglagesAffiches(base().db);
  return (
    <>
      {(
      <section className="section rt-technique" aria-labelledby="details-techniques">
      <div className="entete-section">
        <h2 className="display-sm" id="details-techniques">Détails techniques</h2>
        <span className="caption secondaire">Les {modeles.length} modèles, tickets Futurlog et catalogue H10 compris. Chaque enregistrement crée une version, journalisée ; sans version en base, le fichier du dépôt fait foi.</span>
      </div>
      <details className="rt-replie" data-replie="technique">
      <summary className="bouton bouton-secondaire"><span className="rt-ferme">Voir le tableau des {modeles.length} modèles</span><span className="rt-ouvert">Replier</span></summary>
      <div className="tableau-cadre">
        <table className="empilable md-liste">
          <caption className="masque">Modèles et version active</caption>
          <thead><tr><th scope="col">Modèle</th><th scope="col">Version active</th><th scope="col">Empreinte</th><th scope="col">Flux et mode</th></tr></thead>
          <tbody>
            {modeles.map((m) => {
              const flux = estCodeTicket(m.code) ? null : FLUX_DU_CODE[m.code] ?? null;
              const mode = flux === null ? null : reglages[`mode_${flux}`]?.effective ?? null;
              return (
                <tr key={m.code} data-modele={m.code} data-source={m.source}>
                  <td data-libelle="Modèle">
                    <Link className="md-lien" href={`/modeles/${m.code}`}><span className="code">{m.code}</span> {NOM_MODELE[m.code]}</Link>
                  </td>
                  <td data-libelle="Version active">
                    {m.version === null
                      ? <Marqueur famille="etat-clos">fichier du dépôt</Marqueur>
                      : <span className="rangee"><Marqueur famille="etat-envoi">{`version ${m.version.rang}`}</Marqueur><span className="caption secondaire">{m.version.auteur}, {dateParis(m.version.creeLe)}</span></span>}
                  </td>
                  <td className="code" data-libelle="Empreinte">{m.empreinte.slice(0, 12)}</td>
                  <td data-libelle="Flux et mode">
                    {flux === null
                      ? <span className="caption secondaire">{m.code.startsWith('F') ? 'ticket Futurlog' : 'catalogue H10, hors routeur'}</span>
                      : <Link className="md-lien rangee" href="/reglages"><span className="code">{flux}</span><Marqueur famille={familleMode(mode)}>{mode ?? 'illisible'}</Marqueur></Link>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </details>
      </section>
      )}
    </>
  );
}
