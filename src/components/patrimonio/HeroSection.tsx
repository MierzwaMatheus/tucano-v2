import type { JSX } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { SectionShell } from "./SectionShell";
import { HeroPanel } from "./game/HeroPanel";

export function HeroSection(): JSX.Element {
  const hero = useQuery(api.patrimonio.hero.getHero, {});
  return (
    <SectionShell title="Herói">
      {hero ? <HeroPanel hero={hero} /> : <p className="text-sm text-text-muted">Carregando…</p>}
    </SectionShell>
  );
}
