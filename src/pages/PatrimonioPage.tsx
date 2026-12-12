import type { JSX, ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { FortressSection } from "@/components/patrimonio/FortressSection";
import { NetWorthSection } from "@/components/patrimonio/NetWorthSection";
import { HeroSection } from "@/components/patrimonio/HeroSection";
import { WaitRoomSection } from "@/components/patrimonio/WaitRoomSection";
import { PotsSection } from "@/components/patrimonio/PotsSection";
import { ReviewSection } from "@/components/patrimonio/ReviewSection";
import { BestiarySection } from "@/components/patrimonio/BestiarySection";
import { ChronicleSection } from "@/components/patrimonio/ChronicleSection";
import { PatrimonioSettingsSection } from "@/components/patrimonio/PatrimonioSettingsSection";
import { AnchorTabs, type AnchorTab } from "@/components/patrimonio/ui/AnchorTabs";
import { PageHeader } from "@/components/patrimonio/ui/PageHeader";

interface Props {
  seasonTitle?: string | null;
}

const TABS: AnchorTab[] = [
  { id: "visao", label: "Visão" },
  { id: "espera", label: "Sala de espera" },
  { id: "domingo", label: "Domingo" },
  { id: "cronicas", label: "Crônicas" },
];

function Group({ id, children }: { id: string; children: ReactNode }): JSX.Element {
  return (
    <div id={id} className="flex scroll-mt-28 flex-col gap-4">
      {children}
    </div>
  );
}

export function PatrimonioPage({ seasonTitle }: Props): JSX.Element {
  const season = useQuery(api.patrimonio.seasons.getActiveSeason);
  const context =
    seasonTitle !== undefined
      ? seasonTitle
      : season
        ? `Temporada ${season.number} · ${season.title}`
        : null;
  return (
    <div className="min-h-full bg-blueprint-grid bg-grid bg-fixed">
      <div className="mx-auto flex max-w-2xl flex-col gap-4 px-4 pb-24">
        <PageHeader title="Patrimônio" context={context} />
        <AnchorTabs tabs={TABS} label="Seções do Patrimônio" />
        <Group id="visao">
          <FortressSection />
          <NetWorthSection />
          <HeroSection />
        </Group>
        <Group id="espera">
          <WaitRoomSection />
          <div id="potes" className="scroll-mt-28">
            <PotsSection />
          </div>
        </Group>
        <Group id="domingo">
          <ReviewSection />
          <BestiarySection />
        </Group>
        <Group id="cronicas">
          <ChronicleSection />
          <PatrimonioSettingsSection />
        </Group>
      </div>
    </div>
  );
}
