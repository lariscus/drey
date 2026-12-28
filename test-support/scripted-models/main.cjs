// A plugin that brings models for Pia (ADR-0211), for the specs: each line `call <tool> <arguments>` of the user's last
// message is called on the server of the answer, one after the other; then the model tells what it heard.
const call = async ({ url, key, callTimeoutMs }, name, args, signal) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(Math.min(callTimeoutMs, 2 ** 31 - 1))]),
  });
  const answers = (await response.text()).split('\n').filter((line) => line.startsWith('data: ')).map((line) => JSON.parse(line.slice(6)));
  return answers.find(({ id }) => id === 1).result.content.map((part) => part.text ?? `[${part.mimeType}]`).join('\n');
};

const can = { tools: true, pictures: true, pdfs: true, efforts: ['low', 'high'] };
module.exports = {
  activate(ctx) {
    ctx.models.register({
      id: 'scripted',
      name: 'Script',
      leavesComputer: true,
      models: () => [
        { id: 'reader', name: 'Reader 1', account: 'Test account', contextTokens: 100_000, ...can },
        { id: 'talker', name: 'Talker 1', account: 'Test account', ...can, tools: 'it only talks', pdfs: 'it takes pictures only', efforts: 'Talker 1 has no levels.' },
        { id: 'away', name: 'Reader 2', ...can, unavailable: 'Not signed in.' },
      ],
      async *answer({ prompt, attachments, tools, signal }) {
        const heard = attachments.map(({ mediaType }) => `[${mediaType}]`);
        for (const line of prompt.slice(prompt.lastIndexOf('User: ')).matchAll(/^(?:User: )?call (\S+) (.*)$/gm)) {
          heard.push(await call(tools, line[1], JSON.parse(line[2]), signal));
        }
        yield { kind: 'step' };
        yield { kind: 'text', text: heard.length === 0 ? 'Hello from the script.' : `I heard: ${heard.join(' | ')}` };
        yield { kind: 'usage', usage: { inputTokens: 10, outputTokens: 5 } };
        yield { kind: 'end' };
      },
    });
  },
};
