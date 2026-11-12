// Section prévue, pas encore construite (docs/application.md §2, phases 5 à 7).
export function AVenir({ titre, phrase }: { titre: string; phrase: string }) {
  return (
    <>
      <header className="entete-page">
        <h1 className="display-md">{titre}</h1>
      </header>
      <div className="etat-vide">
        <p>À venir. {phrase}</p>
      </div>
    </>
  );
}
