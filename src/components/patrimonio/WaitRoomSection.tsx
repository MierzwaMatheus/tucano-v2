import type { JSX, ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { RewardView } from "../../../convex/patrimonio/types";
import { SectionShell } from "./SectionShell";
import { WishForm } from "./waitroom/WishForm";
import { DueWishCard, WaitingWishCard } from "./waitroom/WishCards";
import { TransferCard } from "./waitroom/TransferCard";

interface GroupProps {
  title: string;
  children: ReactNode;
}

function Group({ title, children }: GroupProps): JSX.Element {
  return (
    <div className="mb-6">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted mb-2">{title}</h3>
      <ul className="flex flex-col gap-3">{children}</ul>
    </div>
  );
}

function scrollFor(scrolls: RewardView[], amountCents: number): RewardView | null {
  return (
    scrolls
      .filter((s) => (s.maxCents ?? 0) >= amountCents)
      .sort((a, b) => (a.maxCents ?? 0) - (b.maxCents ?? 0))[0] ?? null
  );
}

export function WaitRoomSection(): JSX.Element {
  const wishes = useQuery(api.patrimonio.wishes.listWishes);
  const pending = useQuery(api.patrimonio.wishes.listPendingTransfers);

  return (
    <SectionShell title="Sala de espera">
      <WishForm />
      {pending && pending.transfers.length > 0 && (
        <Group title="Transferências para confirmar">
          {pending.transfers.map((t) => (
            <TransferCard key={t.id} transfer={t} pots={pending.pots} />
          ))}
        </Group>
      )}
      {wishes && wishes.due.length > 0 && (
        <Group title="Prazo encerrado">
          {wishes.due.map((w) => (
            <DueWishCard key={w.id} wish={w} />
          ))}
        </Group>
      )}
      {wishes && wishes.waiting.length > 0 && (
        <Group title="Aguardando">
          {wishes.waiting.map((w) => (
            <WaitingWishCard key={w.id} wish={w} scroll={scrollFor(wishes.scrolls, w.amountCents)} />
          ))}
        </Group>
      )}
      {wishes && wishes.waiting.length === 0 && wishes.due.length === 0 && (
        <p className="text-sm text-text-muted">Nenhuma vontade esperando. Quando bater uma, registre aqui.</p>
      )}
    </SectionShell>
  );
}
