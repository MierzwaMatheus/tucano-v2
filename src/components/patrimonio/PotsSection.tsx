import { useEffect, useRef, useState, type JSX } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { SectionShell } from "./SectionShell";
import { PotCard } from "./pots/PotCard";
import { NewGoalForm } from "./pots/NewGoalForm";
import { errorMessage } from "./pots/format";

export function PotsSection(): JSX.Element {
  const pots = useQuery(api.patrimonio.pots.list, {});
  const ensureReserve = useMutation(api.patrimonio.pots.ensureReserve);
  const managePot = useMutation(api.patrimonio.pots.managePot);
  const setActiveGoal = useMutation(api.patrimonio.pots.setActiveGoal);
  const addDeposit = useMutation(api.patrimonio.pots.addDeposit);
  const requestWithdrawal = useMutation(api.patrimonio.pots.requestWithdrawal);
  const cancelWithdrawal = useMutation(api.patrimonio.pots.cancelWithdrawal);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const ensured = useRef(false);

  useEffect(() => {
    if (ensured.current) return;
    ensured.current = true;
    ensureReserve({}).catch(() => {});
  }, [ensureReserve]);

  async function run(work: () => Promise<string | void>): Promise<boolean> {
    setError(null);
    setNotice(null);
    try {
      const message = await work();
      if (message) setNotice(message);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    }
  }

  const nowMs = Date.now();
  return (
    <SectionShell title="Potes">
      {pots === undefined ? (
        <p className="text-text-muted text-sm">Carregando…</p>
      ) : (
        <>
          {pots.length === 0 && (
            <p className="text-text-muted text-sm">
              Seus potes aparecem aqui. Crie a primeira meta para começar.
            </p>
          )}
          <ul className="space-y-3">
            {pots.map((pot) => (
              <PotCard
                key={pot.id}
                pot={pot}
                nowMs={nowMs}
                onDeposit={(amountCents) =>
                  run(async () => {
                    await addDeposit({ potId: pot.id, amountCents });
                    return "Depósito registrado.";
                  })
                }
                onWithdraw={(input) =>
                  run(async () => {
                    const r = await requestWithdrawal({ potId: pot.id, ...input });
                    return r.status === "confirmed"
                      ? "Retirada feita."
                      : "Retirada pedida. Ela libera quando o prazo acabar.";
                  })
                }
                onCancelWithdrawal={(movementId) =>
                  run(async () => {
                    await cancelWithdrawal({ movementId });
                    return "Retirada cancelada.";
                  })
                }
                onSetActive={() =>
                  void run(async () => {
                    await setActiveGoal({ potId: pot.id });
                    return `${pot.name} agora é a meta ativa.`;
                  })
                }
              />
            ))}
          </ul>
          <NewGoalForm
            onSubmit={(input) =>
              run(async () => {
                await managePot({ action: "create", ...input });
                return "Meta criada.";
              })
            }
          />
        </>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-status-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-3 text-sm text-text-secondary">
          {notice}
        </p>
      )}
    </SectionShell>
  );
}
