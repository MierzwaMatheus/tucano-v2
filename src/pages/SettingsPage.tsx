import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { ExternalLink, User, Tag, Users, ChevronRight, Mail, RefreshCw } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { ConnectedAgents } from "../components/ConnectedAgents";
import { ConnectedWidgets } from "../components/ConnectedWidgets";
import { DueNoticeSettings } from "../components/DueNoticeSettings";
import { gatekeyFront } from "../lib/gatekey";


export function SettingsPage() {
  const user = useQuery(api.users.getCurrentUser);

  return (
    <div className="p-4 pb-24 max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold text-text-primary mb-6">
        Configurações
      </h1>

      <section className="bg-surface-card rounded-card border border-border-subtle p-6 mb-4">
        <h2 className="text-lg font-semibold text-text-primary mb-4">
          Perfil
        </h2>
        <div className="flex items-center gap-4 mb-4">
          <div className="w-16 h-16 rounded-full bg-surface-elevated border-2 border-border-subtle flex items-center justify-center overflow-hidden">
            {user?.photoUrl ? (
              <img src={user.photoUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <User size={28} className="text-text-muted" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-text-primary font-medium truncate">
              {user?.name ?? "Sem nome"}
            </p>
            <p className="text-text-muted text-sm truncate">{user?.email}</p>
          </div>
        </div>
        <p className="text-text-secondary text-sm mb-4">
          Nome, foto, senha e passkeys ficam na sua conta do GateKey e valem para todos os
          seus apps.
        </p>
        <a
          href={gatekeyFront.accountUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-button bg-surface-elevated text-text-secondary font-medium hover:bg-surface-elevated/80 transition-colors"
        >
          <ExternalLink size={16} />
          Editar no GateKey
        </a>
      </section>

      <Link
        to="/categories"
        className="flex items-center justify-between bg-surface-card rounded-card border border-border-subtle p-6 mb-4 hover:bg-surface-elevated transition-colors"
      >
        <span className="flex items-center gap-3 text-text-primary font-semibold">
          <Tag size={18} className="text-accent" />
          Categorias
        </span>
        <ChevronRight size={18} className="text-text-muted" />
      </Link>

      <Link
        to="/recurring"
        className="flex items-center justify-between bg-surface-card rounded-card border border-border-subtle p-6 mb-4 hover:bg-surface-elevated transition-colors"
      >
        <span className="flex items-center gap-3 text-text-primary font-semibold">
          <RefreshCw size={18} className="text-accent" />
          Assinaturas e contas fixas
        </span>
        <ChevronRight size={18} className="text-text-muted" />
      </Link>

      <Link
        to="/envelope-types"
        className="flex items-center justify-between bg-surface-card rounded-card border border-border-subtle p-6 mb-4 hover:bg-surface-elevated transition-colors"
      >
        <span className="flex items-center gap-3 text-text-primary font-semibold">
          <Mail size={18} className="text-accent" />
          Tipos de envelope
        </span>
        <ChevronRight size={18} className="text-text-muted" />
      </Link>

      <Link
        to="/contacts"
        className="flex items-center justify-between bg-surface-card rounded-card border border-border-subtle p-6 mb-4 hover:bg-surface-elevated transition-colors"
      >
        <span className="flex items-center gap-3 text-text-primary font-semibold">
          <Users size={18} className="text-accent" />
          Contatos
        </span>
        <ChevronRight size={18} className="text-text-muted" />
      </Link>

      <DueNoticeSettings />

      <ConnectedWidgets />

      <ConnectedAgents />

    </div>
  );
}
