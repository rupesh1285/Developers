import { useEffect, useState } from 'react';
import './ServerStatus.css';

const SHOW_AFTER = 3000;
const RETRY_EVERY = 5000;
const GIVE_UP_AFTER = 120000;

const MESSAGES = {
  waking: 'Waking up the server. This can take up to a minute.',
  down: "Can't reach the server. Check your connection, then reload the page.",
};

// The free host sleeps when idle. Pinging on load starts it early, and the
// message explains the wait if it was asleep.
export default function ServerStatus() {
  const [status, setStatus] = useState('ok');

  useEffect(() => {
    const controller = new AbortController();
    const started = Date.now();
    let retryTimer;
    const showTimer = setTimeout(() => setStatus('waking'), SHOW_AFTER);

    const ping = async () => {
      try {
        const res = await fetch(`${import.meta.env.VITE_API_URL}/api/health`, { signal: controller.signal });
        if (!res.ok) throw new Error(`Health check returned ${res.status}`);
        clearTimeout(showTimer);
        setStatus('ok');
      } catch {
        if (controller.signal.aborted) return;
        if (Date.now() - started > GIVE_UP_AFTER) setStatus('down');
        else retryTimer = setTimeout(ping, RETRY_EVERY);
      }
    };
    ping();

    return () => {
      controller.abort();
      clearTimeout(showTimer);
      clearTimeout(retryTimer);
    };
  }, []);

  return (
    <div role="status">
      {status !== 'ok' && (
        <div className="server-status">
          {status === 'waking' && <i className="ri-loader-4-line ri-spin" aria-hidden="true"></i>}
          {MESSAGES[status]}
        </div>
      )}
    </div>
  );
}
