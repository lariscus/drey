/**
 * The wire of the add-on *MCP for Blender* 2.0 (req-638; owner decision
 * 2026-11-29): one JSON object per request over a TCP socket,
 * `{"type": <command>, "params": {…}}`, answered by one JSON object
 * `{"status": "success", "result": …}` or `{"status": "error", "message": …}`.
 * There is no length prefix: a reply is complete when its bytes parse.
 * Pure — the socket lives in the main side's connector.
 */

/** The protocol this plugin was built and tested against (`get_addon_info.protocol_version`). */
export const TESTED_PROTOCOL = 16;
/** Older add-ons are refused (board open point 9). */
export const MIN_PROTOCOL = 16;

/** The add-on commands the plugin calls — nothing else (no telemetry, no paid or remote features). */
export const USED_COMMANDS = ['get_addon_info', 'get_scene_info', 'get_viewport_screenshot', 'execute_code'] as const;
export type AddonCommand = (typeof USED_COMMANDS)[number];

/**
 * The add-on registers its own settings on the scene (its port, telemetry, and the switches of its paid
 * and remote integrations). They are never listed and never set (owner ruling 2026-11-29).
 */
export const ADDON_PROPERTY_PREFIX = 'blendermcp_';

export function isAddonProperty(name: string): boolean {
  return name.startsWith(ADDON_PROPERTY_PREFIX);
}

export interface AddonRequest {
  readonly type: AddonCommand;
  readonly params: Readonly<Record<string, unknown>>;
}

export type AddonReply = { readonly ok: true; readonly result: unknown } | { readonly ok: false; readonly message: string };

export function encodeRequest(request: AddonRequest): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ type: request.type, params: request.params }));
}

/**
 * The reply in `bytes` once it is complete, else null (more bytes to come). A buffer that
 * parses but is not a reply object is an error reply, not a wait.
 */
export function decodeReply(bytes: Uint8Array): AddonReply | null {
  let parsed: unknown;
  try {
    // fatal: a multi-byte character split across two chunks is "more to come", not a broken reply.
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return { ok: false, message: 'The add-on sent something that is not a reply.' };
  }
  const record = parsed as Record<string, unknown>;
  if (record['status'] === 'success') {
    return { ok: true, result: record['result'] };
  }
  const message = typeof record['message'] === 'string' ? record['message'] : JSON.stringify(record);
  return { ok: false, message };
}

export interface AddonInfo {
  readonly name: string;
  readonly addonVersion: string;
  readonly protocol: number;
  readonly blenderVersion: string;
  readonly capabilities: readonly string[];
}

export function parseAddonInfo(result: unknown): AddonInfo | null {
  if (typeof result !== 'object' || result === null) {
    return null;
  }
  const r = result as Record<string, unknown>;
  const protocol = typeof r['protocol_version'] === 'number' ? r['protocol_version'] : NaN;
  if (!Number.isFinite(protocol)) {
    return null;
  }
  const version = Array.isArray(r['addon_version']) ? (r['addon_version'] as unknown[]).join('.') : String(r['addon_version'] ?? '');
  return {
    name: typeof r['name'] === 'string' ? r['name'] : 'MCP for Blender',
    addonVersion: version,
    protocol,
    blenderVersion: typeof r['blender_version'] === 'string' ? r['blender_version'].split(' ')[0] : '',
    capabilities: Array.isArray(r['capabilities']) ? (r['capabilities'] as unknown[]).filter((c): c is string => typeof c === 'string') : [],
  };
}

export type Compatibility = { readonly kind: 'tested' } | { readonly kind: 'untested'; readonly protocol: number } | { readonly kind: 'too-old'; readonly protocol: number } | { readonly kind: 'missing'; readonly commands: readonly string[] };

/** Board open point 9: older is refused, newer is tried with a notice, a missing command is refused. */
export function compatibilityOf(info: AddonInfo): Compatibility {
  if (info.protocol < MIN_PROTOCOL) {
    return { kind: 'too-old', protocol: info.protocol };
  }
  const missing = USED_COMMANDS.filter((command) => !info.capabilities.includes(command));
  if (info.capabilities.length > 0 && missing.length > 0) {
    return { kind: 'missing', commands: missing };
  }
  return info.protocol === TESTED_PROTOCOL ? { kind: 'tested' } : { kind: 'untested', protocol: info.protocol };
}

/**
 * `execute_code`'s failure message carries a JSON object (type, message, traceback) as text;
 * the model and the owner read the last traceback lines, not the escaped blob.
 */
export function readableExecError(message: string): string {
  try {
    const parsed = JSON.parse(message) as { exception_type?: string; message?: string; traceback?: string };
    const tail = (parsed.traceback ?? '').trim().split('\n').slice(-4).join('\n');
    return `${parsed.exception_type ?? 'Error'}: ${parsed.message ?? ''}${tail !== '' ? `\n${tail}` : ''}`;
  } catch {
    return message;
  }
}
