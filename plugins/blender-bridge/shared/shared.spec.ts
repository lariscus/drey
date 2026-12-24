import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ApprovalPolicy, scriptSubject } from './approvals';
import { compatibilityOf, decodeReply, encodeRequest, isAddonProperty, parseAddonInfo, readableExecError } from './protocol';
import { DEFAULT_PROJECT, parseProjectFile, projectFileFrom } from './project-file';
import { parseHead } from './project-head';
import { propRows } from './props-view';
import { RESULT_MARK, propSetProgram, propsGetProgram, readResult } from './python';
import { normalizeBridgeSettings } from './settings';
import { toolSummary } from './thread';
import { coerceValue, parseResolution } from './tools';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

describe('the MCP for Blender wire', () => {
  it('encodes a request and waits for a whole reply, even when a character is split', () => {
    expect(new TextDecoder().decode(encodeRequest({ type: 'execute_code', params: { code: 'x' } }))).toBe('{"type":"execute_code","params":{"code":"x"}}');
    expect(decodeReply(enc('{"status":"succ'))).toBeNull();
    const reply = enc('{"status":"success","result":{"name":"Höhe"}}');
    const cut = reply.indexOf(0xc3) + 1;
    expect(decodeReply(reply.subarray(0, cut))).toBeNull();
    expect(decodeReply(reply)).toEqual({ ok: true, result: { name: 'Höhe' } });
    expect(decodeReply(enc('{"status":"error","message":"boom"}'))).toEqual({ ok: false, message: 'boom' });
  });

  it('reads the handshake and judges the protocol (board open point 9)', () => {
    const caps = ['get_addon_info', 'get_scene_info', 'get_viewport_screenshot', 'execute_code'];
    const info = parseAddonInfo({ name: 'MCP for Blender', addon_version: [2, 0], protocol_version: 16, blender_version: '5.3.0 Release', capabilities: caps });
    expect(info).toMatchObject({ addonVersion: '2.0', protocol: 16, blenderVersion: '5.3.0' });
    expect(compatibilityOf(info!)).toEqual({ kind: 'tested' });
    expect(compatibilityOf({ ...info!, protocol: 17 })).toEqual({ kind: 'untested', protocol: 17 });
    expect(compatibilityOf({ ...info!, protocol: 12 })).toEqual({ kind: 'too-old', protocol: 12 });
    expect(compatibilityOf({ ...info!, capabilities: ['get_addon_info'] })).toMatchObject({ kind: 'missing' });
    expect(parseAddonInfo({ name: 'x' })).toBeNull();
  });

  it('turns execute_code failures into the readable tail of the traceback', () => {
    const blob = JSON.stringify({ exception_type: 'KeyError', message: "'Fill'", traceback: 'Traceback\n  File "<string>", line 3\nKeyError: \'Fill\'' });
    expect(readableExecError(blob)).toContain("KeyError: 'Fill'");
    expect(readableExecError('plain')).toBe('plain');
  });
});

