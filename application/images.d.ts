// tsc tourne en CI avant `next build`, qui seul génère next-env.d.ts (non suivi) : on déclare ici les images importées.
declare module '*.png' {
  const image: { src: string; width: number; height: number };
  export default image;
}
