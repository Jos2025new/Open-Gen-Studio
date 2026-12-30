import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, Plus, Users } from '../../ui/icons';
import { WAVE2_ACCOUNT_SLOTS, type AccountStatus, type HostAccountId, type HostAccountSlot } from '../../../engine/accessTypes';
import { activateHostAccount, deactivateHostAccount } from '../../../engine/llmCatalog';
import { fetchHostAccounts, getCachedHostAccounts, sortHostAccountSlots, testHostAccount } from '../../../engine/providers/hostAccount';
import { toast, useStore } from '../../../store/store';
import { AccessBrandIcon } from '../../ui/AccessBrandIcon';
import { Button } from '../../ui/primitives';
import { SetGroup } from './SettingsRows';

function statusIndicator(status: AccountStatus, isActive: boolean, hasServerStatus: boolean): { dotClass: string; dataStatus: string; label: string; inlineText?: string } {
  if (hasServerStatus && (status === 'expired' || status === 'login_required' || status === 'not_detected')) {
    if (status === 'expired') return { dotClass: 'dot-warn', dataStatus: 'expired', label: 'Expired', inlineText: 'Expired' };
    if (status === 'login_required') return { dotClass: 'dot-warn', dataStatus: 'login_required', label: 'Sign in needed', inlineText: 'Sign in needed' };
    return { dotClass: 'dot-off', dataStatus: 'not_detected', label: 'Not installed' };
  }
  if (isActive) return { dotClass: 'dot-ready', dataStatus: 'active', label: 'Active' };
  if (status === 'available' || status === 'connected') {
    return { dotClass: 'dot-standby', dataStatus: status, label: 'Ready' };
  }
  if (status === 'expired') return { dotClass: 'dot-warn', dataStatus: 'expired', label: 'Expired', inlineText: 'Expired' };
  if (status === 'login_required') {
    return { dotClass: 'dot-warn', dataStatus: 'login_required', label: 'Sign in needed', inlineText: 'Sign in needed' };
  }
  return { dotClass: 'dot-off', dataStatus: 'not_detected', label: 'Not installed' };
}

/** Settings -> Models & Access -> Accounts on this computer: detect and 1-click activate local subscriptions. */
export function HostAccountsSection() {
  const settings = useStore((s) => s.settings);
  const [accountsMap, setAccountsMap] = useState<Partial<Record<HostAccountId, HostAccountSlot>>>(() => {
    const cached = getCachedHostAccounts();
    if (!cached) return {};
    const initial: Partial<Record<HostAccountId, HostAccountSlot>> = {};
    for (const item of cached) initial[item.id] = item;
    return initial;
  });
  const [checkFailed, setCheckFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [testingId, setTestingId] = useState<HostAccountId | null>(null);
  const [showMore, setShowMore] = useState(false);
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
    activateHostAccount(id);
    toast(`${label} is active for your agent`, 'success');
  };

  const disconnectAccount = (label: string) => {
    deactivateHostAccount();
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
  const isHostActive = settings.agent.provider === 'host_account';
  const resolvedSlots = WAVE2_ACCOUNT_SLOTS.map((slot) => accountsMap[slot.id] ?? slot);
  const orderedSlots = sortHostAccountSlots(resolvedSlots, settings.activeHostAccountId, isHostActive);
  const primarySlots = orderedSlots.filter((slot) => {
    const status: AccountStatus = accountsMap[slot.id]?.status ?? slot.status;
    return status !== 'not_detected' || (isHostActive && settings.activeHostAccountId === slot.id);
  });
  const hiddenSlots = orderedSlots.filter((slot) => !primarySlots.some((p) => p.id === slot.id));
  const visibleSlots = primarySlots.length > 0 ? primarySlots : orderedSlots;
  const collapsedSlots = primarySlots.length > 0 ? hiddenSlots : [];

  const renderSlot = (slot: (typeof WAVE2_ACCOUNT_SLOTS)[number]) => {
    const server = accountsMap[slot.id];
    const status: AccountStatus = server?.status ?? slot.status;
    const isActive = settings.agent.provider === 'host_account' && settings.activeHostAccountId === slot.id;
    const isReady = status === 'available' || status === 'connected';
    const needsLogin = status === 'login_required' || status === 'expired';
    const ind = checkFailed && !server
      ? { dotClass: 'dot-off', dataStatus: 'unknown', label: 'Could not check', inlineText: 'Could not check' }
      : statusIndicator(status, isActive, Boolean(server));
    const testNote = testNotes[slot.id];
    const subtitle = needsLogin ? (slot.loginHint ?? slot.detail) : '';

    return (
      <div key={slot.id} className="acc-slot-row" data-account-slot={slot.id} data-tip={slot.detail}>
        <div className="acc-slot-lead">
          <span className="acc-brand-wrap">
            <AccessBrandIcon id={slot.id} />
            <span
              className={`dot acc-brand-dot ${ind.dotClass}`}
              role="img"
              aria-label={ind.label}
              data-tip={ind.label}
              data-status={ind.dataStatus}
            />
          </span>
          <div className="acc-slot-main">
            <div className="acc-slot-title">
              <span className="prov-name">{slot.label}</span>
              {ind.inlineText ? (
                <span className="acc-slot-detail faint">{ind.inlineText}</span>
              ) : null}
            </div>
            {subtitle ? <span className="acc-slot-detail faint">{subtitle}</span> : null}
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
                loading={testingId === slot.id}
                onClick={() => void testAccount(slot.id, slot.label)}
              >
                Verify
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => disconnectAccount(slot.label)}
              >
                Stop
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
              loading={loading}
              onClick={() => void probeAccounts()}
            >
              Retry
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
        <div className="acc-keys-list" hidden={!showMore}>
          {collapsedSlots.map(renderSlot)}
        </div>
      ) : null}
      <div className="acc-section-bar">
        <Button
          size="sm"
          variant="secondary"
          loading={loading}
          data-tip="Check installed desktop accounts"
          onClick={() => void probeAccounts()}
        >
          Detect
        </Button>
        {collapsedSlots.length > 0 ? (
          <Button
            size="sm"
            variant="ghost"
            icon={Plus}
            aria-expanded={showMore}
            data-tip={`Show ${collapsedSlots.map((s) => s.label).join(', ')}`}
            onClick={() => setShowMore((v) => !v)}
          >
            {showMore ? 'Hide' : 'Add'}
          </Button>
        ) : null}
      </div>
    </SetGroup>
  );
}