describe('the project file', () => {
  const file = [
    '---',
    'blend: living-room.blend',
    'scene: "E – New layout"',
    'scripts: "build_*.py"',
    'persist: scripts',
    'props:',
    '  daylight_on: { type: bool, label: Daylight }',
    '  sofa_model: { type: enum, label: Sofa, values: [corner, straight] }',
    'proof: { camera: Cam_Living, res: 1920x1080, out: proof/ }',
    'port: 9877',
    '---',
    'Blender 5.3, EEVEE. Room in metres: x 0–4.68.',
  ].join('\n');

  it('reads every field of the brief', () => {
    const p = parseProjectFile(file);
    expect(p).toMatchObject({ blend: 'living-room.blend', scene: 'E – New layout', scripts: 'build_*.py', persist: 'scripts', port: 9877, body: 'Blender 5.3, EEVEE. Room in metres: x 0–4.68.' });
    expect(p.proof).toEqual({ camera: 'Cam_Living', width: 1920, height: 1080, out: 'proof/' });
    expect(p.props).toEqual([
      { name: 'daylight_on', type: 'bool', label: 'Daylight', description: null, values: [] },
      { name: 'sofa_model', type: 'enum', label: 'Sofa', description: null, values: ['corner', 'straight'] },
    ]);
  });

  it('falls back to defaults without a head, and writes a file it can read back', () => {
    expect(parseProjectFile('just notes')).toEqual({ ...DEFAULT_PROJECT, body: 'just notes' });
    const written = projectFileFrom('my room.blend', 'Scene', [{ name: 'daylight_on', type: 'bool' }]);
    const back = parseProjectFile(written);
    expect(back).toMatchObject({ blend: 'my room.blend', scene: 'Scene', persist: 'scripts' });
    expect(back.props[0]).toMatchObject({ name: 'daylight_on', type: 'bool' });
    // A comment ends a value of any form, and a # inside quotes is no comment.
    const commented = parseProjectFile('---\nscene: "Room #2" # the big one\nport: 9877 # second Blender\nproof: { camera: Cam } # north\nprops: # switches\n  lamp: { type: bool }\n---\n');
    expect(commented).toMatchObject({ scene: 'Room #2', port: 9877, proof: { camera: 'Cam' }, props: [{ name: 'lamp', type: 'bool' }] });
    expect(parseHead('a: [1, "b, c"]\n# x\nb: ~')).toEqual({ a: [1, 'b, c'], b: null });
  });
});

describe('the forms both readers of the project file take (specs/blender-project-cases.json)', () => {
  const cases = JSON.parse(readFileSync(path.join(__dirname, '..', '..', '..', 'specs', 'blender-project-cases.json'), 'utf8')) as { name: string; head: string[]; reads?: Record<string, string | null>; refused?: string }[];
  it.each(cases)('$name', ({ head, reads, refused }) => {
    const file = parseProjectFile(['---', ...head, '---', ''].join('\n'));
    const read = { scene: file.scene, camera: file.proof.camera, res: `${file.proof.width}x${file.proof.height}` };
    if (refused === undefined) {
      expect(read).toMatchObject(reads!);
    } else {
      expect(read).toMatchObject(refused === 'scene' ? { scene: null } : { camera: null, res: '1920x1080' });
    }
  });

  it.each(['Room "A"', 'tab\there', 'a\\', '#1', 'null', 'true', '007', '-x', ' spaced ', "Anna's", 'a: b', '{x}'])('reads back the name %j it writes', (name) => {
    const back = parseProjectFile(projectFileFrom(name, name, [{ name, type: 'bool' }]));
    expect([back.blend, back.scene, back.props.map((prop) => prop.name)]).toEqual([name, name, [name]]);
  });
});

describe('the Python programs', () => {
  it('carry arguments as JSON, never as code', () => {
    const code = propSetProgram('S', 'x"); import os; os.system("calc', true);
    expect(code).toContain('json.loads(');
    expect(code).not.toMatch(/^import os/m);
    expect(code.split('\n')[1]).toBe(`ARGS = json.loads(${JSON.stringify(JSON.stringify({ scene: 'S', name: 'x"); import os; os.system("calc', value: true }))})`);
  });

  it('skip and refuse the add-on\x27s own settings', () => {
    expect(propsGetProgram(null)).toContain("startswith(\"blendermcp_\")");
    expect(propSetProgram(null, 'blendermcp_use_tripo', true)).toContain('PermissionError');
    expect(isAddonProperty('blendermcp_use_meshy')).toBe(true);
    expect(isAddonProperty('daylight_on')).toBe(false);
  });

  it('read the last result line back', () => {
    expect(readResult(`noise\n${RESULT_MARK}{"a":1}\n`)).toEqual({ a: 1 });
    expect(readResult('nothing')).toBeNull();
  });
});

