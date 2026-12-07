import { ReactNode, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Check, ChevronDown, Copy } from "lucide-react";
import { cn } from "../lib/utils";

const CONVEX_URL: string = import.meta.env.VITE_CONVEX_URL ?? "";
export const MCP_URL = `${CONVEX_URL.replace(/\.convex\.cloud\/?$/, ".convex.site")}/mcp`;
const SITE_ORIGIN = MCP_URL.replace(/\/mcp$/, "");

function CopyField({
  value,
  label,
}: {
  value: string;
  label?: string;
}): JSX.Element {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="mb-3">
      {label && <p className="text-xs text-text-muted mb-1">{label}</p>}
      <div className="flex items-stretch gap-2">
        <code className="flex-1 min-w-0 px-3 py-2.5 rounded-input bg-surface-elevated border border-border-subtle text-text-primary text-xs break-all whitespace-pre-wrap">
          {value}
        </code>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label="Copiar"
          className="shrink-0 px-3 rounded-button bg-accent text-surface-page hover:bg-accent-hover transition-colors flex items-center gap-1.5 text-sm font-medium"
        >
          {copied ? <Check size={16} /> : <Copy size={16} />}
          {copied ? "Copiado" : "Copiar"}
        </button>
      </div>
    </div>
  );
}

function Steps({ children }: { children: ReactNode }): JSX.Element {
  return (
    <ol className="list-decimal pl-5 space-y-2 text-sm text-text-secondary marker:text-text-muted">
      {children}
    </ol>
  );
}

function Note({ children }: { children: ReactNode }): JSX.Element {
  return <p className="mt-3 text-xs text-text-muted">{children}</p>;
}

function B({ children }: { children: ReactNode }): JSX.Element {
  return <strong className="text-text-primary font-medium">{children}</strong>;
}

