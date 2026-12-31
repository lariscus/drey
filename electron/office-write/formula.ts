/**
 * A formula a model wrote, checked and spelled as the file wants it. Refused is what would send something out or start
 * a program when Excel calculates, and what Excel would not open: it calls the whole file damaged then.
 */

/** They fetch an address, or ask another program: a cell could leave the computer with it. */
const REACHES_OUT = /^(?:WEBSERVICE|IMAGE|RTD|CALL|REGISTER(?:\.ID)?|EXEC|EVALUATE|SQL\.REQUEST|CUBE\w+|STOCKHISTORY|TRANSLATE|DETECTLANGUAGE|COPILOT|PY)$/;
/** Their answer fills several cells, which a file has to describe in a way of its own. */
const FILLS = /^(?:FILTER|SORT|SORTBY|UNIQUE|SEQUENCE|RANDARRAY|TEXTSPLIT|VSTACK|HSTACK|TOCOL|TOROW|WRAPROWS|WRAPCOLS|TAKE|DROP|EXPAND|CHOOSECOLS|CHOOSEROWS|GROUPBY|PIVOTBY|LET|LAMBDA|MAP|REDUCE|SCAN|BYROW|BYCOL|MAKEARRAY)$/;
/** Functions younger than the format carry a prefix in the file; Excel shows them without it. */
const YOUNGER =
  /^(?:IFS|SWITCH|MAXIFS|MINIFS|CONCAT|TEXTJOIN|XLOOKUP|XMATCH|DAYS|ISFORMULA|FORMULATEXT|SHEETS?|NUMBERVALUE|RRI|PDURATION|UNICHAR|UNICODE|IFNA|XOR|BASE|DECIMAL|AGGREGATE|ARABIC|BITAND|BITOR|BITXOR|BITLSHIFT|BITRSHIFT|COMBINA|PERMUTATIONA|ISOWEEKNUM|TEXTBEFORE|TEXTAFTER|VALUETOTEXT|ARRAYTOTEXT|SEC|CSC|COT|ACOT|SKEW\.P|GAUSS|PHI|GAMMA|ENCODEURL)$/;
const DOTTED_BUT_OLD = /^(?:ERROR\.TYPE|NETWORKDAYS\.INTL|WORKDAY\.INTL|ISO\.CEILING|ECMA\.CEILING)$/;

const LONGEST = 8192;
const PIECE = /"(?:[^"]|"")*"|'(?:[^']|'')*'|[^"']+|["']/g;
const CALLED = /(?<![\w.])([a-z_][\w.]*)(?=\s*\()/gi;

/** `sheets`: the names a formula may name, in lower case. A string is the formula without its `=`; `mistake` says what to change. */
export function checkedFormula(text: string, sheets: ReadonlySet<string>): string | { readonly mistake: string } {
  const formula = text.replace(/^=\s*/, '').trim();
  const pieces = formula.match(PIECE) ?? [];
  const bare = pieces.map((piece) => (piece.startsWith('"') && piece.length > 1 ? '""' : piece.startsWith("'") && piece.length > 1 ? 'q' : piece)).join('');
  const mistake = shapeMistake(formula, bare) ?? callMistake(bare) ?? sheetMistake(pieces, sheets);
  return mistake === null ? pieces.map((piece) => (/^["']/.test(piece) ? piece : piece.replace(CALLED, spelled))).join('') : { mistake };
}

function spelled(name: string): string {
  const plain = plainName(name);
  return YOUNGER.test(plain) || (plain.includes('.') && !DOTTED_BUT_OLD.test(plain)) ? `_xlfn.${plain}` : plain;
}

const plainName = (name: string): string => name.toUpperCase().replace(/^(?:_XLFN\.|_XLWS\.|_XLUDF\.)+/, '');

function shapeMistake(formula: string, bare: string): string | null {
  if (formula.length > LONGEST) {
    return `it is longer than ${LONGEST} characters`;
  }
  if (/["']/.test(bare.replace(/""/g, ''))) {
    return 'a quotation mark is not closed';
  }
  if (/[[\]|]/.test(bare)) {
    return 'it reaches into another file or program, which a file Drey makes does not';
  }
  if (bare.replace(/\{[^{}]*\}/g, '').includes(';')) {
    return 'the arguments are separated by commas, not by ";"';
  }
  let open = 0;
  for (const sign of bare) {
    open += sign === '(' ? 1 : sign === ')' ? -1 : 0;
    if (open < 0) {
      break;
    }
  }
  if (open !== 0) {
    return 'its parentheses do not match';
  }
  return bare === '' || /[-+*/^&=<>,:(!]$/.test(bare) || /[-+*/^&=<>,(]\s*[*/^&=)]/.test(bare.replace(/<>|<=|>=/g, '<').replace(/\(\s*\)/g, '')) || /[{}]/.test(bare.replace(/\{[^{}]*\}/g, '')) ? 'it is not complete' : null;
}

function callMistake(bare: string): string | null {
  const called = [...bare.matchAll(CALLED)].map(([, name]) => plainName(name!));
  const out = called.find((name) => REACHES_OUT.test(name));
  if (out !== undefined) {
    return `${out} reaches out of the file, which a file Drey makes does not`;
  }
  const fills = called.find((name) => FILLS.test(name));
  return fills === undefined ? null : `${fills} is not possible in a file Drey makes. Write one formula per cell, or pass the values`;
}

/** Each sheet a formula names must be one of the new file. */
function sheetMistake(pieces: readonly string[], sheets: ReadonlySet<string>): string | null {
  const named = pieces.flatMap((piece, at) => {
    const quoted = piece.startsWith("'") && pieces[at + 1]?.startsWith('!') === true ? [piece.slice(1, -1).replace(/''/g, "'")] : [];
    return [...quoted, ...(/^["']/.test(piece) ? [] : [...piece.matchAll(/([^\s!(),:;+\-*/^&=<>{}]+)!/g)].map(([, name]) => name!).filter((name) => name !== '#REF'))];
  });
  const unknown = named.find((name) => !sheets.has(name.toLowerCase()));
  return unknown === undefined ? null : `there is no sheet "${unknown}" in this file. A name with a space stands in single quotes: 'My sheet'!A1`;
}