describe('tools, approvals, settings and rows', () => {
  it('coerces set_prop values by the property type', () => {
    expect(coerceValue('bool', 'off')).toEqual({ ok: true, value: false });
    expect(coerceValue('int', '4')).toEqual({ ok: true, value: 4 });
    expect(coerceValue('float', 'x')).toMatchObject({ ok: false });
    expect(coerceValue('enum', 'round', ['corner'])).toMatchObject({ ok: false });
    expect(parseResolution('1280 x 720')).toEqual({ width: 1280, height: 720 });
    expect(toolSummary('blender_set_prop', '{"name":"daylight_on","value":"false"}')).toBe('daylight_on = false');
    expect(toolSummary('blender_execute', '{"code":"a\\nb"}')).toBe('2 lines');
  });

  it('asks for execute every time until Always allow, for a script once, both per connection', () => {
    const policy = new ApprovalPolicy();
    const a = 'localhost:9876#a';
    expect(policy.needsAsk(a, 'execute', '')).toBe(true);
    expect(policy.record(a, 'execute', '', 'once')).toBe(true);
    expect(policy.needsAsk(a, 'execute', '')).toBe(true);
    expect(policy.record(a, 'execute', '', 'deny')).toBe(false);
    policy.record(a, 'execute', '', 'always');
    policy.record(a, 'script', 'build.py', 'once');
    expect(policy.needsAsk(a, 'execute', '')).toBe(false);
    expect(policy.needsAsk(a, 'script', 'build.py')).toBe(false);
    expect(policy.needsAsk('localhost:9876#b', 'execute', '')).toBe(true);
    expect(policy.needsAsk('localhost:9876#b', 'script', 'build.py')).toBe(true);
    // Back on the first one: what it was allowed is gone too.
    expect(policy.needsAsk(a, 'execute', '')).toBe(true);
  });

  it('forgets every allowance when Blender was gone, and keeps none given for another connection', () => {
    const policy = new ApprovalPolicy();
    policy.needsAsk('a', 'execute', '');
    policy.record('a', 'execute', '', 'always');
    policy.forget();
    expect(policy.needsAsk('a', 'execute', '')).toBe(true);
    // The question was put for `a`; while it was open, `b` took over.
    policy.needsAsk('b', 'execute', '');
    expect(policy.record('a', 'execute', '', 'always')).toBe(true);
    expect(policy.needsAsk('b', 'execute', '')).toBe(true);
  });

  it('names a script by its vault, path and content', () => {
    const subjects = [scriptSubject('v1', 'a.py', 'x'), scriptSubject('v2', 'a.py', 'x'), scriptSubject('v1', 'b.py', 'x'), scriptSubject('v1', 'a.py', 'y')];
    expect(new Set(subjects).size).toBe(4);
  });

  it('asks a bound conversation every time, past Always allow and an allowed script, and keeps none of its answers (ADR-0141 rule 3)', () => {
    const policy = new ApprovalPolicy();
    policy.needsAsk('a', 'execute', '');
    policy.record('a', 'execute', '', 'always');
    policy.record('a', 'script', 'build.py', 'once');
    expect(policy.needsAsk('a', 'execute', '', true)).toBe(true);
    expect(policy.needsAsk('a', 'script', 'build.py', true)).toBe(true);
    const fresh = new ApprovalPolicy();
    fresh.needsAsk('a', 'execute', '', true);
    expect(fresh.record('a', 'execute', '', 'always', true)).toBe(true);
    expect(fresh.record('a', 'script', 'other.py', 'once', true)).toBe(true);
    expect(fresh.needsAsk('a', 'execute', '')).toBe(true);
    expect(fresh.needsAsk('a', 'script', 'other.py')).toBe(true);
  });

  it('normalizes settings', () => {
    expect(normalizeBridgeSettings({ host: 'bad host!', port: 70000, liveSeconds: 7 })).toEqual({ host: 'localhost', port: 9876, blender: '', liveSeconds: 5 });
  });

  it('lists the project file props first, the rest under Other', () => {
    const reported = [
      { name: 'Ceiling_height', type: 'float' as const, label: 'Ceiling_height', description: '', value: 2.555 },
      { name: 'daylight_on', type: 'bool' as const, label: 'daylight_on', description: '', value: true },
    ];
    const rows = propRows(reported, parseProjectFile('---\nprops:\n  daylight_on: { type: bool, label: Daylight }\n  missing: { type: bool }\n---\n').props);
    expect(rows.map((r) => [r.label, r.group])).toEqual([
      ['Daylight', 'project'],
      ['Ceiling_height', 'other'],
    ]);
    expect(propRows(reported, []).every((r) => r.group === 'project')).toBe(true);
  });
});
