import type { ChosenStep } from '../../shared/functions/choice';
import type { Block, Connection, Place, Proof, WayStep, Why } from '../../shared/functions/function-picture';
import type { Connections } from './connections';

type Found = Pick<WayStep, 'proof' | 'why' | 'other' | 'connection' | 'at'>;

const found = (proof: Proof, at: Place | null, connection: string | null, why: Why | null = null, other = ''): Found => ({ proof, why, other, connection, at: at === null ? null : { file: at.file, line: at.line } });
const open = (why: Why, other = ''): Found => found('open', null, null, why, other);

/** What a picture knows of the code when its steps are looked up. */
export interface KnownCode {
  readonly blocks: readonly Block[];
  readonly connections: readonly Connection[];
  readonly lookUp: Pick<Connections, 'handedOn' | 'sidesOf'>;
  /** The line of a member, hidden ones included; null = the component has none of this name. */
  memberAt(block: string, member: string): Place | null;
}

/** Looks up a step a person wrote. One that is not there keeps its text and says what is missing. */
export function proveStep(step: ChosenStep, code: KnownCode): WayStep {
  const standing = (name: string): string | undefined => code.blocks.find((block) => block.name === name)?.standing;
  const absent = [step.from, ...(step.to === null ? [] : [step.to])].find((name) => ['missing', 'several'].includes(standing(name) ?? 'missing'));
  if (absent !== undefined) {
    return { ...step, ...open('no_component', absent) };
  }
  if (step.to === null) {
    const at = code.memberAt(step.from, step.member);
    return { ...step, ...(at === null ? open('no_member', step.member) : found('proven', at, null)) };
  }
  return { ...step, ...proveCall({ ...step, to: step.to }, code) };
}

function proveCall({ from, to, member, name }: ChosenStep & { readonly to: string }, { connections, lookUp, memberAt }: KnownCode): Found {
  const here = connections
    .filter((one) => one.from === from && one.to === to && (one.label === name || one.member === name))
    .flatMap(({ id, calls }) => calls.map((call) => ({ id, call })))
    .sort((a, b) => a.call.oneOf - b.call.oneOf);
  const exact = here.find(({ call }) => call.member === member);
  if (exact !== undefined) {
    const { id, call } = exact;
    return call.oneOf === 1 ? found('proven', call.at, id) : found('partly', call.at, id, 'one_of', String(call.oneOf));
  }
  const [near] = here;
  if (near !== undefined) {
    return found('partly', near.call.at, near.id, 'other_member', near.call.member);
  }
  const sides = lookUp.sidesOf(name);
  const asked = sides?.asks.find((side) => side.name === from);
  const answered = sides?.answers.find((side) => side.name === to);
  if (asked !== undefined) {
    return found('partly', asked.at, null, 'asks_only', [...new Set(sides!.answers.map((side) => side.name))].join(', '));
  }
  if (answered !== undefined) {
    return found('partly', answered.at, null, 'answers_only');
  }
  const handed = lookUp.handedOn(from, to, name);
  if (handed !== undefined) {
    return found('partly', handed, null, 'handed_on');
  }
  return memberAt(from, member) === null ? open('no_member', `${from}.${member}`) : open('no_call', name);
}
