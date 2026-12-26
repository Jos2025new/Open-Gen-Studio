import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, RefreshCw, Users } from '../../ui/icons';
import { WAVE2_ACCOUNT_SLOTS, type AccountStatus, type HostAccountId, type HostAccountSlot } from '../../../engine/accessTypes';
import { loadLlmCatalog } from '../../../engine/catalog';
import { fetchHostAccounts, testHostAccount } from '../../../engine/providers/hostAccount';
import { setSettings, toast, useStore } from '../../../store/store';
import { AccessBrandIcon } from '../../ui/AccessBrandIcon';
import { Button } from '../../ui/primitives';
import { SetGroup } from './SettingsRows';

function statusPill(status: AccountStatus, isActive: boolean, hasServerStatus: boolean): { className: string; dataStatus: string; text: string } {
  if (hasServerStatus && (status === 'expired' || status === 'login_required' || status === 'not_detected')) {
    if (status === 'expired') return { className: 'acc-status is-expired', dataStatus: 'expired', text: 'Expired' };
    if (status === 'login_required') return { className: 'acc-status is-login_required', dataStatus: 'login_required', text: 'Sign in needed' };
    return { className: 'acc-status is-not_detected', dataStatus: 'not_detected', text: 'Not installed' };
  }
  if (isActive) return { className: 'acc-status is-connected', dataStatus: 'active', text: 'Active' };
  if (status === 'available' || status === 'connected') {
    return { className: 'acc-status is-available', dataStatus: status, text: 'Ready' };
  }
  if (status === 'expired') return { className: 'acc-status is-expired', dataStatus: 'expired', text: 'Expired' };
  if (status === 'login_required') {
    return { className: 'acc-status is-login_required', dataStatus: 'login_required', text: 'Sign in needed' };
  }
  return { className: 'acc-status is-not_detected', dataStatus: 'not_detected', text: 'Not installed' };
}

