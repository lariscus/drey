/**
 * Draws the Mermaid diagrams of an answer apart from the app (`src/app/transcript/diagram-frame.ts` asks): this page is
 * sandboxed and its policy lets nothing load, so an address in a diagram is never called, whatever way it is written.
 * It answers with the drawing, or with why there is none; `remote`: the policy stopped an address meanwhile.
 */
/* global mermaid */
(() => {
  let stopped = false;
  document.addEventListener('securitypolicyviolation', ({ blockedURI }) => {
    // `eval` and `inline` name no address: a library trying one of them asks for nothing.
    stopped ||= blockedURI !== 'eval' && blockedURI !== 'inline';
  });

  /** One at a time: what the policy stopped belongs to the diagram that is being drawn. */
  let last = Promise.resolve();

  async function draw({ id, source, config }) {
    stopped = false;
    let answer;
    try {
      mermaid.initialize(config);
      const { svg } = await mermaid.render(`diagram-${id}`, source);
      answer = { svg };
    } catch (error) {
      answer = { error: error instanceof Error ? error.message : String(error) };
    }
    document.body.replaceChildren(); // a parse error leaves the measuring node behind
    await new Promise((done) => setTimeout(done)); // a stopped address is reported in a task of its own
    return { id, ...answer, remote: stopped };
  }

  window.addEventListener('message', (event) => {
    const port = event.source === window.parent ? event.ports[0] : undefined;
    if (port === undefined) {
      return;
    }
    port.onmessage = ({ data }) => (last = last.then(() => draw(data)).then((answer) => port.postMessage(answer)));
    port.postMessage({ ready: typeof mermaid === 'object' });
  });
})();
