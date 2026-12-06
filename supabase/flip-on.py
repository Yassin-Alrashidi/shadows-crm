#!/usr/bin/env python3
"""Turn push on, once the Google key and a Supabase token with edge-function
permissions are both available. Reads both from local files; prints only statuses.

usage: python3 supabase/flip-on.py --sa /path/service-account.json --token /path/token.txt
"""
import argparse, json, secrets, sys, urllib.request

REF = "tqvkxqivvmdynvofnjsa"
API = "https://api.supabase.com/v1/projects/" + REF


def call(tok, path, method="GET", body=None):
    req = urllib.request.Request(
        API + path,
        data=(json.dumps(body).encode() if body is not None else None),
        method=method,
        headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json", "User-Agent": "curl/8"},
    )
    try:
        return 200, urllib.request.urlopen(req).read().decode()
    except Exception as e:
        try:
            return getattr(e, "code", 0), e.read().decode()[:400]
        except Exception:
            return 0, str(e)


def sql(tok, statement):
    return call(tok, "/database/query", "POST", {"query": statement})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sa", required=True)
    ap.add_argument("--token", required=True)
    a = ap.parse_args()
    tok = open(a.token).read().strip()
    sa = open(a.sa).read().strip()
    json.loads(sa)  # fail early on a bad file, without printing it

    src = open("supabase/functions/push/index.ts", encoding="utf-8").read()
    code, out = call(tok, "/functions", "POST", {"slug": "push", "name": "push", "verify_jwt": False, "body": src})
    print("deploy function:", code, out[:200])
    if code not in (200, 201):
        print("STOP: function deploy failed")
        return 1

    shared = secrets.token_urlsafe(32)
    code, out = call(tok, "/secrets", "POST", [
        {"name": "FCM_SERVICE_ACCOUNT", "value": sa},
        {"name": "PUSH_SECRET", "value": shared},
    ])
    print("set secrets:", code, out[:200])
    if code not in (200, 201):
        print("STOP: secret write failed")
        return 1

    esc = shared.replace("'", "''")
    code, out = sql(tok, (
        "do $$ begin "
        "if exists (select 1 from vault.secrets where name = 'shadows_push_secret') then "
        "perform vault.update_secret((select id from vault.secrets where name = 'shadows_push_secret'), '%s'); "
        "else perform vault.create_secret('%s', 'shadows_push_secret', 'push drain shared secret'); "
        "end if; end $$;" % (esc, esc)))
    print("vault secret:", code, out[:200])

    code, out = sql(tok, open("sql/round13.sql", encoding="utf-8").read())
    print("cron schedule:", code, out[:200])

    # API-level proof: a deliberately unknown token must be rejected by FCM itself
    req = urllib.request.Request(
        "https://%s.supabase.co/functions/v1/push" % REF,
        data=json.dumps({"token": "not-a-real-device-token", "title": "Shadows", "body": "proof"}).encode(),
        method="POST",
        headers={"content-type": "application/json", "x-push-secret": shared},
    )
    try:
        print("proof call:", urllib.request.urlopen(req).read().decode()[:300])
    except Exception as e:
        try:
            print("proof call:", e.read().decode()[:300])
        except Exception:
            print("proof call:", str(e)[:200])
    return 0


if __name__ == "__main__":
    sys.exit(main())
