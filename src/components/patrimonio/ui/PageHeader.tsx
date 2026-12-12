import type { JSX } from "react";
import { Eyebrow } from "./Eyebrow";

interface Props {
  title: string;
  context?: string | null;
}

export function PageHeader({ title, context }: Props): JSX.Element {
  return (
    <header className="flex flex-col gap-1 pt-6 pb-2">
      {context && <Eyebrow>{context}</Eyebrow>}
      <h1 className="m-0 text-2xl font-bold tracking-tight text-text-primary">{title}</h1>
    </header>
  );
}
