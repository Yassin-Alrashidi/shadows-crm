// Shadows push worker. Drains public.push_queue and sends through FCM HTTP v1.
// Secrets: FCM_SERVICE_ACCOUNT (the service-account JSON, as a string), PUSH_SECRET (shared header value).
// With FCM_SERVICE_ACCOUNT empty the worker reports "skipped" and sends nothing.
// No external libraries: the database is reached over PostgREST with the service role key.
const SB_URL = Deno.env.get("SUPABASE_URL") || "";
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const SA = Deno.env.get("FCM_SERVICE_ACCOUNT") || "";
const SECRET = Deno.env.get("PUSH_SECRET") || "";
const PROJECT_ID = "shadows-f5157";

const b64u = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function accessToken(sa: Record<string, string>): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claims = {
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  };
  const enc = (o: unknown) => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const input = enc(header) + "." + enc(claims);
  const pem = String(sa.private_key).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(input)),
  );
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: input + "." + b64u(sig),
    }),
  });
  const j = await res.json();
  if (!j.access_token) throw new Error("oauth " + res.status + " " + JSON.stringify(j).slice(0, 200));
  return j.access_token as string;
}

async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(SB_URL + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: SRK,
      authorization: "Bearer " + SRK,
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
  const t = await r.text();
  if (!r.ok) throw new Error("db " + r.status + " " + t.slice(0, 200));
  return t ? JSON.parse(t) : null;
}

async function send(token: string, title: string, body: string, link: string | null, bearer: string) {
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${PROJECT_ID}/messages:send`, {
    method: "POST",
    headers: { authorization: "Bearer " + bearer, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title, body },
        android: { priority: "HIGH", notification: { channel_id: "shadows_default" } },
        data: link ? { link } : {},
      },
    }),
  });
  const txt = await r.text();
  if (!r.ok) throw new Error("fcm " + r.status + " " + txt.slice(0, 300));
  return txt;
}

Deno.serve(async (req) => {
  if (SECRET && req.headers.get("x-push-secret") !== SECRET) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }
  if (!SA) return Response.json({ skipped: "no_credential" });

  let sa: Record<string, string>;
  try { sa = JSON.parse(SA); } catch { return Response.json({ skipped: "bad_credential" }); }

  const body = await req.json().catch(() => ({}));

  if (body && body.token) {
    let bearer: string;
    try { bearer = await accessToken(sa); } catch (e) {
      return Response.json({ sent: 0, error: String((e as Error).message) });
    }
    try {
      const out = await send(body.token, body.title || "Shadows", body.body || "", body.link || null, bearer);
      return Response.json({ sent: 1, fcm: out.slice(0, 200) });
    } catch (e) {
      return Response.json({ sent: 0, error: String((e as Error).message) });
    }
  }

  let rows: Array<{ id: string; user_id: string; title: string; body: string; link: string | null }>;
  try {
    rows = await db("push_queue?status=eq.queued&order=created_at.asc&limit=50&select=id,user_id,title,body,link");
  } catch (e) {
    return Response.json({ error: String((e as Error).message) }, { status: 500 });
  }
  if (!rows || !rows.length) return Response.json({ queued: 0 });

  let bearer: string;
  try { bearer = await accessToken(sa); } catch (e) {
    const msg = String((e as Error).message).slice(0, 300);
    await db("push_queue?id=in.(" + rows.map((r) => r.id).join(",") + ")", {
      method: "PATCH", body: JSON.stringify({ status: "failed", error: msg }),
    }).catch(() => {});
    return Response.json({ error: msg }, { status: 500 });
  }

  let sent = 0, failed = 0, noDevice = 0;
  for (const row of rows) {
    let devs: Array<{ token: string }> = [];
    try {
      devs = await db("device_tokens?user_id=eq." + row.user_id + "&select=token") || [];
    } catch (_e) { devs = []; }
    if (!devs.length) {
      await db("push_queue?id=eq." + row.id, { method: "PATCH", body: JSON.stringify({ status: "no_device" }) }).catch(() => {});
      noDevice++; continue;
    }
    let ok = false, lastErr = "";
    for (const d of devs) {
      try { await send(d.token, row.title, row.body, row.link, bearer); ok = true; }
      catch (e) {
        lastErr = String((e as Error).message).slice(0, 300);
        if (/UNREGISTERED|INVALID_ARGUMENT/.test(lastErr)) {
          await db("device_tokens?token=eq." + encodeURIComponent(d.token), { method: "DELETE" }).catch(() => {});
        }
      }
    }
    await db("push_queue?id=eq." + row.id, {
      method: "PATCH",
      body: JSON.stringify({ status: ok ? "sent" : "failed", sent_at: ok ? new Date().toISOString() : null, error: ok ? null : lastErr }),
    }).catch(() => {});
    ok ? sent++ : failed++;
  }
  return Response.json({ queued: rows.length, sent, failed, noDevice });
});
