// Écran de connexion (docs/design.md §7) : seul endroit du dégradé, un bouton principal. Hors du proxy (matcher) et de la coquille.
import { redirect } from 'next/navigation';
import { auth, autorisee, signIn } from '../../auth.ts';
import { accesDevActif } from '../../lib/acces.ts';
import logoBrowx from '../../components/marque-browx.png';

export const metadata = { title: 'Connexion · SAV Brow.X' };

export default async function Connexion({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await auth();
  if (autorisee(session?.user?.email)) redirect('/');
  const { error } = await searchParams;
  const dev = process.env.NODE_ENV !== 'production' && !process.env.VERCEL && accesDevActif(process.env);
  return (
    <main className="connexion">
      <div className="carte-connexion">
        <div style={{ display: 'grid', gap: 'var(--e-2)' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logoBrowx.src} alt="Brow.X Professionnel" width={150} height={40} style={{ height: 40, width: 'auto' }} />
          <h1 className="display-lg">Service client</h1>
          <p className="secondaire" style={{ margin: 0 }}>Accès réservé à l'équipe, par compte Google autorisé.</p>
        </div>
        {error && (
          <p className="message-erreur" role="alert">
            {error === 'AccessDenied' ? 'Connexion refusée : cette adresse n\'est pas autorisée.' : 'Connexion impossible : erreur de configuration ou de Google. Réessayez, puis prévenez Simon.'}
          </p>
        )}
        <form action={async () => { 'use server'; await signIn('google', { redirectTo: '/' }); }}>
          <button type="submit" className="bouton bouton-principal bouton-grand">Continuer avec Google</button>
        </form>
        {dev && (
          <form action={async (f: FormData) => { 'use server'; await signIn('dev', { email: f.get('email'), redirectTo: '/' }); }}>
            <label className="caption-mono secondaire" htmlFor="email">Accès de développement</label>
            <input id="email" name="email" type="email" required className="champ" placeholder="adresse@example.test" />
            <button type="submit" className="bouton bouton-secondaire bouton-grand">Entrer sans Google</button>
          </form>
        )}
      </div>
    </main>
  );
}
