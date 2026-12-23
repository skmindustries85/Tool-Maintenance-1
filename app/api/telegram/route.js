// Telegram calls this address when someone presses a button on a Tool Store alert
// (or messages the bot). It passes the press, with Telegram's secret code, to the
// database function telegram_webhook(), which checks the code and who pressed.
export const dynamic = 'force-dynamic';

export async function POST(req) {
  const secret = req.headers.get('x-telegram-bot-api-secret-token') || '';
  if (!secret) return new Response('forbidden', { status: 401 });

  let update;
  try { update = await req.json(); } catch { return new Response('bad request', { status: 400 }); }

  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  try {
    const r = await fetch(`${url}/rest/v1/rpc/telegram_webhook`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_secret: secret, p_update: update }),
      cache: 'no-store',
    });
    if (r.status === 401 || r.status === 403) return new Response('forbidden', { status: 401 });
    // 200 tells Telegram the press was handled; 5xx makes Telegram retry later
    return new Response('ok', { status: r.ok ? 200 : 502 });
  } catch {
    return new Response('database unreachable', { status: 502 });
  }
}

export function GET() {
  return new Response('Tool Store Telegram endpoint', { status: 200 });
}