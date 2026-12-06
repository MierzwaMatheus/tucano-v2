import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Id } from "../../convex/_generated/dataModel";
import { ConfirmDialog } from "./ConfirmDialog";

export interface Renewal {
  id: Id<"transactions">;
  name: string;
  month: number;
  year: number;
}

interface Props {
  renewal: Renewal;
  onDone: () => void;
}

/** Pergunta se a recorrência que acabou de fechar a última ocorrência deve continuar. */
export function RenewRecurringDialog({ renewal, onDone }: Props) {
  const renewRecurring = useMutation(api.transactions.renewRecurring);
  const mm = renewal.month.toString().padStart(2, "0");

  return (
    <ConfirmDialog
      title="Renovar recorrência?"
      message={`"${renewal.name}" fechou a última ocorrência (${mm}/${renewal.year}). Renovar por mais 12 meses?`}
      confirmLabel="Renovar"
      cancelLabel="Agora não"
      onConfirm={async () => {
        await renewRecurring({ id: renewal.id });
        onDone();
      }}
      onCancel={onDone}
    />
  );
}
