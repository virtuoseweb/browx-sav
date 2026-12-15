// Un contenu de l'atelier (lot M2) : à gauche le brief et le texte (un seul formulaire, un bouton par geste), à droite la checklist en trois états.
//  - Écrire : l'agent écrit depuis le brief et les fiches choisies ; Revoir : il améliore le texte du formulaire (collé ou saisi) et liste ses
//    changements ; Vérifier : il juge le texte sans le réécrire. Chaque geste enregistre d'abord le formulaire.
//  - Les exigences « par le code » sont recalculées à chaque enregistrement ; celles « par l'agent » ne valent que pour le texte qu'il a jugé.
//  - « Prêt » rejoue la checklist courante ; une exigence bloquante non respectée ou non vérifiable le refuse. Un e-mail prêt ouvre une campagne
//    préremplie (lot M1, rien ne part sans planification). Export : texte brut et HTML simple, construits ici, jamais publiés dans Shopify.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { base } from '../../../../../lib/base.ts';
import { exigerAdmin } from '../../../../../lib/role.ts';
import { EnTete, Section, Vide, dateParis } from '../../../../../lib/affichage.tsx';
import { reglagesMarketing, urlPubliqueMarketing } from '../../../../../lib/marketing.ts';
import { REFUS_CONTENU_EN_CLAIR } from '../../../../../lib/marketing-contenu.ts';
import { appelsDuJour, lireChecklist, lireContenu, produitsDuCatalogue } from '../../../../../../store/marketing-contenu.ts';
import { LIMITES_CONTENU, TYPES_EN_CLAIR, versHtml, versTexte } from '../../../../../../core/marketing-contenu.ts';
import { EtatModule } from '../../commun.tsx';
import { agir, archiver, pret } from '../commandes-contenu.ts';
import { ChampsBrief, Checklist, StatutContenu } from '../vues.tsx';
import { Copier } from '../copier.tsx';
import '../../../reglages/reglages.css';
import '../../../campagnes/campagnes.css';
import '../contenu.css';
import { ChampsDynamiques } from '../../../../../components/champs-dynamiques.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Contenu marketing · SAV Brow.X' };
// Un geste appelle l'agent (90 s au plus, lib/marketing-contenu.ts) après les lectures Shopify : la durée de la page couvre l'action.
export const maxDuration = 120;

const ID = /^[1-9]\d{0,9}$/;
const CODE = /^[a-z_]{1,40}$/;
const FAIT: Record<string, string> = {
  enregistre: 'Enregistré : la checklist par le code est à jour.',
  ecrire: 'Texte écrit par l’agent et vérifié. Relisez-le avant de le marquer prêt.',
  revoir: 'Texte revu par l’agent ; ses changements sont listés sous le texte.',
  verifier: 'Texte vérifié par l’agent, sans réécriture.',
  pret: 'Contenu prêt : copiez-le ou exportez-le.',
};

