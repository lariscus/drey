// The terminal e2e's colourful program (req-601b, concept §10): the sixteen
// ANSI colours as foreground and background, bold, dim, italic, underline,
// a 256-colour ramp and a truecolor bar -- what the fidelity shots compare
// with the boards' palette. Plain Node, no dependencies.
const ESC = '\x1b[';
const reset = `${ESC}0m`;
const names = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
const out = [];

out.push(`${ESC}1mANSI palette${reset}  ${ESC}2m(--term-ansi-0 … 15)${reset}`);
for (const bright of [false, true]) {
  let line = '';
  names.forEach((name, i) => {
    const code = (bright ? 90 : 30) + i;
    line += `${ESC}${code}m${(bright ? 'bright ' : '') + name}${reset}  `;
  });
  out.push(line);
}
let backgrounds = '';
for (let i = 0; i < 8; i++) {
  backgrounds += `${ESC}${40 + i}m  ${i}  ${reset}`;
}
out.push(backgrounds);
out.push(`${ESC}1mbold${reset} ${ESC}2mdim${reset} ${ESC}3mitalic${reset} ${ESC}4munderline${reset} ${ESC}7minverse${reset} ${ESC}9mstrike${reset}`);
let ramp = '';
for (let i = 16; i < 52; i++) {
  ramp += `${ESC}48;5;${i}m ${reset}`;
}
out.push(ramp);
let bar = '';
for (let i = 0; i < 36; i++) {
  const r = Math.round(40 + i * 6);
  bar += `${ESC}48;2;${r};${120};${200 - i * 4}m ${reset}`;
}
out.push(bar);
out.push('');
out.push(`${ESC}32m✓${reset} terminal ${ESC}2m›${reset} 12 passed ${ESC}2m(148 ms)${reset}`);
out.push(`${ESC}31m✗${reset} none failed`);
process.stdout.write(out.join('\r\n') + '\r\n');
