/** Why a page did not load in a tab, for the model (English prompt text; the tab says it to the owner in its own words). */
const WORDS: Readonly<Record<string, string>> = {
  local: 'the address is of this computer or its network, which the Assistant does not reach.',
  blocked: 'this site is closed.',
  list: "the owner's list of blocked sites cannot be used, so no page is read.",
  gate: "Drey's check of addresses for these tabs did not run, so nothing was loaded.",
  proxy: "the proxy of the owner's network did not lead to this site.",
  'proxy-login': "the proxy of the owner's network asks for a login that Drey cannot give.",
  'windows-login': "the site asks for the owner's Windows account, which these tabs do not sign in with. He can open it in a tab of his own.",
  late: 'the site did not answer within 30 seconds.',
  'no-page': 'the address shows no page: its answer was empty, a download, or for another program.',
  gone: 'the page crashed.',
};

export function failureWords(reason: string): string {
  return WORDS[reason] ?? (/^ERR_[A-Z0-9_]+$/.test(reason) ? `the browser says ${reason}.` : 'the page could not be read.');
}
