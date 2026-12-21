import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export type CarrierRequest = { vn: string; rn: string; link: boolean };
export type CarrierReply = { resCd: string; resMsg: string };
export type CarrierClient = (req: CarrierRequest) => Promise<CarrierReply>;
export type CarrierResult = { ok: boolean; code: string; message: string; ms: number };

/**
 * CallMix vnMapping: switches forwarding of one 0507 to its 070 on (linkYn=y) or off (linkYn=n).
 * Coloring and call comment are always sent as 0 ("선택 안함") so callers hear nothing from CallMix.
 * rn is always sent because the API treats it as required, also for linkYn=n.
 * Authentication (server env only):
 * - CALLMIX_API_KEY set: the key goes in the X-API-KEY request header and id/pw are never sent. CallMix
 *   accepts this from 2026-12-09 and, from 2027-01-13, refuses any request that still carries id/pw.
 * - otherwise CALLMIX_ID / CALLMIX_PW in the body (the old scheme, refused by CallMix from 2027-01-13).
 * With neither the client is disabled and only STATIC numbers can be leased.
 *
 * "Off" mode: with CALLMIX_GUARD_RN set, a resting number is not left unforwarded (callers would only hear
 * ringing) but forwarded to that guard 070, where no authentication ever waits, so the PBX answers with the
 * "not a valid access" message and hangs up. Without it, off means linkYn=n.
 */
@Injectable()
export class CarrierService {
  private readonly log = new Logger('CallMix');
  client: CarrierClient | null = CarrierService.fromEnv();
  readonly authMode = CarrierService.authMode();

  constructor(private readonly prisma: PrismaService) {}

  /** Which credentials fromEnv() will use: the API key wins over id/pw. */
  static authMode(env: NodeJS.ProcessEnv = process.env): 'API_KEY' | 'ID_PW' | null {
    if ((env.CALLMIX_API_KEY ?? '').trim()) return 'API_KEY';
    if (env.CALLMIX_ID && env.CALLMIX_PW) return 'ID_PW';
    return null;
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): CarrierClient | null {
    const mode = CarrierService.authMode(env);
    if (!mode) return null;
    const apiKey = (env.CALLMIX_API_KEY ?? '').trim();
    const id = env.CALLMIX_ID ?? '';
    const pw = env.CALLMIX_PW ?? '';
    const base = (env.CALLMIX_API_BASE ?? 'https://m.callmix.co.kr/cmxapi').replace(/\/+$/, '');
    const shopName = env.CALLMIX_SHOP_NAME ?? 'ARS인증';
    const timeout = Number(env.CALLMIX_TIMEOUT_MS ?? 5000);
    const guard = (env.CALLMIX_GUARD_RN ?? '').replace(/\D/g, '');
    return async ({ vn, rn, link }) => {
      const target = link ? rn : guard || rn;
      const linkYn = link || guard ? 'y' : 'n';
      const body = new URLSearchParams(mode === 'ID_PW' ? { id, pw } : {});
      for (const [k, v] of Object.entries({ vn, rn: target, linkYn, shopName, colorRing: '0', callMent: '0' })) body.append(k, v);
      const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' };
      if (mode === 'API_KEY') headers['X-API-KEY'] = apiKey;
      const r = await fetch(`${base}/vnMapping`, { method: 'POST', body, signal: AbortSignal.timeout(timeout), headers });
      const text = await r.text();
      if (!r.ok) return { resCd: `HTTP_${r.status}`, resMsg: text.slice(0, 200) };
      try {
        const j = JSON.parse(text) as { resCd?: unknown; resMsg?: unknown };
        return { resCd: String(j.resCd ?? ''), resMsg: String(j.resMsg ?? '') };
      } catch {
        return { resCd: 'BAD_RESPONSE', resMsg: text.slice(0, 200) };
      }
    };
  }

  get enabled() {
    return this.client !== null;
  }

  async set(vnId: number, vn: string, rn: string, link: boolean): Promise<CarrierResult> {
    const started = Date.now();
    let code = 'DISABLED';
    let message = 'CallMix credentials are not configured';
    if (this.client) {
      try {
        const r = await this.client({ vn, rn, link });
        code = r.resCd || 'EMPTY';
        message = r.resMsg;
      } catch (e) {
        code = (e as Error).name === 'TimeoutError' ? 'TIMEOUT' : 'ERROR';
        message = (e as Error).message;
      }
    }
    const res: CarrierResult = { ok: code === 'SUCCESS', code: code.slice(0, 40), message: (message ?? '').slice(0, 200), ms: Date.now() - started };
    await this.prisma.carrierCall
      .create({ data: { vnId, vn, action: link ? 'LINK' : 'UNLINK', ok: res.ok, resCd: res.code, resMsg: res.message, ms: res.ms } })
      .catch(() => undefined);
    if (!res.ok) this.log.warn(`${link ? 'link' : 'unlink'} ${vn} failed: ${res.code} ${res.message}`);
    return res;
  }
}