/** Settings -> Models & Access -> Accounts on this computer: detect and 1-click activate local subscriptions. */
export function HostAccountsSection() {
  const settings = useStore((s) => s.settings);
  const [accountsMap, setAccountsMap] = useState<Partial<Record<HostAccountId, HostAccountSlot>>>({});
  const [checkFailed, setCheckFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [testingId, setTestingId] = useState<HostAccountId | null>(null);
  const [testNotes, setTestNotes] = useState<Partial<Record<HostAccountId, { ok: boolean; message: string }>>>({});
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const probeAccounts = useCallback(async () => {
    if (mounted.current) setLoading(true);
    try {
      const { ok, accounts } = await fetchHostAccounts();
      if (!mounted.current) return;
      setCheckFailed(!ok);
      if (!ok) return;
      const next: Partial<Record<HostAccountId, HostAccountSlot>> = {};
      for (const item of accounts) next[item.id] = item;
      setAccountsMap(next);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void probeAccounts();
  }, [probeAccounts]);

  const activateAccount = (id: HostAccountId, label: string) => {
    setSettings((s) => ({
      activeHostAccountId: id,
      agent: {
        ...s.agent,
        provider: 'host_account',
        model: `host:${id}`,
        modelPinned: false,
      },
    }));
    void loadLlmCatalog('host_account', { force: true });
    toast(`${label} is active for your agent`, 'success');
  };

  const disconnectAccount = (label: string) => {
    setSettings((s) => ({
      activeHostAccountId: '',
      ...(s.agent.provider === 'host_account'
        ? { agent: { ...s.agent, provider: 'offline', model: '', modelPinned: false } }
        : {}),
    }));
    toast(`${label} disconnected`, 'info');
  };

  const testAccount = async (id: HostAccountId, label: string) => {
    setTestingId(id);
    setTestNotes((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      const { ok, account } = await testHostAccount(id);
      if (!mounted.current) return;
      setAccountsMap((prev) => ({ ...prev, [id]: account }));
      const slot = WAVE2_ACCOUNT_SLOTS.find((s) => s.id === id);
      const nextStatus = account.status;
      const message = ok
        ? `${label} sign-in verified`
        : nextStatus === 'login_required' || nextStatus === 'expired'
          ? (slot?.loginHint ?? 'Sign in to this app and check again.')
          : nextStatus === 'not_detected'
            ? `${label} is not installed on this computer.`
            : (account.detail || `Could not reach ${label}.`);
      setTestNotes((prev) => ({ ...prev, [id]: { ok, message } }));
      toast(message, ok ? 'success' : 'error');
    } catch {
      if (!mounted.current) return;
      const message = `Could not check ${label} right now.`;
      setTestNotes((prev) => ({ ...prev, [id]: { ok: false, message } }));
      toast(message, 'error');
    } finally {
      if (mounted.current) setTestingId((cur) => (cur === id ? null : cur));
    }
  };

  const hasActiveAgent = settings.agent.provider !== 'offline';
  const primarySlots = WAVE2_ACCOUNT_SLOTS.filter((slot) => {
    const status: AccountStatus = accountsMap[slot.id]?.status ?? slot.status;
    return status !== 'not_detected' || (settings.agent.provider === 'host_account' && settings.activeHostAccountId === slot.id);
  });
  const hiddenSlots = WAVE2_ACCOUNT_SLOTS.filter((slot) => !primarySlots.some((p) => p.id === slot.id));
  const visibleSlots = primarySlots.length > 0 ? primarySlots : WAVE2_ACCOUNT_SLOTS;
  const collapsedSlots = primarySlots.length > 0 ? hiddenSlots : [];

  const renderSlot = (slot: (typeof WAVE2_ACCOUNT_SLOTS)[number]) => {
    const server = accountsMap[slot.id];
    const status: AccountStatus = server?.status ?? slot.status;
    const isActive = settings.agent.provider === 'host_account' && settings.activeHostAccountId === slot.id;
    const isReady = status === 'available' || status === 'connected';
    const needsLogin = status === 'login_required' || status === 'expired';
    const pill = checkFailed && !server
      ? { className: 'acc-status is-not_detected', dataStatus: 'unknown', text: 'Could not check' }
      : statusPill(status, isActive, Boolean(server));
    const testNote = testNotes[slot.id];
    const subtitle = needsLogin ? (slot.loginHint ?? slot.detail) : slot.detail;

    return (
      <div key={slot.id} className="acc-slot-row" data-account-slot={slot.id}>
        <div className="acc-slot-lead">
          <AccessBrandIcon id={slot.id} />
          <div className="acc-slot-main">
            <div className="acc-slot-title">
              <span className="prov-name">{slot.label}</span>
              <span className={pill.className} data-status={pill.dataStatus}>
                {pill.text}
              </span>
            </div>
            <span className="acc-slot-detail faint">{subtitle}</span>
            {testNote ? (
              <span className={`gw-test-status is-${testNote.ok ? 'ok' : 'error'}`} role="status">
                {testNote.message}
              </span>
            ) : null}
          </div>
        </div>

        <div className="gw-actions">
          {isActive ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                icon={RefreshCw}
                loading={testingId === slot.id}
                onClick={() => void testAccount(slot.id, slot.label)}
              >
                Check sign-in
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => disconnectAccount(slot.label)}
              >
                Stop using
              </Button>
            </>
          ) : isReady ? (
            <Button
              size="sm"
              variant={hasActiveAgent ? 'secondary' : 'primary'}
              icon={Check}
              onClick={() => activateAccount(slot.id, slot.label)}
            >
              Use
            </Button>
          ) : needsLogin ? (
            <Button
              size="sm"
              variant="secondary"
              icon={RefreshCw}
              loading={loading}
              onClick={() => void probeAccounts()}
            >
              Check again
            </Button>
          ) : slot.installUrl ? (
            <a
              className="prov-link"
              href={slot.installUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`Get ${slot.label}`}
            >
              Get <ExternalLink size={12} />
            </a>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <SetGroup icon={Users} title="Accounts on this computer">
      {visibleSlots.map(renderSlot)}
      {collapsedSlots.length > 0 ? (
        <details className="acc-keys-fold">
          <summary className="acc-keys-summary">
            <span>Add subscription</span>
            <span className="faint">{collapsedSlots.map((s) => s.label).join(', ')}</span>
          </summary>
          <div className="acc-keys-list">
            {collapsedSlots.map(renderSlot)}
          </div>
        </details>
      ) : null}
      <div className="acc-slot-row">
        <span className="acc-slot-detail faint">
          {loading ? 'Checking accounts on this computer…' : 'Full agent with tools and images via your local CLI sign-in.'}
        </span>
        <Button size="sm" variant="ghost" icon={RefreshCw} loading={loading} onClick={() => void probeAccounts()}>
          Refresh
        </Button>
      </div>
    </SetGroup>
  );
}
