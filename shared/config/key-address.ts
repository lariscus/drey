/**
 * An API key of a model provider belongs to the address it was entered for. `llm.apiKeys` therefore names each key by
 * provider and address in one text, `openrouter https://openrouter.ai/api/v1`; a name without an address is one an
 * older Drey wrote. The map stays flat, so sealing, saving and an older Drey treat every entry alike.
 */
import { LM_STUDIO_DEFAULT_BASE_URL, PROVIDER_PRESETS, PROVIDER_PRESET_IDS, type LlmProviderId, type LlmProviderPreset, type ProviderKeys } from './providers';

/**
 * The address in the one spelling a key is stored under: host in lower case, no default port, no slash at the end. The
 * path stays, and so does http or https. A name and password in the address are left out, for no request goes to such
 * an address. Text that is no web address is taken as it stands, and none is the default one, as when it is saved.
 */
export function keyAddress(baseUrl: string): string {
  const typed = (baseUrl.trim() || LM_STUDIO_DEFAULT_BASE_URL).replace(/\/+$/, '');
  try {
    const url = new URL(typed);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      url.username = '';
      url.password = '';
      return url.href.replace(/\/+$/, '');
    }
  } catch {
    // no web address
  }
  return typed;
}

/** Whether both are one address: a key for the one goes to the other, and so does the owner's trust in it. */
export const sameAddress = (a: string, b: string): boolean => keyAddress(a) === keyAddress(b);

/** In place of the address of a key whose address nobody knows. No request goes to it, so the key is sent nowhere. */
export const UNKNOWN_ADDRESS = '?';

/** The name a key is stored under. */
export const keyName = (provider: string, baseUrl: string): string => `${provider} ${keyAddress(baseUrl)}`;

/** The two halves of a name; the address is null in a name of an older Drey. */
export function keyNameParts(name: string): { readonly provider: string; readonly address: string | null } {
  const gap = name.indexOf(' ');
  return gap < 0 ? { provider: name, address: null } : { provider: name.slice(0, gap), address: name.slice(gap + 1) };
}

const presetOf = (provider: string): LlmProviderPreset | undefined => PROVIDER_PRESETS[provider as LlmProviderId];

/**
 * The keys an older Drey stored without an address, each under the address it is used with now: the selected
 * provider's under the configured one, another provider's under its usual one. An OpenAI-compatible server has no usual
 * one, so its key gets none ({@link UNKNOWN_ADDRESS}) and waits for the owner. Such a key is newer than one already
 * stored for that address. Beside a command-line program, which has no key, the address tells
 * the provider. A provider this Drey does not know keeps its entry unless it is the selected one.
 */
export function withKeyAddresses(keys: Readonly<ProviderKeys>, selected: string, baseUrl: string): ProviderKeys {
  const out: ProviderKeys = {};
  const unaddressed: [string, string][] = [];
  for (const [name, key] of Object.entries(keys)) {
    if (keyNameParts(name).address === null) {
      unaddressed.push([name, key]);
    } else {
      out[name] = key;
    }
  }
  for (const [provider, key] of unaddressed) {
    const preset = presetOf(provider);
    if (preset?.fieldGroup === 'cli') {
      out[keyName(provider === selected ? providerAt(baseUrl) : provider, baseUrl)] ??= key;
    } else if (provider === selected) {
      out[keyName(provider, baseUrl)] = key;
    } else {
      const usual = provider === 'openai-compat' ? UNKNOWN_ADDRESS : (preset?.defaultBaseUrl ?? null);
      out[usual === null ? provider : keyName(provider, usual)] = key;
    }
  }
  return out;
}

/** The provider whose own address this is, else the one for an address typed by hand. */
function providerAt(baseUrl: string): LlmProviderId {
  const address = keyAddress(baseUrl);
  const own = PROVIDER_PRESET_IDS.find((id) => {
    const usual = PROVIDER_PRESETS[id].defaultBaseUrl;
    return usual !== null && keyAddress(usual) === address;
  });
  return own ?? 'openai-compat';
}

/** The address a logged request went to, without the part its dialect appends. */
export function requestAddress(provider: string, url: string): string {
  return url.replace(presetOf(provider)?.client === 'anthropic-messages' ? /\/v1\/(messages|models)$/ : /\/(chat\/completions|models)$/, '');
}
