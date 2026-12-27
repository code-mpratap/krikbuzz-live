import { useEffect, useState } from 'react';
import { api, type Session } from './api.ts';
import { errorText, quiet } from './ui.ts';

const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function subscription(): Promise<PushSubscription> {
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api<{ key: string }>('/push/key');
  const options = { userVisibleOnly: true, applicationServerKey: bytes(key) };
  try {
    return await reg.pushManager.subscribe(options);
  } catch (e) {
    // Left over from another server key: replace it.
    const old = await reg.pushManager.getSubscription();
    if (!old) throw e;
    await old.unsubscribe();
    return reg.pushManager.subscribe(options);
  }
}

export function WicketAlerts({ id, session, needLogin }: { id: string; session: Session | null; needLogin: () => void }) {
  const flag = `krikbuzz.alerts.${id}`;
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setOn(supported && Notification.permission === 'granted' && localStorage.getItem(flag) === '1'); }, [flag]);
  if (!supported) return null;

  const toggle = async () => {
    if (!session) return needLogin();
    setBusy(true);
    setError('');
    try {
      if (on) {
        const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
        if (sub) await api(`/matches/${id}/alerts`, { method: 'DELETE', body: { endpoint: sub.endpoint } });
        localStorage.removeItem(flag);
        setOn(false);
      } else if ((await Notification.requestPermission()) !== 'granted') {
        setError('Notifications are blocked. Allow them for this site in your browser settings.');
      } else {
        await api(`/matches/${id}/alerts`, { body: (await subscription()).toJSON() });
        localStorage.setItem(flag, '1');
        setOn(true);
      }
    } catch (e) {
      setError((e as { status?: number }).status ? (e as Error).message : 'This browser could not turn on alerts. Try Chrome, or install the app first on iPhone.');
    }
    setBusy(false);
  };
  return (
    <div className="px-4 py-3">
      <button className={quiet(on)} aria-pressed={on} disabled={busy} onClick={toggle}>{on ? 'Wicket alerts are on' : 'Alert me on wickets'}</button>
      {error && <p className={errorText} role="alert">{error}</p>}
    </div>
  );
}
