import type { JSX } from "react";
import { FortressSection } from "@/components/patrimonio/FortressSection";
import { NetWorthSection } from "@/components/patrimonio/NetWorthSection";
import { HeroSection } from "@/components/patrimonio/HeroSection";
import { WaitRoomSection } from "@/components/patrimonio/WaitRoomSection";
import { PotsSection } from "@/components/patrimonio/PotsSection";
import { ReviewSection } from "@/components/patrimonio/ReviewSection";
import { BestiarySection } from "@/components/patrimonio/BestiarySection";
import { ChronicleSection } from "@/components/patrimonio/ChronicleSection";
import { PatrimonioSettingsSection } from "@/components/patrimonio/PatrimonioSettingsSection";

export function PatrimonioPage(): JSX.Element {
  return (
    <div className="p-4 pb-24 max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold text-text-primary mb-6">Patrimônio</h1>
      <FortressSection />
      <NetWorthSection />
      <HeroSection />
      <WaitRoomSection />
      <PotsSection />
      <ReviewSection />
      <BestiarySection />
      <ChronicleSection />
      <PatrimonioSettingsSection />
    </div>
  );
}
