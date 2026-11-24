// Désinscription des e-mails marketing (lot M1), page PUBLIQUE (hors du proxy et de la coquille : application/proxy.ts) ouverte depuis le lien du
// pied d'e-mail. Le GET n'écrit jamais (un antivirus ou un aperçu de messagerie ouvre les liens) : la page vérifie la signature du jeton
// (core/marketing.ts idDuJeton) et montre un bouton qui poste vers ./confirmer, le même chemin que l'en-tête List-Unsubscribe-Post (RFC 8058).
// Ne dit jamais si une adresse existe ni laquelle : un jeton bien signé reçoit toujours la même page ; aucune donnée de cliente n'est lue ici.
import { idDuJeton } from '../../../../core/marketing.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Désinscription · Brow.X Professionnel', robots: { index: false, follow: false } };

export default async function Desinscription({ params, searchParams }: {
  params: Promise<{ jeton: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { jeton } = await params;
  const valide = idDuJeton(jeton) !== null;
  const fait = (await searchParams).fait === '1';
  return (
    <main className="contenu" data-desinscription={!valide ? 'invalide' : fait ? 'faite' : 'a_confirmer'}>
      <div className="carte">
        <h1 className="display-md">Brow.X Professionnel</h1>
        {!valide
          ? <p className="marge-nulle">Ce lien de désinscription est incomplet ou invalide. Utilisez le lien entier reçu dans l’e-mail, ou répondez simplement à cet e-mail.</p>
          : fait
            ? <p className="marge-nulle" role="status">C’est fait : vous ne recevrez plus nos e-mails d’actualités. Les e-mails liés à vos commandes et à vos demandes continuent normalement.</p>
            : (
              <form method="post" action={`/desinscription/${encodeURIComponent(jeton)}/confirmer`} className="formulaire">
                <p className="marge-nulle">Vous ne souhaitez plus recevoir les e-mails d’actualités de Brow.X Professionnel ?</p>
                <button type="submit" className="bouton bouton-principal">Me désinscrire</button>
              </form>
            )}
      </div>
    </main>
  );
}