interface GuideProps {
  title: string;
  subtitle: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

function Guide({
  title,
  subtitle,
  open,
  onToggle,
  children,
}: GuideProps): JSX.Element {
  return (
    <section className="bg-surface-card rounded-card border border-border-subtle mb-3 overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 p-5 text-left hover:bg-surface-elevated transition-colors"
      >
        <span>
          <span className="block text-text-primary font-semibold">{title}</span>
          <span className="block text-xs text-text-muted mt-0.5">
            {subtitle}
          </span>
        </span>
        <ChevronDown
          size={18}
          className={cn(
            "text-text-muted shrink-0 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open && <div className="px-5 pb-5">{children}</div>}
    </section>
  );
}

type GuideId = "claude" | "chatgpt" | "claudeCode" | "editors" | "manual";

export function ConnectAiPage(): JSX.Element {
  const [open, setOpen] = useState<GuideId | null>("claude");
  const toggle = (id: GuideId) =>
    setOpen((current) => (current === id ? null : id));

  const vscodeConfig = JSON.stringify(
    { servers: { tucano: { type: "http", url: MCP_URL } } },
    null,
    2,
  );
  const cursorConfig = JSON.stringify(
    { mcpServers: { tucano: { url: MCP_URL } } },
    null,
    2,
  );

  return (
    <div className="p-4 pb-24 max-w-2xl mx-auto">
      <Link
        to="/settings"
        className="inline-flex items-center gap-1.5 text-sm text-text-secondary hover:text-text-primary mb-4"
      >
        <ArrowLeft size={16} />
        Ajustes
      </Link>

      <h1 className="text-2xl font-bold text-text-primary mb-2">
        Conectar ao Claude e outros apps
      </h1>
      <p className="text-sm text-text-secondary mb-6">
        Com o Tucano conectado, você pede para a IA lançar gastos, ver o resumo
        do mês ou mexer na lista de compras, por exemplo:{" "}
        <B>"gastei 45 no mercado"</B>.
      </p>

      <section className="bg-surface-card rounded-card border border-border-subtle p-5 mb-6">
        <h2 className="text-text-primary font-semibold mb-3">
          Endereço do Tucano
        </h2>
        <CopyField value={MCP_URL} />
        <p className="text-xs text-text-muted">
          É só esse endereço que o app pede. Na hora de conectar, ele abre a
          página do Tucano: você entra com seu e-mail e senha e toca em{" "}
          <B>Autorizar</B>. Sua senha nunca passa para o app. Para cortar o
          acesso, use <B>Ajustes → Agentes conectados</B>.
        </p>
      </section>

      <Guide
        title="Claude (site, computador e celular)"
        subtitle="Conecte uma vez pelo site e use em todos os aparelhos"
        open={open === "claude"}
        onToggle={() => toggle("claude")}
      >
        <Steps>
          <li>
            No computador, abra <B>claude.ai</B> e vá em{" "}
            <B>Configurações → Conectores</B> (em algumas versões aparece como{" "}
            <B>Personalizar → Conectores</B>).
          </li>
          <li>
            Clique em <B>Adicionar conector personalizado</B> (pode estar no
            botão <B>+</B>).
          </li>
          <li>
            Dê o nome <B>Tucano</B> e cole o endereço acima. Deixe a
            autenticação como o app sugerir.
          </li>
          <li>
            Clique em <B>Conectar</B>. A página do Tucano abre: entre e toque em{" "}
            <B>Autorizar</B>.
          </li>
          <li>
            Pronto. O conector aparece também no app do Claude no celular e no
            Claude para computador. Numa conversa, peça algo como "quanto gastei
            esse mês?".
          </li>
        </Steps>
        <Note>
          O Claude pede sua confirmação antes de usar ferramentas que gravam ou
          apagam. No plano gratuito, dá para ter um conector personalizado.
        </Note>
      </Guide>

      <Guide
        title="ChatGPT"
        subtitle="Pelo site, com o modo desenvolvedor"
        open={open === "chatgpt"}
        onToggle={() => toggle("chatgpt")}
      >
        <Steps>
          <li>
            Em <B>chatgpt.com</B>, abra <B>Configurações → Apps</B> (ou{" "}
            <B>Conectores</B>) → <B>Configurações avançadas</B> e ligue o{" "}
            <B>Modo desenvolvedor</B>.
          </li>
          <li>
            Volte em <B>Apps</B> e clique em <B>Criar</B>.
          </li>
          <li>
            Nome <B>Tucano</B>, cole o endereço acima e escolha autenticação{" "}
            <B>OAuth</B>.
          </li>
          <li>
            Salve. A página do Tucano abre: entre e toque em <B>Autorizar</B>.
          </li>
          <li>
            Numa conversa, ative o Tucano no seletor de ferramentas e faça o
            pedido.
          </li>
        </Steps>
        <Note>
          O que o ChatGPT libera depende do plano: em alguns, conectores
          personalizados só podem ler, não gravar.
        </Note>
      </Guide>

      <Guide
        title="Claude Code (terminal)"
        subtitle="Um comando e o login no navegador"
        open={open === "claudeCode"}
        onToggle={() => toggle("claudeCode")}
      >
        <Steps>
          <li>No terminal, rode:</li>
        </Steps>
        <div className="mt-2">
          <CopyField
            value={`claude mcp add --transport http --scope user tucano ${MCP_URL}`}
          />
        </div>
        <Steps>
          <li value={2}>
            Abra o Claude Code, digite <B>/mcp</B>, escolha <B>tucano</B> e{" "}
            <B>Authenticate</B>.
          </li>
          <li value={3}>
            O navegador abre a página do Tucano: entre e toque em{" "}
            <B>Autorizar</B>.
          </li>
        </Steps>
      </Guide>

      <Guide
        title="VS Code e Cursor"
        subtitle="Arquivo de configuração do editor"
        open={open === "editors"}
        onToggle={() => toggle("editors")}
      >
        <p className="text-sm text-text-secondary mb-2">
          <B>VS Code</B>: crie{" "}
          <code className="text-text-primary">.vscode/mcp.json</code> (ou use{" "}
          <B>MCP: Add Server</B> na paleta de comandos) com:
        </p>
        <CopyField value={vscodeConfig} />
        <p className="text-sm text-text-secondary mb-2 mt-4">
          <B>Cursor</B>: em{" "}
          <code className="text-text-primary">~/.cursor/mcp.json</code>:
        </p>
        <CopyField value={cursorConfig} />
        <Note>
          Ao iniciar o servidor, o editor abre a página do Tucano para você
          autorizar.
        </Note>
      </Guide>

      <Guide
        title="Outros apps (configuração manual)"
        subtitle="Para qualquer app compatível com MCP"
        open={open === "manual"}
        onToggle={() => toggle("manual")}
      >
        <p className="text-sm text-text-secondary mb-3">
          Use estes dados no campo de servidor MCP remoto do app:
        </p>
        <CopyField
          label="URL do servidor (transporte HTTP / Streamable HTTP)"
          value={MCP_URL}
        />
        <ul className="space-y-1.5 text-sm text-text-secondary mb-3">
          <li>
            <B>Autenticação:</B> OAuth 2.1 com PKCE e registro dinâmico de
            cliente. Não precisa de client ID nem secret.
          </li>
          <li>
            <B>Permissões:</B>{" "}
            <code className="text-text-primary">tucano:read</code> (ver) e{" "}
            <code className="text-text-primary">tucano:write</code> (lançar,
            editar e apagar). Pedindo só a primeira, o app fica somente leitura.
          </li>
        </ul>
        <CopyField
          label="Descoberta do recurso protegido"
          value={`${SITE_ORIGIN}/.well-known/oauth-protected-resource`}
        />
        <CopyField
          label="Servidor de autorização"
          value={`${SITE_ORIGIN}/.well-known/oauth-authorization-server`}
        />
      </Guide>
    </div>
  );
}
