#!/bin/bash
# usage: callmix-setup.sh                  (asks for the CallMix X-API-KEY; or: cat keyfile | callmix-setup.sh)
#        callmix-setup.sh --drop-password  (removes the old CALLMIX_ID/CALLMIX_PW lines once the key works)
# Checks the key with one vnMapping call for a number that is NOT in the account (050700000000), so no setting
# changes. The key travels only in the X-API-KEY header (never in argv, the body or a log); id/pw are not sent.
# Then writes CALLMIX_API_KEY into /opt/ars2fa/callmix.env (600 root), keeping every other line (CALLMIX_GUARD_RN,
# and the old CALLMIX_ID/CALLMIX_PW for rollback until --drop-password), and restarts the backend.
# The backend uses the key whenever CALLMIX_API_KEY is set; CallMix refuses id/pw requests from 2027-01-13.
set -euo pipefail
ENVF=/opt/ars2fa/callmix.env

write_env() {  # $1: new CALLMIX_API_KEY ("" = keep the current one), $2: 1 = drop CALLMIX_ID/CALLMIX_PW
  umask 077
  {
    if [ -f "$ENVF" ]; then
      grep -v -E '^(CALLMIX_API_KEY|CALLMIX_ID|CALLMIX_PW)=' "$ENVF" || true
      [ "$2" = 1 ] || grep -E '^(CALLMIX_ID|CALLMIX_PW)=' "$ENVF" || true
    fi
    if [ -n "$1" ]; then printf 'CALLMIX_API_KEY=%s\n' "$1"; else grep -E '^CALLMIX_API_KEY=' "$ENVF" || true; fi
  } > "$ENVF.new"
  chmod 600 "$ENVF.new" && mv "$ENVF.new" "$ENVF"
}

if [ "${1:-}" = "--drop-password" ]; then
  grep -q '^CALLMIX_API_KEY=.' "$ENVF" 2>/dev/null || { echo "NO_API_KEY: store the key first"; exit 2; }
  write_env "" 1
  echo "OLD_ID_PW_REMOVED"
  /opt/ars2fa/run-backend.sh >/opt/ars2fa/last-restart.log 2>&1 && tail -1 /opt/ars2fa/last-restart.log
  exit 0
fi

if [ -t 0 ]; then IFS= read -rsp "CallMix X-API-KEY: " KEY; echo; else IFS= read -r KEY; fi
KEY="${KEY%$'\r'}"; KEY="${KEY#"${KEY%%[![:space:]]*}"}"; KEY="${KEY%"${KEY##*[![:space:]]}"}"
[ -n "$KEY" ] || { echo "empty key"; exit 2; }
case "$KEY" in *[[:space:]]*|*[[:cntrl:]]*) unset KEY; echo "bad key"; exit 2;; esac

OUT=$(curl -s -m 15 -w '\n%{http_code}' -X POST https://m.callmix.co.kr/cmxapi/vnMapping \
  -H 'content-type: application/x-www-form-urlencoded; charset=utf-8' \
  -H @<(printf 'X-API-KEY: %s\n' "$KEY") \
  --data-binary 'vn=050700000000&rn=07051901900&linkYn=n&colorRing=0&callMent=0' || true)
CODE="${OUT##*$'\n'}"; RES="${OUT%$'\n'*}"
MSG=$(printf '%s' "$RES" | python3 -c 'import sys,json;j=json.load(sys.stdin);print(j.get("resCd",""),j.get("resMsg",""))' 2>/dev/null || echo "BAD_RESPONSE")
echo "CallMix reply: HTTP $CODE $MSG"
if [ "$CODE" = "401" ] || [ "$CODE" = "403" ] || printf '%s' "$MSG" | grep -q -i -E '인증|api.?key|패스워드|비밀번호|unauthori|forbidden'; then
  unset KEY; echo "KEY_REJECTED (nothing stored)"; exit 3
fi
if [ "$MSG" = "BAD_RESPONSE" ] || [ -z "$MSG" ]; then unset KEY; echo "CALLMIX_UNREACHABLE (nothing stored)"; exit 4; fi

write_env "$KEY" 0
unset KEY
echo "KEY_OK (stored in $ENVF)"
/opt/ars2fa/run-backend.sh >/opt/ars2fa/last-restart.log 2>&1 && tail -1 /opt/ars2fa/last-restart.log
