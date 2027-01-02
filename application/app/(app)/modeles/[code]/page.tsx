// Une réponse type (docs/ux-equipe.md §3.8 bis, lot U7 ; docs/application.md §2, phase 7, lot L5a pour les détails techniques).
// Équipe : le nom du texte, son sujet, son objet, et l'éditeur du texte envoyé, informations remplies en marqueurs (components/editeur-modele.tsx,
// EditeurTexte) et ses derniers changements (qui, quand : MODELES-JOURNAL-VISIBLE) ; aucun code, aucun fichier, aucune différence, aucune adresse. Sujet réglé pour répondre seul : le texte se lit, seul Simon le
// change (garde serveur dans commandes-modeles.ts). Les tickets Futurlog (F1 à F5) ne sont pas des réponses aux clientes : l'équipe est
// renvoyée vers la liste. Administration : la même vue, puis les détails techniques d'avant, inchangés (version active, éditeur du fichier entier
// avec aperçu, variables d'exemple, historique, retour à une version).
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { EnTeteEquipe } from '../../../../components/crm.tsx';
import { EditeurModele, EditeurTexte } from '../../../../components/editeur-modele.tsx';
import { HistoriqueModeleEquipe, VERSIONS_EQUIPE } from '../../../../components/historique-modele-equipe.tsx';
import { base } from '../../../../lib/base.ts';
import { DOSSIER_MODELES_APP } from '../../../../lib/dossier-modeles.ts';
import { Marqueur, dateParis, familleMode } from '../../../../lib/affichage.tsx';
import { diffLignes, diffResume } from '../../../../lib/diff.ts';
import { NOM_MODELE, aCompleter, decouperBloc, descriptionValeur, ficheDuCatalogue, detailLisible, estCodeEquipe, libelleVariable, marqueursDuTexte, messageRefus, objetDe, refusTexteEquipe, segmentsDe } from '../../../../lib/modeles.ts';
import type { Recherche } from '../../../../lib/filtres.ts';
import { roleCourant } from '../../../../lib/role.ts';
import { CATALOGUE_EQUIPE, FLUX_EQUIPE, NAVIGATION, REPONSES_TYPES, VALEURS_EQUIPE } from '../../../../lib/vocabulaire-equipe.ts';
import { auth } from '../../../../auth.ts';
import { quiPourEquipe } from '../../reglages/etat-lu.ts';
import { VARIABLES_PERMISES, empreinteModele, estCodeModele, estCodeNouveau, estCodeTicket, exemplesDuCode, fichierDuModele, lireMd } from '../../../../../core/modeles.ts';
import { FLUX_DU_CODE } from '../../../../../store/db.ts';
import { contenuActif, requeteHistorique, requeteRetoursAuFichier, requeteValidationsActives, requeteVersionsActives, validationUtile } from '../../../../../store/modeles.ts';
import { reglagesAffiches } from '../../../../../store/reglages.ts';
import { listerReponses } from '../../../../../store/reponses-equipe.ts';
import { revenir, validerTexte } from '../commandes-modeles.ts';
import { RangeesValeurs } from '../../../../components/valeurs-modele.tsx';
import { InformationsDuTexte } from '../../../../components/informations-textes.tsx';
import { lireLignesValeurs } from '../../../../../store/valeurs-lecture.ts';
import { codesDeValeur, REPONSES_RETIREES } from '../../../../../core/valeurs.ts';
import '../modeles.css';
import '../../reglages/reglages.css';

export const dynamic = 'force-dynamic';

