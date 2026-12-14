import type { JSX, ReactNode } from "react";
import { ArrowLeftRight, ChevronRight, Mail } from "lucide-react";
import { ResponsiveModal } from "../FloatingActionButton";

interface Props {
  onTransaction: () => void;
  onEnvelope: () => void;
  onClose: () => void;
}

export function AddChooser({ onTransaction, onEnvelope, onClose }: Props): JSX.Element {
  return (
    <ResponsiveModal title="Adicionar" onClose={onClose} isOpen>
      <div className="space-y-2">
        <ChoiceButton
          icon={<ArrowLeftRight size={18} />}
          title="Lançamento"
          hint="Despesa ou receita"
          onClick={onTransaction}
        />
        <ChoiceButton
          icon={<Mail size={18} />}
          title="Novo envelope"
          hint="Junta os lançamentos de um evento"
          onClick={onEnvelope}
        />
      </div>
    </ResponsiveModal>
  );
}

interface ChoiceButtonProps {
  icon: ReactNode;
  title: string;
  hint: string;
  onClick: () => void;
}

function ChoiceButton({ icon, title, hint, onClick }: ChoiceButtonProps): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-3 px-4 py-3.5 rounded-card bg-surface-elevated border border-border-subtle hover:border-accent transition-colors text-left"
    >
      <span className="p-2 rounded-button bg-accent-subtle text-accent">{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold text-text-primary">{title}</span>
        <span className="block text-xs text-text-muted">{hint}</span>
      </span>
      <ChevronRight size={18} className="text-text-muted" />
    </button>
  );
}
