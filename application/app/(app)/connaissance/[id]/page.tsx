// Fiche d'une information (H12 c et d, lot K5 ; conception connaissance.md §6.2). Formulaire (question type, réponse, produit, sujet, sources),
// gestes « Vérifier », « Écarter » (case de confirmation qui nomme l'effet), « Rétablir », puis les changements avec « Revenir à cette version ».
// L'empreinte vue à l'ouverture part avec chaque geste : modifiée entre-temps, rien n'est écrit. Détails techniques : administration seule.
import { notFound } from 'next/navigation';
import { Section } from '../../../../lib/affichage.tsx';
import { BoutonAction } from '../../../../components/conversation-client.tsx';
import { EnTeteEquipe } from '../../../../components/crm.tsx';
import { auth } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { quand } from '../../../../lib/demandes.ts';
import { roleCourant } from '../../../../lib/role.ts';
import { codeRetour, parQui } from '../../../../lib/connaissance.ts';
import { CONNAISSANCE } from '../../../../lib/vocabulaire-connaissance.ts';
import {
  ChoixEtiquette, FormulaireInformation, HistoriqueInformation, MarqueursInformation, RetourConnaissance, SourcesInformation, origineEnMots,
} from '../../../../components/connaissance-vues.tsx';
import { historiqueInformation, lireInformation, titresProduits } from '../../../../../store/connaissance.ts';
import type { Source } from '../../../../../core/connaissance-controle.ts';
import { ecarterUneInformation, enregistrerInformation, etiquetterUneInformation, retablirUneInformation, revenirAUneVersion, verifierUneInformation } from '../commandes-connaissance.ts';
import '../connaissance.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: CONNAISSANCE.ongletNavigateur };

export default async function PageInformation({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id: brut }, p, session, role] = await Promise.all([params, searchParams, auth(), roleCourant()]);
  if (!/^\d{1,9}$/.test(brut)) notFound();
  const id = Number(brut);
  const { db } = base();
  const e = await lireInformation(db, id);
  if (e === null) notFound();
  const versions = await historiqueInformation(db, id);
  const produits = await titresProduits(db).catch(() => [] as { produitId: number; titre: string }[]);
  const moi = session?.user?.email?.trim().toLowerCase() ?? '';
  const maintenant = new Date();
  const date = (d: Date) => quand(d, maintenant);
  const qui = (a: string) => parQui(a, moi);
  const geste = (action: (f: FormData) => Promise<void>, libelle: string, classe: string, aide?: { id: string; texte: string }) => (
    <form action={action} className="kc-geste">
      <input type="hidden" name="id" value={e.id} />
      <input type="hidden" name="empreinte" value={e.empreinte} />
      <input type="hidden" name="version_vue" value={e.version} />
      <BoutonAction className={`bouton ${classe}`} {...(aide ? { decrit: aide.id } : {})}>{libelle}</BoutonAction>
      {aide && <span id={aide.id} className="caption secondaire">{aide.texte}</span>}
    </form>
  );
  return (
    <>
      {/* En-tête de l'équipe (components/crm.tsx) : fil nommé « Vous êtes ici » (« Fil d'Ariane » d'EnTete est un mot interdit). */}
      <EnTeteEquipe titre={e.question} courant={e.question} ariane={[{ href: '/connaissance', libelle: CONNAISSANCE.ariane }]} marqueurs={<MarqueursInformation e={e} />}
        phrase={<p className="secondaire marge-nulle">{`${origineEnMots(e)}, ${CONNAISSANCE.ajouteeLe(date(e.creeLe), qui(e.creePar))}`}</p>} />
      <RetourConnaissance code={codeRetour(p.info)} />
      <div className="kc-fiche">
        <div className="kc-principal">
          <FormulaireInformation
            action={enregistrerInformation} libelle={CONNAISSANCE.formulaire.enregistrer} produits={produits}
            cache={{ id: String(e.id), empreinte: e.empreinte, version_vue: String(e.version) }}
            valeurs={{ sujet: e.sujet, question: e.question, reponse: e.reponse, produitId: e.produitId, sources: e.sources as Source[] }}
            {...(e.origine === 'fiche_shopify' ? { produitFixe: e.produitTitre } : {})}
            secondaire={e.etat === 'proposee'}
          />
        </div>
        <aside className="kc-cote">
          <section className="carte kc-gestes" aria-label={CONNAISSANCE.colonnes.etat}>
            {e.etat === 'proposee' && geste(verifierUneInformation, CONNAISSANCE.verifier, 'bouton-principal', { id: 'aide-verifier', texte: CONNAISSANCE.verifierAide })}
            {e.etat === 'ecartee' ? geste(retablirUneInformation, CONNAISSANCE.retablir, 'bouton-secondaire', { id: 'aide-retablir', texte: CONNAISSANCE.retablirAide }) : (
              <details className="kc-ecarter">
                <summary className="bouton bouton-secondaire">{CONNAISSANCE.ecarter}</summary>
                <form action={ecarterUneInformation} className="formulaire">
                  <input type="hidden" name="id" value={e.id} />
                  <input type="hidden" name="empreinte" value={e.empreinte} />
                  <input type="hidden" name="version_vue" value={e.version} />
                  <p className="marge-nulle">{CONNAISSANCE.ecarterConfirme}</p>
                  <label className="kc-case"><input type="checkbox" name="confirme" value="oui" required /> {CONNAISSANCE.ecarterCase}</label>
                  <BoutonAction className="bouton bouton-destructif">{CONNAISSANCE.ecarter}</BoutonAction>
                </form>
              </details>
            )}
          </section>
          {e.etat !== 'ecartee' && <section className="carte kc-gestes" aria-label={CONNAISSANCE.etiquette.titre}><ChoixEtiquette e={e} action={etiquetterUneInformation} /></section>}
          <Section titre={CONNAISSANCE.sourcesTitre} id="kc-sources">
            <SourcesInformation sources={e.sources as Source[]} />
          </Section>
          {role === 'admin' && (
            <details className="carte kc-details">
              <summary>{CONNAISSANCE.detailsTechniques}</summary>
              <dl className="comptes">
                <div className="compte"><dt>origine</dt><dd className="code">{e.origine}</dd></div>
                <div className="compte"><dt>version</dt><dd className="code">{e.version}</dd></div>
                <div className="compte"><dt>empreinte</dt><dd className="code">{e.empreinte.slice(0, 12)}</dd></div>
                <div className="compte"><dt>question liée</dt><dd className="code">{e.questionId ?? '-'}</dd></div>
                <div className="compte"><dt>produit</dt><dd className="code">{e.produitId ?? '-'}</dd></div>
              </dl>
            </details>
          )}
        </aside>
      </div>
      <Section titre={CONNAISSANCE.historique} id="kc-historique">
        <HistoriqueInformation versions={versions} actuelle={e.version} quand={date} qui={qui} revenir={revenirAUneVersion} empreinte={e.empreinte} />
      </Section>
    </>
  );
}
