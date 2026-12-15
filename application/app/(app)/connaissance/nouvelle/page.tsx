// Ajouter une information (H12 c et d, lot K5), ou « Répondre moi-même » à une question de cliente (`?question=<id>`, relue en base : seule une
// question encore sans réponse préremplit le formulaire). L'information créée par l'équipe est vérifiée, origine « Votre équipe ».
import { EnTeteEquipe } from '../../../../components/crm.tsx';
import { base } from '../../../../lib/base.ts';
import { codeRetour } from '../../../../lib/connaissance.ts';
import { CONNAISSANCE } from '../../../../lib/vocabulaire-connaissance.ts';
import { FormulaireInformation, RetourConnaissance } from '../../../../components/connaissance-vues.tsx';
import { lireQuestion, titresProduits } from '../../../../../store/connaissance.ts';
import { ajouterInformation } from '../commandes-connaissance.ts';
import '../connaissance.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: CONNAISSANCE.ongletNavigateur };

export default async function PageNouvelle({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await searchParams;
  const { db } = base();
  const produits = await titresProduits(db).catch(() => [] as { produitId: number; titre: string }[]);
  const brut = typeof p.question === 'string' && /^\d{1,9}$/.test(p.question) ? Number(p.question) : null;
  const q = brut === null ? null : await lireQuestion(db, brut).catch(() => null);
  const ouverte = q !== null && ['a_chercher', 'en_cours', 'sans_resultat'].includes(q.etat) ? q : null;
  const titre = ouverte ? CONNAISSANCE.formulaire.titreReponse : CONNAISSANCE.formulaire.titreNouvelle;
  return (
    <>
      <EnTeteEquipe titre={titre} courant={titre} ariane={[{ href: '/connaissance', libelle: CONNAISSANCE.ariane }]}
        phrase={<p className="secondaire marge-nulle">{CONNAISSANCE.formulaire.reponseAide}</p>} />
      <RetourConnaissance code={codeRetour(p.info)} />
      <div className="kc-principal">
        <FormulaireInformation
          action={ajouterInformation} libelle={CONNAISSANCE.formulaire.creer} produits={produits} plusieurs
          cache={ouverte ? { question_id: String(ouverte.id) } : {}}
          valeurs={{ sujet: '', question: ouverte?.question ?? '', reponse: '', produitId: ouverte?.produitId ?? null, sources: [] }}
        />
      </div>
    </>
  );
}