export default async function ContenuMarketing({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await exigerAdmin(); // réservé à l'administration (lib/role.ts) ; module coupé : introuvable
  const r = await reglagesMarketing();
  if (r === null || !r.actif) notFound();
  const { id: brut } = await params;
  if (!ID.test(brut)) notFound();
  const q = await searchParams;
  const refus = typeof q.refus === 'string' && CODE.test(q.refus) ? q.refus : null;
  const codes = typeof q.codes === 'string' ? q.codes.split(',').filter((c) => CODE.test(c)).slice(0, 40) : [];
  const fait = typeof q.fait === 'string' && Object.hasOwn(FAIT, q.fait) ? q.fait : null;
  const { db } = base();
  const c = await lireContenu(db, Number(brut));
  if (c === null) notFound();
  const [checklist, produits, appels] = await Promise.all([lireChecklist(db), produitsDuCatalogue(db), appelsDuJour(db, new Date())]);
  const archive = c.statut === 'archive';
  const web = c.type !== 'email';
  const aTexte = c.texte.corps.trim() !== '';
  const libelleDe = (code: string): string => checklist.exigences.find((e) => e.code === code)?.libelle ?? code;
  const nomFichier = `contenu-${c.id}`;
  return (
    <>
      <EnTete
        ariane={[{ href: '/marketing', libelle: 'Marketing' }, { href: '/marketing/contenu', libelle: 'Contenu marketing' }]}
        titre={c.titre}
        marqueurs={<><StatutContenu statut={c.statut} /><span className="secondaire">{TYPES_EN_CLAIR[c.type]}</span><EtatModule r={r} urlPublique={urlPubliqueMarketing()} /></>}
      />
      {fait !== null && <p className="secondaire marge-nulle" role="status" data-fait={fait}>{FAIT[fait]}</p>}
      {refus !== null && (
        <div className="cp-alerte" role="alert" data-refus={refus}>
          <p className="marge-nulle">{REFUS_CONTENU_EN_CLAIR[refus] ?? `Refusé (${refus}).`}</p>
          {codes.length > 0 && <ul className="marge-nulle">{codes.map((k) => <li key={k} data-code-refus={k}>{libelleDe(k)}</li>)}</ul>}
        </div>
      )}

      <div className="dossier">
        <div className="dossier-conversation">
          <Section titre="Brief et texte" id="titre-brief-texte">
            <form action={agir} className="formulaire carte" data-formulaire-contenu={c.id}>
              <input type="hidden" name="contenu" value={c.id} />
              <details open={!aTexte}>
                <summary className="caption-mono secondaire">Brief : {c.brief.sujet}</summary>
                <div className="formulaire">
                  <ChampsBrief brief={c.brief} type={c.type} produits={produits} />
                </div>
              </details>
              <label className="champ-etiquete">
                <span className="caption-mono secondaire">{web ? 'Titre (H1)' : 'Objet de l’e-mail'}</span>
                <input name="titre" className="champ" maxLength={LIMITES_CONTENU.titre} required defaultValue={c.texte.titre} disabled={archive} />
              </label>
              <label className="champ-etiquete">
                <span className="caption-mono secondaire">Texte ; « ## » en début de ligne pour un intertitre, une ligne vide entre deux paragraphes{web ? '' : ', {prenom} pour le prénom'}</span>
                <textarea name="corps" className="champ cp-texte" rows={18} maxLength={LIMITES_CONTENU.corps} defaultValue={c.texte.corps} disabled={archive}
                  placeholder="Vide : « Écrire » part du brief. Pour revoir un texte existant (une page du blog par exemple), collez-le ici." />
              </label>
              {!web && !archive && <ChampsDynamiques cible='textarea[name="corps"]' mode="marqueur" champs={[{ nom: 'prenom', libelle: 'Prénom' }]} />}
              {web && (
                <>
                  <label className="champ-etiquete">
                    <span className="caption-mono secondaire">Titre SEO (60 caractères au plus)</span>
                    <input name="titre_seo" className="champ" maxLength={LIMITES_CONTENU.titreSeo} defaultValue={c.texte.titreSeo ?? ''} disabled={archive} />
                  </label>
                  <label className="champ-etiquete">
                    <span className="caption-mono secondaire">Description SEO (155 caractères au plus)</span>
                    <textarea name="description_seo" className="champ" rows={2} maxLength={LIMITES_CONTENU.descriptionSeo} defaultValue={c.texte.descriptionSeo ?? ''} disabled={archive} />
                  </label>
                </>
              )}
              {!archive && (
                <div className="cc-gestes">
                  <button type="submit" name="geste" value="ecrire" className="bouton bouton-principal">Écrire</button>
                  <button type="submit" name="geste" value="revoir" className="bouton bouton-secondaire">Revoir</button>
                  <button type="submit" name="geste" value="verifier" className="bouton bouton-secondaire">Vérifier</button>
                  <button type="submit" name="geste" value="enregistrer" className="bouton bouton-secondaire">Enregistrer</button>
                </div>
              )}
              <p className="secondaire marge-nulle">
                Appels à l’agent aujourd’hui : <span className="code" data-appels-jour={appels}>{appels} / {r.contenuMaxJour}</span>. Enregistrer ne l’appelle pas.
              </p>
            </form>
          </Section>

          {c.changements !== null && c.changements.length > 0 && (
            <Section titre="Changements de la dernière revue" id="titre-changements">
              <ul className="carte marge-nulle" data-changements={c.changements.length}>{c.changements.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </Section>
          )}

          {aTexte && (
            <Section titre="Exporter" id="titre-exporter">
              <div className="carte" data-export={c.id}>
                <p className="secondaire marge-nulle">Rien n’est publié dans Shopify : copiez le texte ou le HTML simple, ou téléchargez-les.</p>
                <div className="cc-gestes">
                  <Copier texte={versTexte(c.texte)} libelle="Copier le texte" />
                  <Copier texte={versHtml(c.texte)} libelle="Copier le HTML" />
                  <a className="bouton bouton-secondaire" download={`${nomFichier}.txt`} href={`data:text/plain;charset=utf-8,${encodeURIComponent(versTexte(c.texte))}`}>Télécharger le texte</a>
                  <a className="bouton bouton-secondaire" download={`${nomFichier}.html`} href={`data:text/html;charset=utf-8,${encodeURIComponent(versHtml(c.texte))}`}>Télécharger le HTML</a>
                </div>
                <textarea className="champ cc-export code" readOnly rows={6} value={versHtml(c.texte)} aria-label="HTML simple du contenu" />
              </div>
            </Section>
          )}
        </div>

        <aside className="panneau carte" aria-labelledby="titre-checklist">
          <h2 id="titre-checklist" className="panneau-titre">
            Checklist <span className="secondaire code">version {c.checklistVersion ?? checklist.version}</span>
          </h2>
          {c.resultat === null
            ? <p className="secondaire marge-nulle">Pas encore vérifiée : enregistrez ou faites écrire le texte.</p>
            : <p className="secondaire marge-nulle">Vérifiée le {dateParis(c.modifieLe)}{c.checklistVersion !== checklist.version ? ' avec une version antérieure de la checklist' : ''}.</p>}
          <Checklist exigences={checklist.exigences} type={c.type} resultat={c.resultat} />
          {!archive && (
            <div className="cc-gestes">
              {c.statut !== 'pret' && (
                <form action={pret}><input type="hidden" name="contenu" value={c.id} /><button type="submit" className="bouton bouton-principal" disabled={!aTexte}>Marquer prêt</button></form>
              )}
              {c.statut === 'pret' && c.type === 'email' && (
                <Link href={`/marketing/campagnes/nouvelle?contenu=${c.id}`} className="bouton bouton-principal" data-vers-campagne={c.id}>Utiliser dans une campagne</Link>
              )}
              <form action={archiver}><input type="hidden" name="contenu" value={c.id} /><button type="submit" className="bouton bouton-secondaire">Archiver</button></form>
            </div>
          )}
          <p className="secondaire marge-nulle">
            <Link href="/marketing/contenu/checklist">Modifier la checklist</Link> · créé par <span className="code coupe">{c.auteur}</span>{c.pretPar !== null && <> · prêt par <span className="code coupe">{c.pretPar}</span></>}
          </p>
          {c.statut === 'pret' && c.pretLe !== null && <p className="secondaire marge-nulle">Prêt le {dateParis(c.pretLe)}</p>}
          {archive && <p className="secondaire marge-nulle"><Vide>Archivé : lecture seule.</Vide></p>}
        </aside>
      </div>
    </>
  );
}
