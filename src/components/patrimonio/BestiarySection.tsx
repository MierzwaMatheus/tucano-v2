import type { JSX } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { SectionShell } from "./SectionShell";
import { BestiaryPanel } from "./game/BestiaryPanel";

export function BestiarySection(): JSX.Element {
  const bestiary = useQuery(api.patrimonio.bestiary.getBestiary, {});
  return (
    <SectionShell title="Bestiário">
      {bestiary ? <BestiaryPanel bestiary={bestiary} /> : <p className="text-sm text-text-muted">Carregando…</p>}
    </SectionShell>
  );
}
