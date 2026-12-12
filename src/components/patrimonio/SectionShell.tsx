import type { JSX, ReactNode } from "react";

interface Props {
  title: string;
  children?: ReactNode;
}

export function SectionShell({ title, children }: Props): JSX.Element {
  return (
    <section className="bg-surface-card rounded-card border border-border-subtle p-6 mb-4">
      <h2 className="text-lg font-semibold text-text-primary mb-2">{title}</h2>
      {children ?? <p className="text-text-muted text-sm">Em breve.</p>}
    </section>
  );
}
