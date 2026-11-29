import { useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../../firebase';
type Access = { canManageOverrides: boolean; managerOverrides: boolean; permissionRevision: string };
export default function StoreOverrideAuthorization({ workspaceId, storeId }: { workspaceId: string; storeId: string }) {
  const [access, setAccess] = useState<Access>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const read = async () => (await httpsCallable<unknown, Access>(functions!, 'editStoreOrderDetails')({ action: 'permissions', workspaceId, storeId })).data;
  useEffect(() => {
    let active = true;
    if (functions) void read().then(data => { if (active) setAccess(data); }).catch(() => {});
    return () => { active = false; };
  }, [workspaceId, storeId]);
  if (!access?.canManageOverrides) return null;
  return <fieldset className="manual-section" disabled={busy}>
    <legend>Manager operational overrides</legend>
    <label><input type="checkbox" checked={access.managerOverrides} onChange={async event => {
      const managerOverrides = event.target.checked;
      const reason = window.prompt('Reason for changing Store Manager override authorization (required, maximum 500 characters):');
      if (!reason?.trim() || reason.trim().length > 500 || !window.confirm(`${managerOverrides ? 'Authorize' : 'Revoke'} operational overrides for active Managers of this Store?`)) return;
      setBusy(true); setError('');
      try {
        await httpsCallable(functions!, 'editStoreOrderDetails')({ action:'permissions', workspaceId, storeId, managerOverrides,
          permissionRevision:access.permissionRevision, override:{confirmed:true,reason:reason.trim()} });
        setAccess(await read());
      } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to update authorization.'); }
      finally { setBusy(false); }
    }} /> Allow active Managers to confirm special dates and hours for this Store</label>
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}
