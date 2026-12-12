import type { Doc } from "../_generated/dataModel";
import type { RewardView, WishTrigger } from "./types";

export function rewardView(r: Doc<"rewards">): RewardView {
  return {
    id: r._id,
    kind: r.kind,
    name: r.name,
    description: r.description ?? null,
    maxCents: r.maxCents ?? null,
    usedAt: r.usedAt ?? null,
    createdAt: r.createdAt,
  };
}

export const TRIGGER_LABEL: Record<WishTrigger, string> = {
  tedio: "tédio",
  estresse: "estresse",
  anuncio: "anúncio",
  outro: "outro",
};

export const TRIGGERS: WishTrigger[] = ["tedio", "estresse", "anuncio", "outro"];
