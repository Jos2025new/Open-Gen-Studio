import { useEffect, useSyncExternalStore } from 'react';
import { findExternalCommands, runExternalCommands } from '../../engine/externalCommands';
import type { ApprovalRequest } from '../../engine/commands';
import { priceFromEstimate } from '../../engine/money/ticket';
import { connectExternalCliTab } from '../../lib/externalCliTab';
import { holdsWriterLock, subscribeWriter } from '../../lib/writerLock';
import { Button } from '../ui/primitives';
import './external-cli.css';

interface PendingApproval {
  request: ApprovalRequest;
  resolve: (approved: boolean) => void;
}

interface CliState {
  status: 'idle' | 'linking' | 'linked';
  notice: string;
  approval: PendingApproval | null;
}

let connection: AbortController | null = null;
let cliState: CliState = { status: 'idle', notice: '', approval: null };
const listeners = new Set<() => void>();

function setCliState(patch: Partial<CliState>) {
  cliState = { ...cliState, ...patch };
  listeners.forEach((l) => l());
}

const subscribeCli = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};
const getCliState = () => cliState;

function disconnectCli() {
  connection?.abort();
}

let lifecycleBound = false;
function ensureLifecycle() {
  if (lifecycleBound || typeof window === 'undefined') return;
  lifecycleBound = true;
  window.addEventListener('pagehide', disconnectCli);
  subscribeWriter(() => { if (!holdsWriterLock()) disconnectCli(); });
}

function toggleCliLink() {
  ensureLifecycle();
  if (connection) {
    connection.abort();
    return;
  }
  if (!holdsWriterLock()) return;
  const controller = new AbortController();
  connection = controller;
  setCliState({ notice: '', status: 'linking' });

  void connectExternalCliTab({
    signal: controller.signal,
    onReady: () => setCliState({ status: 'linked' }),
    execute: (operation, input, signal, deadline) => {
      if (signal.aborted || Date.now() >= deadline || !holdsWriterLock()) {
        return { ok: false, error: { code: 'disconnected', message: 'The sandbox tab is no longer available.' } };
      }
      if (operation === 'find') return findExternalCommands(input);
      return runExternalCommands(input, (request) => new Promise<boolean>((done) => {
        if (signal.aborted) return done(false);
        const cancel = () => resolve(false);
        const resolve = (approved: boolean) => {
          signal.removeEventListener('abort', cancel);
          if (cliState.approval?.resolve === resolve) setCliState({ approval: null });
          done(approved && !signal.aborted && Date.now() < deadline && holdsWriterLock());
        };
        signal.addEventListener('abort', cancel, { once: true });
        setCliState({ approval: { request, resolve } });
      }), signal);
    },
  }).then(() => {
    if (!controller.signal.aborted) setCliState({ notice: 'CLI disconnected. Link this tab again to resume.' });
  }).catch((error: unknown) => {
    if (!controller.signal.aborted) setCliState({ notice: error instanceof Error ? error.message : 'Could not link the sandbox CLI.' });
  }).finally(() => {
    connection = null;
    setCliState({ status: 'idle' });
  });
}

function spendMax({ steps }: ApprovalRequest) {
  let maximum = 0;
  for (const step of steps) {
    if (step.effect !== 'spend') continue;
    const { estimate, review } = step;
    const max = priceFromEstimate(estimate).maxVerifiableUsd;
    if (!review || max === null || estimate.unbounded || (estimate.approximate && !estimate.exact) ||
        Object.values(review.stepCaps ?? {}).some((cap) => cap === null)) return null;
    maximum += max;
  }
  return maximum;
}

/** Inline Link CLI control for the Connected hub popover in sandbox mode. */
export function ExternalCliLink() {
  const canLink = useSyncExternalStore(subscribeWriter, holdsWriterLock);
  const { status, notice } = useSyncExternalStore(subscribeCli, getCliState);
  useEffect(() => { ensureLifecycle(); }, []);

  return (
    <div className="external-cli-inline">
      <Button
        size="sm"
        variant="ghost"
        data-testid="external-cli-link"
        disabled={!canLink || status === 'linking'}
        aria-pressed={status === 'linked'}
        onClick={toggleCliLink}
      >
        {status === 'linked' ? 'Unlink CLI from this tab' : status === 'linking' ? 'Linking CLI…' : 'Link CLI to this tab'}
      </Button>
      <span className="external-cli-status" role="status" data-testid="external-cli-status">
        {notice || (status === 'linked' ? 'CLI linked' : '')}
      </span>
    </div>
  );
}

/** Floating approval card shown only when an external CLI command requests approval. */
export function ExternalCliApprovalCard() {
  const { approval } = useSyncExternalStore(subscribeCli, getCliState);
  useEffect(() => { ensureLifecycle(); }, []);
  if (!approval) return null;

  const maximum = spendMax(approval.request);
  return (
    <section className="external-cli-approval is-floating" data-testid="external-cli-approval" aria-label="External CLI approval" role="region">
      <strong>External CLI requests approval</strong>
      <ol>
        {approval.request.steps.map((step) => (
          <li key={step.step} value={step.step}>
            <strong>{step.title}</strong> · {step.effect} · <code>{step.cmd}</code>
            <details>
              <summary>Target and arguments</summary>
              <pre>{JSON.stringify({ on: step.on, args: step.args }, null, 2)}</pre>
              {step.review?.details.map((detail, i) => <p key={i}>{detail}</p>)}
            </details>
          </li>
        ))}
      </ol>
      {maximum === null ? <p>The maximum cost could not be verified.</p> :
        maximum > 0 ? <p>Maximum approved cost {maximum.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 })}</p> : null}
      <div className="external-cli-actions">
        <Button size="sm" variant="ghost" data-testid="external-cli-reject" onClick={() => approval.resolve(false)}>Reject</Button>
        <Button size="sm" variant="primary" data-testid="external-cli-approve" disabled={maximum === null}
          onClick={() => approval.resolve(maximum !== null)}>Approve</Button>
      </div>
    </section>
  );
}

export function ExternalCliControl() {
  return (
    <div className="external-cli">
      <ExternalCliLink />
      <ExternalCliApprovalCard />
    </div>
  );
}
