// Langues nommées à l'équipe (TRADUCTION-1215). Fichier pur, sans dépendance : importable par un composant client.
// Langues nommées à l'équipe (code ISO 639-1 → « en anglais »). Un code inconnu se dit « dans sa langue ».
export const LANGUES: Readonly<Record<string, string>> = {
  fr: 'français', en: 'anglais', es: 'espagnol', it: 'italien', de: 'allemand', pt: 'portugais', nl: 'néerlandais', pl: 'polonais', ro: 'roumain',
  ar: 'arabe', tr: 'turc', ru: 'russe', uk: 'ukrainien', zh: 'chinois', ja: 'japonais', ko: 'coréen', el: 'grec', sv: 'suédois', da: 'danois',
  fi: 'finnois', no: 'norvégien', cs: 'tchèque', hu: 'hongrois', bg: 'bulgare', hr: 'croate', sk: 'slovaque', sl: 'slovène', he: 'hébreu',
  vi: 'vietnamien', th: 'thaï', hi: 'hindi', ca: 'catalan', lt: 'lituanien', lv: 'letton', et: 'estonien', sr: 'serbe', sq: 'albanais',
};
export const estCodeLangue = (c: unknown): c is string => typeof c === 'string' && /^[a-z]{2}$/.test(c);
export const nomLangue = (code: string): string | null => LANGUES[code] ?? null;
