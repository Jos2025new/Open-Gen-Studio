import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, RefreshCw, Users } from '../../ui/icons';
import { WAVE2_ACCOUNT_SLOTS, type AccountStatus, type HostAccountId } from '../../../engine/accessTypes';
import { LOCAL_WRITE } from '../../../lib/disk';
import { setSettings, toast, useStore } from '../../../store/store';
import { AccessBrandIcon } from '../../ui/AccessBrandIcon';
import { Button } from '../../ui/primitives';
import { SetGroup } from './SettingsRows';

interface ServerAccountInfo {
  id: HostAccountId;
  status: AccountStatus;
  detail?: string;
  version?: string;
}

const VALID_IDS = new Set<HostAccountId>(['antigravity', 'codex', 'claude']);
const VALID_STATUSES = new Set<AccountStatus>(['available', 'connected', 'expired', 'not_detected', 'login_required']);

function isHostAccountId(v: unknown): v is HostAccountId {
  return typeof v === 'string' && VALID_IDS.has(v as HostAccountId);
}

function isAccountStatus(v: unknown): v is AccountStatus {
  return typeof v === 'string' && VALID_STATUSES.has(v as AccountStatus);
}

async function readJsonSafe<T>(res: Response): Promise<T | null> {
  try {
    const target = typeof res.clone === 'function' ? res.clone() : res;
    return (await target.json()) as T;
  } catch {
    return null;
  }
}

function statusPill(status: AccountStatus, isActive: boolean): { className: string; dataStatus: string; text: string } {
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
  const [accountsMap, setAccountsMap] = useState<Partial<Record<HostAccountId, ServerAccountInfo>>>({});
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
      const res = await fetch('/x/store/accounts', { cache: 'no-store' });
      if (!res?.ok) return;
      const body = await readJsonSafe<{ accounts?: unknown }>(res);
      if (!mounted.current || !Array.isArray(body?.accounts)) return;
      const next: Partial<Record<HostAccountId, ServerAccountInfo>> = {};
      for (const item of body.accounts) {
        if (!item || typeof item !== 'object') continue;
        const raw = item as Record<string, unknown>;
        if (!isHostAccountId(raw.id) || !isAccountStatus(raw.status)) continue;
        next[raw.id] = {
          id: raw.id,
          status: raw.status,
          ...(typeof raw.detail === 'string' ? { detail: raw.detail } : {}),
          ...(typeof raw.version === 'string' ? { version: raw.version } : {}),
        };
      }
      setAccountsMap(next);
    } catch {
      // Server unavailable or offline preview; keep default slots safely.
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
      const res = await fetch('/x/store/accounts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE },
        body: JSON.stringify({ id }),
      });
      const body = await readJsonSafe<{ ok?: boolean; account?: Record<string, unknown>; error?: string }>(res);
      if (!mounted.current) return;
      const acct = body?.account;
      if (acct && isHostAccountId(acct.id) && acct.id === id && isAccountStatus(acct.status)) {
        const updated: ServerAccountInfo = {
          id: acct.id,
          status: acct.status,
          ...(typeof acct.detail === 'string' ? { detail: acct.detail } : {}),
        };
        setAccountsMap((prev) => ({ ...prev, [id]: updated }));
      }
      const ok = Boolean(res.ok && body?.ok);
      const slot = WAVE2_ACCOUNT_SLOTS.find((s) => s.id === id);
      const nextStatus = acct && isAccountStatus(acct.status) ? acct.status : undefined;
      const message = ok
        ? `${label} connection works`
        : nextStatus === 'login_required' || nextStatus === 'expired'
          ? (slot?.loginHint ?? 'Sign in to this app and check again.')
          : (body?.error || `Could not reach ${label}.`);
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

  return (
    <SetGroup icon={Users} title="Accounts on this computer">
      {WAVE2_ACCOUNT_SLOTS.map((slot) => {
        const server = accountsMap[slot.id];
        const status: AccountStatus = server?.status ?? slot.status;
        const isActive = settings.agent.provider === 'host_account' && settings.activeHostAccountId === slot.id;
        const isReady = status === 'available' || status === 'connected';
        const needsLogin = status === 'login_required' || status === 'expired';
        const pill = statusPill(status, isActive);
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
                    Test
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => disconnectAccount(slot.label)}
                  >
                    Disconnect
                  </Button>
                </>
              ) : isReady ? (
                <Button
                  size="sm"
                  variant="primary"
                  icon={Check}
                  onClick={() => activateAccount(slot.id, slot.label)}
                >
                  Use for my agent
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
      })}
      <div className="acc-slot-row">
        <span className="acc-slot-detail faint">
          {loading ? 'Checking accounts on this computer…' : 'Uses your existing sign-in ($0 API cost).'}
        </span>
        <Button size="sm" variant="ghost" icon={RefreshCw} loading={loading} onClick={() => void probeAccounts()}>
          Refresh
        </Button>
      </div>
    </SetGroup>
  );
}
