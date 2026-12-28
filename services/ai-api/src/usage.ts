import type { TranslationLine } from "@hindipdfeditor/translation-contract";

import type { Env } from "./env";
import type { UsageLimit } from "./quota";
import { hmac, toBase64Url } from "./session";

/** Units (characters) charged for one page image sent to AI OCR. */
export const OCR_UNITS = 10_000;
/** About 50 dense pages with context and AI OCR: the most the page limit allows one user. */
const ACTOR_UNITS_PER_DAY = 1_200_000;
/** Mobile carriers share one address between many people, so this is ten users' worth. */
const NETWORK_UNITS_PER_DAY = 12_000_000;
const DEFAULT_GLOBAL_UNITS_PER_DAY = 60_000_000;

/** Characters a translation request sends to the model, context included. */
export function translationUnits(lines: readonly TranslationLine[]): number {
  return lines.reduce(
    (total, line) =>
      total +
      line.text.length +
      (line.block?.length ?? 0) +
      (line.contextBefore?.length ?? 0) +
      (line.contextAfter?.length ?? 0),
    0,
  );
}

/** The IPv4 address, or the /64 network of an IPv6 address: one subscriber holds a whole /64. */
export function networkKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const left = head.split(":").filter(Boolean);
  const right = (tail ?? "").split(":").filter(Boolean);
  const zeros =
    tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(zeros).fill("0"), ...right]
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/u, ""))
    .join(":");
}

/** The caps one call counts against. The network is stored only as a keyed hash that changes daily. */
export async function usageLimits(
  request: Request,
  env: Env,
  actorId: string,
  usageDay: string,
): Promise<UsageLimit[]> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const network = toBase64Url(
    await hmac(
      `network.${usageDay}.${networkKey(ip)}`,
      env.SESSION_SIGNING_SECRET,
    ),
  );
  return [
    { scope: `actor:${actorId}`, maxUnits: ACTOR_UNITS_PER_DAY },
    { scope: `network:${network}`, maxUnits: NETWORK_UNITS_PER_DAY },
    {
      scope: "global",
      maxUnits:
        Number(env.AI_DAILY_UNITS_GLOBAL) || DEFAULT_GLOBAL_UNITS_PER_DAY,
    },
  ];
}
