import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './primitives';

interface ErrorBoundaryProps {
  label?: string;
  onClose?: () => void;
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** Lightweight React error boundary so dialog/panel crashes never white-screen the app. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary${this.props.label ? `:${this.props.label}` : ''}]`, error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="error-boundary-box" role="alert" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
        <strong style={{ fontSize: 'var(--fs-s)', color: 'var(--text)' }}>
          Something went wrong{this.props.label ? ` in ${this.props.label}` : ''}.
        </strong>
        <p style={{ margin: 0, fontSize: 'var(--fs-xs)', color: 'var(--text-3)' }}>
          {this.state.error.message || 'An unexpected rendering error occurred.'}
        </p>
        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
          <Button type="button" size="sm" variant="secondary" onClick={() => this.setState({ error: null })}>
            Retry
          </Button>
          {this.props.onClose && (
            <Button type="button" size="sm" variant="ghost" onClick={this.props.onClose}>
              Close
            </Button>
          )}
        </div>
      </div>
    );
  }
}
