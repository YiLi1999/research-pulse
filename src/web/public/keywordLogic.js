// Shared by the editor, browser ranking bundle and Node scorer. Parse
// operators before lowercasing: old saved phrases were always lowercase.
export const MAX_RULE_LENGTH = 300;
export function normalizeKeyword(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[‐‑‒–—−]/g, '-').replace(/\s+/g, ' ').trim();
}

const operators = new Map([['与', 'AND'], ['或', 'OR'], ['非', 'NOT']]);
const precedence = { OR: 1, AND: 2, NOT: 3, term: 4 };
const messages = {
  invalid: '关键词块不能为空。',
  limit: '每个关键词块最多 300 个字符。',
  syntax: '请检查关键词块中的运算符、引号和括号。',
  negative: '每个关键词块至少需要一个肯定条件。'
};
function fail(code = 'syntax') {
  throw Object.assign(new Error(messages[code]), { code, statusCode: 400 });
}

function term(value) {
  const text = normalizeKeyword(value);
  if (!text) fail();
  return { type: 'term', text };
}

function tokenize(input) {
  // Quoted phrases are opaque. Unquoted words between two operators form
  // one phrase, so multiword terms such as machine learning need no quotes.
  const special = /"(?:[^"\\]|\\.)*"|["()]|(?<![^\s()"])(?:AND|OR|NOT|与|或|非)(?![^\s()"])/gu;
  const tokens = [];
  let offset = 0;
  for (const match of input.matchAll(special)) {
    const before = input.slice(offset, match.index).trim();
    if (before) tokens.push(term(before));
    const token = match[0];
    if (token === '"') fail();
    if (token.startsWith('"')) tokens.push(term(token.slice(1, -1).replace(/\\(["\\])/g, '$1')));
    else tokens.push({ type: operators.get(token) || token });
    offset = match.index + token.length;
  }
  if (offset < input.length) tokens.push(term(input.slice(offset)));
  return tokens;
}

function parseRule(raw) {
  const input = raw.normalize('NFKC').replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
  if (!input || /[\u0000-\u001f]/.test(input)) fail('invalid');
  if (input.length > MAX_RULE_LENGTH) fail('limit');
  const tokens = tokenize(input);
  // Legacy literal names include C++, (magic) and SU(2).
  if (!input.includes('"') && !tokens.some(t => ['AND', 'OR', 'NOT'].includes(t.type))) {
    let depth = 0;
    for (const { type } of tokens) {
      if (type === '(') depth++;
      if (type === ')' && --depth < 0) fail();
    }
    if (depth || /\(\s*\)/.test(input)) fail();
    return term(input);
  }
  let index = 0;
  const at = type => tokens[index]?.type === type;
  function take(type) {
    if (!at(type)) return false;
    index++;
    return true;
  }
  function unary() {
    if (take('NOT')) return { type: 'NOT', child: unary() };
    if (take('(')) {
      const expression = or();
      if (!take(')')) fail();
      return expression;
    }
    if (!at('term')) fail();
    return tokens[index++];
  }
  function and() {
    let node = unary();
    // "A NOT B" is shorthand for "A AND NOT B".
    while (take('AND') || at('NOT')) node = { type: 'AND', left: node, right: unary() };
    return node;
  }
  function or() {
    let node = and();
    while (take('OR')) node = { type: 'OR', left: node, right: and() };
    return node;
  }
  const tree = or();
  if (index !== tokens.length) fail();
  return tree;
}

function format(node, parent = 0) {
  const { type } = node;
  if (type === 'term') {
    // Protect literal grouping symbols and operators on the next load.
    return /[()"]|(?<![^\s()])(?:与|或|非)(?![^\s()])/.test(node.text)
      ? JSON.stringify(node.text) : node.text;
  }
  const level = precedence[type];
  const text = type === 'NOT' ? 'NOT ' + format(node.child, level)
    : format(node.left, level) + ' ' + type + ' ' + format(node.right, level);
  return level < parent ? '(' + text + ')' : text;
}

function hasPositiveTerm(node, inverted = false) {
  if (node.type === 'term') return !inverted;
  if (node.type === 'NOT') return hasPositiveTerm(node.child, !inverted);
  return hasPositiveTerm(node.left, inverted) || hasPositiveTerm(node.right, inverted);
}

export function normalizeRule(raw) {
  const tree = parseRule(raw);
  if (!hasPositiveTerm(tree)) fail('negative');
  const key = format(tree);
  if (key.length > MAX_RULE_LENGTH) fail('limit');
  return key;
}

// -1 = condition failed, 0 = passed by exclusion alone. Two bits record
// positive evidence in the title (2) and abstract (1). Only satisfied
// branches supply evidence. Two synonyms in one field still set just one bit.
function compile(node, inverted = false) {
  if (node.type === 'NOT') return compile(node.child, !inverted);
  if (node.type === 'term') {
    const escaped = node.text.replace(/[.*+?^\u0024{}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp('(?<![\\p{L}\\p{N}_])' + escaped + '(?![\\p{L}\\p{N}_])', 'u');
    if (inverted) return (title, abstract) => pattern.test(title) || pattern.test(abstract) ? -1 : 0;
    return (title, abstract) => ((pattern.test(title) ? 2 : 0) | (pattern.test(abstract) ? 1 : 0)) || -1;
  }
  const left = compile(node.left, inverted), right = compile(node.right, inverted);
  // De Morgan's laws handle NOT applied to a parenthesized expression.
  if ((node.type === 'AND') !== inverted) {
    return (title, abstract) => {
      const a = left(title, abstract);
      if (a < 0) return -1;
      const b = right(title, abstract);
      return b < 0 ? -1 : a | b;
    };
  }
  return (title, abstract) => {
    const a = left(title, abstract), b = right(title, abstract);
    return a < 0 ? b : b < 0 ? a : a | b;
  };
}

export function compileRule(key) {
  const evaluate = compile(parseRule(key));
  return (title, abstract) => Math.max(0, evaluate(title, abstract));
}
