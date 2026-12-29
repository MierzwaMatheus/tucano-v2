import { Component, ReactNode } from "react";

interface Props {
  message: string;
  children: ReactNode;
}

export class CardsErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="text-center py-12">
        <p className="text-text-secondary font-medium">{this.props.message}</p>
        <button
          type="button"
          onClick={() => this.setState({ failed: false })}
          className="mt-4 text-sm text-accent hover:text-accent-hover transition-colors"
        >
          Tentar de novo
        </button>
      </div>
    );
  }
}
