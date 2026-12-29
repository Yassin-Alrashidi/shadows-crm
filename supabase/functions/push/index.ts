// Shadows push worker — supports BOTH Android (FCM HTTP v1) and Web Push (Safari iOS 16.4+ PWA / Chrome / Desktop).
// Existing secrets (Android): FCM_SERVICE_ACCOUNT, PUSH_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// New secrets (Web Push):
//   VAPID_PUBLIC_KEY  = public key from VAPID_SECRETS.txt
//   VAPID_PRIVATE_KEY = private key from VAPID_SECRETS.txt
//   VAPID_SUBJECT     = "mailto:yassin.alrashidi.112@gmail.com"
import webpush from "npm:web-push@3.6.7";

const SB_URL = Deno.env.get("SUPABASE_URL") || "";
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const SA = Deno.env.get("FCM_SERVICE_ACCOUNT") || "";
const SECRET = Deno.env.get("PUSH_SECRET") || "";
const PROJECT_ID = "shadows-f5157";

const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") || "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") || "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") || "mailto:yassin.alrashidi.112@gmail.com";

const b64u = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function fcmAccessToken(sa: Record<string, string>): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: unknown) => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const input = enc({ alg: "RS256", typ: "JWT" }) + "." + enc({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  });
  const pem = String(sa.private_key).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1_v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1_v1_5", key, new TextEncoder().encode(input)));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: input + "." + b64u(sig) }),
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

async function sendFCM(token: string, title: string, body: string, link: string | null, bearer: string) {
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

async function sendWebPush(subJson: string, title: string, body: string, link: string | null) {
  const sub = JSON.parse(subJson);
  const payload = JSON.stringify({
    title: title || "Shadows CRM",
    body: body || "",
    link: link || "./",
  });
  await webpush.sendNotification(sub, payload);
}

Deno.serve(async (req) => {
  if (SECRET && req.headers.get("x-push-secret") !== SECRET) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }
  const hasFCM = !!SA;
  const hasWebPush = !!(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
  if (!hasFCM && !hasWebPush) return Response.json({ skipped: "no_credential" });

  if (hasWebPush) {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  }

  let rows: Array<{ id: string; user_id: string; title: string; body: string; link: string | null }>;
  try {
    rows = await db("push_queue?status=eq.queued&order=created_at.asc&limit=50&select=id,user_id,title,body,link");
  } catch (e) {
    return Response.json({ error: String((e as Error).message) }, { status: 500 });
  }
  if (!rows || !rows.length) return Response.json({ queued: 0 });

  let fcmBearer = "";
  if (hasFCM) {
    try { fcmBearer = await fcmAccessToken(JSON.parse(SA)); } catch (_e) {}
  }

  let sent = 0, failed = 0, noDevice = 0;
  for (const row of rows) {
    let devs: Array<{ token: string; platform?: string }> = [];
    try {
      devs = await db("device_tokens?user_id=eq." + row.user_id + "&select=token,platform") || [];
    } catch (_e) { devs = []; }
    if (!devs.length) {
      await db("push_queue?id=eq." + row.id, { method: "PATCH", body: JSON.stringify({ status: "no_device" }) }).catch(() => {});
      noDevice++; continue;
    }
    let ok = false, lastErr = "";
    for (const d of devs) {
      try {
        if (d.platform === "web" || d.token.startsWith("{")) {
          if (!hasWebPush) throw new Error("webpush_not_configured");
          await sendWebPush(d.token, row.title, row.body, row.link);
        } else {
          if (!fcmBearer) throw new Error("fcm_not_configured");
          await sendFCM(d.token, row.title, row.body, row.link, fcmBearer);
        }
        ok = true;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        lastErr = String((e as Error).message).slice(0, 300);
        if (status === 404 || status === 410 || /UNREGISTERED|INVALID_ARGUMENT/.test(lastErr)) {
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
