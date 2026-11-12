// Un modèle (docs/application.md §2, phase 7, lot L5a) : version active, éditeur avec aperçu rendu sur des variables d'exemple fictives,
// historique des versions (auteur, date, empreinte, diff avec la précédente) et retour à une version antérieure en un clic (nouvelle version
// au même contenu, journalisée). Le texte est validé par le parseur du moteur côté serveur avant tout enregistrement.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { EditeurModele } from '../../../../components/editeur-modele.tsx';
import { base } from '../../../../lib/base.ts';
import { DOSSIER_MODELES_APP } from '../../../../lib/dossier-modeles.ts';
import { EnTete, Marqueur, dateParis } from '../../../../lib/affichage.tsx';
import type { Famille } from '../../../../lib/affichage.tsx';
import { diffLignes, diffResume } from '../../../../lib/diff.ts';
import { NOM_MODELE, detailLisible, messageRefus } from '../../../../lib/modeles.ts';
import type { Recherche } from '../../../../lib/filtres.ts';
import { empreinteModele, estCodeModele, estCodeTicket, exemplesDuCode, fichierDuModele, lireMd } from '../../../../../core/modeles.ts';
import { FLUX_DU_CODE } from '../../../../../store/db.ts';
import { contenuActif, requeteHistorique } from '../../../../../store/modeles.ts';
import { reglagesAffiches } from '../../../../../store/reglages.ts';
import { revenir } from '../commandes-modeles.ts';
import '../modeles.css';
import '../../reglages/reglages.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Modèle · SAV Brow.X' };

const VERSIONS_MAX = 200;
const FAMILLE_MODE: Record<string, Famille> = { ombre: 'etat-ombre', brouillon: 'etat-brouillon', envoi: 'etat-envoi' };
const seule = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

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

export default async function Page({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<Recherche> }) {
  const { code } = await params;
  if (!estCodeModele(code)) notFound();
  const r = await searchParams;
  const { db } = base();
  const fichier = lireMd(fichierDuModele(code), DOSSIER_MODELES_APP);
  const actif = await contenuActif(db, code, DOSSIER_MODELES_APP);
  const versions = await requeteHistorique(db, code, VERSIONS_MAX); // la plus récente d'abord
  const active = versions.find((v) => v.active) ?? null;
  const flux = estCodeTicket(code) ? null : FLUX_DU_CODE[code] ?? null;
  const mode = flux === null ? null : (await reglagesAffiches(db))[`mode_${flux}`]?.effective ?? null;
  const refus = seule(r.refus);
  const fait = seule(r.fait);
  const exemples = exemplesDuCode(code); // variables permises pour ce code seulement (core/modeles.ts, VARIABLES_PERMISES)
  const attendue = empreinteModele(actif); // version effective vue par cette page : conflit refusé si elle change avant l'écriture
  const rang = (i: number) => versions.length - i; // n° de la version, 1 = la première enregistrée
  return (
    <>
      <p className="marge-nulle"><Link className="md-lien caption" href="/modeles">← Modèles</Link></p>
      <EnTete titre={`${code} · ${NOM_MODELE[code]}`} phrase={`Fichier du dépôt : ${fichierDuModele(code)}. Seuls les modèles écrits par Brow.X partent ; aucun texte n'est rédigé automatiquement.`} />
      <div className="rangee md-etat" data-source={active === null ? 'fichier' : 'base'}>
        {active === null
          ? <Marqueur famille="etat-clos">version active : fichier du dépôt</Marqueur>
          : <Marqueur famille="etat-envoi">{`version active : ${rang(versions.indexOf(active))}, ${active.auteur}, ${dateParis(active.creeLe)}`}</Marqueur>}
        {flux !== null && (
          <Link className="md-lien rangee" href="/reglages"><span className="code">{flux}</span><Marqueur famille={mode === null ? 'etat-echec' : FAMILLE_MODE[mode] ?? 'etat-ombre'}>{mode ?? 'mode illisible'}</Marqueur></Link>
        )}
      </div>
      {refus !== undefined && <p className="rg-message md-refus marge-nulle" role="alert" data-refus={refus}>{messageRefus(refus, detailLisible(seule(r.detail)))}</p>}
      {fait !== undefined && <p className="rg-message md-fait marge-nulle" role="status">{fait === 'fichier' ? 'Version en base désactivée : le fichier du dépôt fait foi, journalisé.' : 'Version enregistrée et active, journalisée.'}</p>}
      {seule(r.inchange) !== undefined && <p className="rg-message md-fait marge-nulle" role="status">Texte identique à la version active : rien n&apos;a été écrit.</p>}

      <section className="section md-grille" aria-labelledby="editer">
        <div className="carte">
          <h2 className="display-sm" id="editer">Modifier le texte</h2>
          <EditeurModele key={`${code}-${active?.id ?? 'fichier'}`} code={code} contenu={actif} attendue={attendue} />
        </div>
        <aside className="carte md-exemples" aria-labelledby="exemples">
          <h2 className="display-sm" id="exemples">Variables d&apos;exemple</h2>
          <p className="caption secondaire marge-nulle">Valeurs fictives de l&apos;aperçu, seules variables permises pour ce modèle. À l&apos;envoi, chaque variable vient de la commande ou du routeur ; une autre est refusée. Le prénom peut manquer : seule la ligne « Bonjour {'{prenom}'}, » le permet.</p>
          <dl className="md-variables">
            {exemples.length === 0 && <p className="caption secondaire marge-nulle">Aucune variable pour ce modèle.</p>}
            {exemples.map(([nom, v]) => <div key={nom}><dt className="code">{`{${nom}}`}</dt><dd>{v}</dd></div>)}
          </dl>
        </aside>
      </section>

      <section className="section" aria-labelledby="historique">
        <div className="entete-section">
          <h2 className="display-sm" id="historique">Historique des versions</h2>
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
    </>
  );
}