// Titre d'onglet : le nom du texte, comme le titre de la page ; jamais le code.
export async function generateMetadata({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return { title: `${estCodeModele(code) ? NOM_MODELE[code] : REPONSES_TYPES.titre} · SAV Brow.X` };
}

const VERSIONS_MAX = 200;
const seule = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' });

function Diff({ avant, apres }: { avant: string; apres: string }) {
  const lignes = diffResume(diffLignes(avant, apres));
  if (lignes.length === 0) return <p className="caption secondaire marge-nulle">Texte identique.</p>;
  return (
    <pre className="md-diff">
      {lignes.map((l, k) => l.sorte === 'coupure'
        ? <span key={k} className="md-diff-coupure">…{'\n'}</span>
        : <span key={k} className={`md-diff-${l.sorte}`}>{l.sorte === 'ajoutee' ? '+ ' : l.sorte === 'retiree' ? '- ' : '  '}{l.texte}{'\n'}</span>)}
    </pre>
  );
}

// Texte de Brow.X (objet) avec ses informations remplies en marqueurs, en lecture seule.
function TexteAvecMarqueurs({ texte }: { texte: string }) {
  return <>{segmentsDe(texte).map((x, i) => ('variable' in x ? <span key={i} className="rt-variable">{libelleVariable(x.variable)}</span> : 'marqueur' in x ? <span key={i} className="rt-a-renseigner">{VALEURS_EQUIPE.marqueur(x.marqueur.replace(/_/g, ' '))}</span> : <span key={i}>{x.texte}</span>))}</>;
}

// Validation du texte en vigueur (H11) : qui l'a validé et quand ; sinon le bouton « Valider ce texte tel quel », seulement là où la porte H8 s'en sert
// (validationUtile : ailleurs il figerait une copie du fichier). Retour au texte précédent, et au texte d'origine dès qu'il y a deux versions. Équipe et administration.
// Parcours réel (2026-11-18, défaut 3) : jamais proposé tant qu'une case « À renseigner » reste (`incomplet`) ; le magasin le refuse aussi (a_completer).
async function Validation({ code, attendue, courante, incomplet }: { code: string; attendue: string; courante: string; incomplet: boolean }) {
  const { db } = base();
  const [actives, versions] = await Promise.all([requeteValidationsActives(db), requeteHistorique(db, code as never, 2)]);
  const v = actives.find((a) => a.code === code) ?? null;
  const active = versions.find((x) => x.active) ?? null;
  const precedente = active === null ? null : (versions.find((x) => !x.active && x.id < active.id)?.id ?? 'fichier');
  return (
    <section className="ct-validation" aria-label={VALEURS_EQUIPE.valider} data-validation={v?.valideePar ? 'validee' : 'non'}>
      <p className="secondaire marge-nulle">{v?.valideePar && v.valideeLe ? VALEURS_EQUIPE.validePar(quiPourEquipe(v.valideePar, courante), jour.format(v.valideeLe)) : VALEURS_EQUIPE.nonValide}{v?.valideePar && incomplet ? ` ${VALEURS_EQUIPE.valideMaisACompleter}` : ''}</p>
      {!v?.valideePar && validationUtile(code) && !incomplet && (
        <form action={validerTexte}>
          <input type="hidden" name="code" value={code} />
          <input type="hidden" name="attendue" value={attendue} />
          <button type="submit" className="bouton bouton-secondaire">{VALEURS_EQUIPE.valider}</button>
        </form>
      )}
      {precedente !== null && (
        <form action={revenir}>
          <input type="hidden" name="code" value={code} />
          <input type="hidden" name="attendue" value={attendue} />
          <input type="hidden" name="version" value={precedente} />
          <button type="submit" className="bouton bouton-secondaire">{precedente === 'fichier' ? VALEURS_EQUIPE.revenirOrigine : VALEURS_EQUIPE.revenirPrecedent}</button>
        </form>
      )}
      {/* Deux retours de suite alternent entre les deux dernières versions : le texte d'origine reste toujours accessible (revue de la tranche 3a). */}
      {precedente !== null && precedente !== 'fichier' && (
        <form action={revenir}>
          <input type="hidden" name="code" value={code} />
          <input type="hidden" name="attendue" value={attendue} />
          <input type="hidden" name="version" value="fichier" />
          <button type="submit" className="bouton bouton-secondaire">{VALEURS_EQUIPE.revenirOrigine}</button>
        </form>
      )}
    </section>
  );
}

export default async function Page({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<Recherche> }) {
  const { code } = await params;
  if (!estCodeModele(code)) notFound();
  const role = (await roleCourant()) ?? 'equipe';
  if (role !== 'admin' && !estCodeEquipe(code)) redirect('/modeles');
  const r = await searchParams;
  const { db } = base();
  // Équipe : la version active (qui, quand) et, MODELES-JOURNAL-VISIBLE, les derniers changements (qui, quand) ; les différences restent aux détails techniques.
  const [actif, actives, session, historique, retours] = await Promise.all([contenuActif(db, code, DOSSIER_MODELES_APP), requeteVersionsActives(db), auth(),
    requeteHistorique(db, code, VERSIONS_EQUIPE + 1), requeteRetoursAuFichier(db, code, VERSIONS_EQUIPE)]);
  const active = actives.find((v) => v.code === code) ?? null;
  const attendue = empreinteModele(actif); // version effective vue par cette page : conflit refusé si elle change avant l'écriture
  const fait = seule(r.fait);
  const bloc = decouperBloc(actif);
  const flux = estCodeTicket(code) ? null : FLUX_DU_CODE[code] ?? null;
  const objet = objetDe(actif);
  const valide = seule(r.valide);
  // Retour : au fichier, à une version (revenu=1), enregistrement ; un texte du catalogue ne part pas seul (jamais « les prochaines réponses »), sauf T200 (PRODUIT-MANQUANT-1228).
  const retour = fait !== undefined ? (fait === 'fichier' ? REPONSES_TYPES.revenu : seule(r.revenu) !== undefined ? VALEURS_EQUIPE.revenu
    : estCodeNouveau(code) && code !== 'T200' ? CATALOGUE_EQUIPE.enregistre : REPONSES_TYPES.enregistre) : seule(r.inchange) !== undefined ? REPONSES_TYPES.identique
    : valide !== undefined ? VALEURS_EQUIPE.valide : null;
  // Texte d'origine validé tel quel (copie identique au fichier) : jamais « Modifié ».
  const origine = active !== null && actif === lireMd(fichierDuModele(code), DOSSIER_MODELES_APP);
  const refusEquipe = role !== 'admin' && seule(r.refus) !== undefined ? refusTexteEquipe(seule(r.refus)!, detailLisible(seule(r.detail)), VARIABLES_PERMISES[code]) : null;
  // Valeurs à renseigner (H10) : celles du texte, avec leur description ; celles des conditions, listées seulement (aucune saisie : tranche 6).
  // Lot V (H12 a) : les valeurs proposées de ce code, dans l'ordre du catalogue ; base sans la table 0051 : aucune ligne, la page d'avant.
  const ordre = (ficheDuCatalogue(code)?.valeurs ?? []).map((v) => v.nom);
  // Parcours réel du lot V (défaut 4) : lecture en panne dite sous le titre ; la page reste lisible, sans rangée de valeur.
  const luesValeurs = await lireLignesValeurs(db).catch(() => null);
  const lignesValeurs = (luesValeurs ?? []).filter((l) => codesDeValeur(l.cle).includes(code)).sort((a, b) => ordre.indexOf(a.cle) - ordre.indexOf(b.cle));
  const avecLigne = new Set(lignesValeurs.map((l) => l.cle));
  // Un seul instant pour la page : l'état d'une valeur (rangée) et ce qui manque au texte se jugent ensemble (parcours réel : 500 après « C'est juste »).
  const maintenant = new Date();
  const manque = aCompleter(code, bloc?.corps ?? '', lignesValeurs, maintenant);
  // Une valeur qui a une ligne se corrige dans sa rangée (historique, vérification), jamais par le champ de l'éditeur.
  const valeurs = marqueursDuTexte(bloc?.corps ?? '').filter((nom) => !avecLigne.has(nom)).map((nom) => ({ nom, description: descriptionValeur(code, nom) }));
  const retourValeur = seule(r.valeur) !== undefined && seule(r.cle) !== undefined ? { cle: seule(r.cle)!, issue: seule(r.valeur)! } : null;
  // Phrase sous le titre : jamais « peut partir » ; à revoir d'abord, puis valeur proposée à vérifier.
  const phraseValeurs = manque.revoir.length > 0 ? VALEURS_EQUIPE.phraseARevoir : manque.aVerifier.length > 0 ? VALEURS_EQUIPE.pasEncore : null;
  // Réponse retirée (V-T85, revue adverse du lot V) : ni éditeur, ni validation, ni champ de valeur ; le texte se lit seulement. L'action le refuse aussi.
  const retiree = Object.hasOwn(REPONSES_RETIREES, code);
  const editeur = estCodeEquipe(code) && bloc !== null && !retiree;
  // « Partir d'une réponse enregistrée » (H12 c) : les réponses de l'équipe, lues seulement quand l'éditeur est là.
  const reponsesEnregistrees = editeur ? await listerReponses(db) : [];
  // Informations proposées par « Ajouter » : jamais un refus prévisible. Le lien du portail seulement si le texte en a déjà un ; T3 garde un seul
  // n° de commande (sa variante sans n° remplace cette ligne) ; le prénom, l'éditeur ne le propose que s'il manque, dans « Bonjour …, ».
  const variables = VARIABLES_PERMISES[code].filter((v) => (v !== 'lien_portail' || (bloc?.corps ?? '').includes('{lien_portail}')) && !(code === 'T3' && v === 'numero_commande'));
  return (
    <>
      {/* En-tête de U5 (components/crm.tsx) : fil de navigation nommé « Vous êtes ici » (« Fil d'Ariane » d'EnTete est un mot interdit). */}
      <EnTeteEquipe
        ariane={[{ href: '/reglages', libelle: NAVIGATION.reglages }, { href: '/modeles', libelle: REPONSES_TYPES.titre }]}
        titre={NOM_MODELE[code]}
        courant={NOM_MODELE[code]}
        marqueurs={flux !== null && Object.hasOwn(FLUX_EQUIPE, flux) ? <Marqueur famille="etat-clos">{FLUX_EQUIPE[flux]}</Marqueur>
          : ficheDuCatalogue(code) !== null ? <Marqueur famille="etat-clos">{CATALOGUE_EQUIPE.familles[ficheDuCatalogue(code)!.famille]}</Marqueur> : undefined}
        phrase={<p className="secondaire marge-nulle">{active === null ? REPONSES_TYPES.texteOrigine : origine ? (manque.texte.length > 0 ? VALEURS_EQUIPE.origineACompleter : VALEURS_EQUIPE.origineValidee) : REPONSES_TYPES.modifiee(jour.format(active.creeLe), quiPourEquipe(active.auteur, session?.user?.email ?? ''))}</p>}
      />
      {/* Le retour d'un enregistrement vit dans l'éditeur (masqué dès une frappe ou un refus) ; ici seulement s'il n'y a pas d'éditeur. */}
      {retour !== null && (!editeur || valide !== undefined) && <p className="rg-message md-fait rt-message marge-nulle" role="status">{retour}</p>}
      {refusEquipe !== null && <p className="rg-message md-refus rt-message marge-nulle" role="alert">{refusEquipe}</p>}
      {phraseValeurs !== null && <p className={`rg-message rt-message marge-nulle ${manque.revoir.length > 0 ? 'etat-echec' : 'etat-brouillon'}`} data-phrase-valeurs={manque.revoir.length > 0 ? 'a_revoir' : 'a_verifier'}>{phraseValeurs}</p>}
      {luesValeurs === null && <p className="rg-message rt-message etat-echec marge-nulle" role="status" data-valeurs-illisibles="">{VALEURS_EQUIPE.lectureEnPanne}</p>}
      {retiree && <p className="rg-message etat-attention rt-message marge-nulle" data-reponse-retiree="">{VALEURS_EQUIPE.reponseRetiree}</p>}
      {retiree && bloc !== null && <section className="carte rt-carte" aria-label={REPONSES_TYPES.champ}><p className="md-rendu"><TexteAvecMarqueurs texte={bloc.corps} /></p></section>}
      {editeur && <Validation code={code} attendue={attendue} courante={session?.user?.email ?? ''} incomplet={manque.texte.length > 0} />}

      {editeur && (
        <section className="carte rt-carte" aria-label={REPONSES_TYPES.champ}>
          <div className="rt-objet">
            <span className="rt-etiquette">{REPONSES_TYPES.objet}</span>
            <p className="marge-nulle">{objet === null ? <span className="secondaire">{REPONSES_TYPES.objetConversation}</span> : <TexteAvecMarqueurs texte={objet} />}</p>
          </div>
          {manque.texte.length > 0 && <p className="rg-message etat-attention marge-nulle" data-a-completer="">{CATALOGUE_EQUIPE.pretSaufValeur}</p>}
          <EditeurTexte key={attendue} code={code} corps={bloc.corps} attendue={attendue} variables={variables} retour={valide !== undefined ? null : retour} valeurs={valeurs}
            depart={reponsesEnregistrees.map((x) => ({ id: x.id, titre: x.titre, texte: x.texte }))} permises={VARIABLES_PERMISES[code]} departChoisi={seule(r.depart) ?? ''} />
          <InformationsDuTexte code={code} />
          {manque.condition.length > 0 && (
            <div className="rt-valeurs" data-valeurs-plus-tard="">
              <span className="rt-etiquette">{VALEURS_EQUIPE.plusTardTitre}</span>
              <p className="caption secondaire marge-nulle">{VALEURS_EQUIPE.plusTardIntro}</p>
              <ul className="ct-manques">{manque.condition.map((v) => <li key={v.nom}>{v.description}</li>)}</ul>
            </div>
          )}
          <RangeesValeurs code={code} lignes={lignesValeurs} qui={(a) => quiPourEquipe(a, session?.user?.email ?? '')} retour={retourValeur} maintenant={maintenant} />
        </section>
      )}

      {editeur && <HistoriqueModeleEquipe enPlus={historique.length > VERSIONS_EQUIPE}
        versions={historique.slice(0, VERSIONS_EQUIPE).map((v) => ({ id: v.id, qui: quiPourEquipe(v.auteur, session?.user?.email ?? ''), le: v.creeLe, active: v.active }))}
        retours={retours.map((x) => ({ id: x.id, qui: quiPourEquipe(x.auteur, session?.user?.email ?? ''), le: x.le }))} />}

      {role === 'admin' && <DetailsTechniques code={code} r={r} actif={actif} attendue={attendue} />}
    </>
  );
}

// Administration : le contenu d'avant le lot U7, inchangé, sous « Détails techniques ».
async function DetailsTechniques({ code, r, actif, attendue }: { code: Parameters<typeof fichierDuModele>[0]; r: Recherche; actif: string; attendue: string }) {
  const { db } = base();
  const versions = await requeteHistorique(db, code, VERSIONS_MAX); // la plus récente d'abord, bornée
  const active = versions.find((v) => v.active) ?? null;
  const fichier = lireMd(fichierDuModele(code), DOSSIER_MODELES_APP);
  const flux = estCodeTicket(code) ? null : FLUX_DU_CODE[code] ?? null;
  const mode = flux === null ? null : (await reglagesAffiches(db))[`mode_${flux}`]?.effective ?? null;
  const refus = seule(r.refus);
  const exemples = exemplesDuCode(code); // variables permises pour ce code seulement (core/modeles.ts, VARIABLES_PERMISES)
  const rang = (i: number) => versions.length - i; // n° de la version, 1 = la première enregistrée
  return (
    <section className="section rt-technique" aria-labelledby="details-techniques">
      <div className="entete-section">
        <h2 className="display-sm" id="details-techniques">Détails techniques</h2>
        <span className="caption secondaire"><span className="code">{code}</span> · fichier du dépôt : <span className="code">{fichierDuModele(code)}</span></span>
      </div>
      <p className="secondaire marge-nulle">Seuls les modèles écrits par Brow.X partent ; aucun texte n&apos;est rédigé automatiquement.</p>
      <div className="rangee md-etat" data-source={active === null ? 'fichier' : 'base'}>
        {active === null
          ? <Marqueur famille="etat-clos">version active : fichier du dépôt</Marqueur>
          : <Marqueur famille="etat-envoi">{`version active : ${rang(versions.indexOf(active))}, ${active.auteur}, ${dateParis(active.creeLe)}`}</Marqueur>}
        {flux !== null && (
          <Link className="md-lien rangee" href="/reglages"><span className="code">{flux}</span><Marqueur famille={familleMode(mode)}>{mode ?? 'mode illisible'}</Marqueur></Link>
        )}
      </div>
      {refus !== undefined && <p className="rg-message md-refus marge-nulle" role="alert" data-refus={refus}>{messageRefus(refus, detailLisible(seule(r.detail)))}</p>}

      <section className="section md-grille" aria-labelledby="editer">
        <div className="carte">
          <h3 className="display-sm" id="editer">Modifier le fichier entier</h3>
          <EditeurModele key={`${code}-${active?.id ?? 'fichier'}`} code={code} contenu={actif} attendue={attendue} principal={!estCodeEquipe(code)} />
        </div>
        <aside className="carte md-exemples" aria-labelledby="exemples">
          <h3 className="display-sm" id="exemples">Variables d&apos;exemple</h3>
          <p className="caption secondaire marge-nulle">Valeurs fictives de l&apos;aperçu, seules variables permises pour ce modèle. À l&apos;envoi, chaque variable vient de la commande ou du routeur ; une autre est refusée. Le prénom peut manquer : seule la ligne « Bonjour {'{prenom}'}, » le permet.</p>
          <dl className="md-variables">
            {exemples.length === 0 && <p className="caption secondaire marge-nulle">Aucune variable pour ce modèle.</p>}
            {exemples.map(([nom, v]) => <div key={nom}><dt className="code">{`{${nom}}`}</dt><dd>{v}</dd></div>)}
          </dl>
          {estCodeTicket(code) && <InformationsDuTexte code={code} />}
        </aside>
      </section>

      <section className="section" aria-labelledby="historique">
        <div className="entete-section">
          <h3 className="display-sm" id="historique">Historique des versions</h3>
          <span className="caption secondaire">{versions.length} version{versions.length > 1 ? 's' : ''} en base</span>
        </div>
        <ol className="md-versions">
          {versions.map((v, i) => {
            const precedente = versions[i + 1]?.contenu ?? fichier;
            return (
              <li key={v.id} className="carte md-version" data-version={v.id} data-active={v.active ? 'oui' : 'non'}>
                <div className="md-version-tete">
                  <span className="rangee">
                    <span className="display-sm">Version {rang(i)}</span>
                    {v.active && <Marqueur famille="etat-envoi">active</Marqueur>}
                  </span>
                  <span className="caption secondaire">{v.auteur}, {dateParis(v.creeLe)}</span>
                  <span className="code secondaire">{v.empreinte.slice(0, 12)}</span>
                </div>
                <details>
                  <summary className="caption secondaire">Différences avec {i + 1 < versions.length ? `la version ${rang(i + 1)}` : 'le fichier du dépôt'}</summary>
                  <Diff avant={precedente} apres={v.contenu} />
                </details>
                {!v.active && (
                  <form action={revenir}>
                    <input type="hidden" name="code" value={code} />
                    <input type="hidden" name="attendue" value={attendue} />
                    <input type="hidden" name="version" value={v.id} />
                    <button type="submit" className="bouton bouton-secondaire">Revenir à cette version</button>
                  </form>
                )}
              </li>
            );
          })}
          <li className="carte md-version" data-version="fichier" data-active={active === null ? 'oui' : 'non'}>
            <div className="md-version-tete">
              <span className="rangee"><span className="display-sm">Fichier du dépôt</span>{active === null && <Marqueur famille="etat-envoi">actif</Marqueur>}</span>
              <span className="code secondaire">{fichierDuModele(code)}</span>
            </div>
            {active !== null && (
              <form action={revenir}>
                <input type="hidden" name="code" value={code} />
                    <input type="hidden" name="attendue" value={attendue} />
                <input type="hidden" name="version" value="fichier" />
                <button type="submit" className="bouton bouton-secondaire">Revenir au texte du fichier</button>
                <p className="caption secondaire marge-nulle">Désactive la version en base : le fichier du dépôt refait foi, y compris ses corrections futures.</p>
              </form>
            )}
          </li>
        </ol>
      </section>
    </section>
  );
}
