// Passage introuvable (id illisible ou absent) : statut 404, le passage étant lu avant le début du flux (voir page.tsx).
import Link from 'next/link';

export default function PassageIntrouvable() {
  return (
    <>
      <header className="entete-page"><h1 className="display-md">Passage introuvable</h1></header>
      <div className="etat-vide"><p>Ce passage n&apos;existe pas. <Link href="/passages">Revenir aux passages</Link></p></div>
    </>
  );
}
