/**
 * Lightweight, non-evaluating MDX tree and JSX attribute parser used by
 * Obsidian's reading view. Code fences and top-level inline code are masked
 * while backticks inside JSX expressions survive for template-literal props.
 */

/**
 * Masks fenced code blocks and top-level inline code spans. Unlike the shared
 * Markdown masker, backticks inside JSX braces (`code={`...`}`, `{`...`}`) are
 * left alone so the MDX parser can read template-literal props and children.
 */
export function maskMdxCode(text) {
  const blocks = [];
  const token = index => `\u0000de-mdx-${index}\u0000`;
  const hide = value => {
    const index = blocks.length;
    blocks.push(value);
    return token(index);
  };
  const fenceOpen = /^\s{0,3}(`{3,}|~{3,})(.*)$/;
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  let fence = null;
  const fenced = lines.map(line => {
    const match = line.match(fenceOpen);
    if (!fence && match && !(match[1][0] === '`' && match[2].includes('`'))) {
      fence = { marker: match[1][0], length: match[1].length };
      return hide(line);
    }
    if (fence) {
      if (
        match &&
        match[1][0] === fence.marker &&
        match[1].length >= fence.length &&
        match[2].trim() === ''
      ) {
        fence = null;
      }
      return hide(line);
    }
    return line;
  });
  const joined = fenced.join('\n');
  let out = '';
  let index = 0;
  let depth = 0;
  while (index < joined.length) {
    const ch = joined[index];
    if (ch === '"' || ch === "'") {
      const end = skipQuoted(joined, index);
      out += joined.slice(index, end);
      index = end;
      continue;
    }
    if (ch === '`' && depth > 0) {
      const end = skipQuoted(joined, index);
      out += joined.slice(index, end);
      index = end;
      continue;
    }
    if (ch === '{') depth += 1;
    if (ch === '}') depth = Math.max(0, depth - 1);
    if (ch === '`' && depth === 0) {
      let run = 0;
      while (joined[index + run] === '`') run += 1;
      const marker = '`'.repeat(run);
      const close = joined.indexOf(marker, index + run);
      if (close !== -1 && !joined.slice(index + run, close).includes('\n')) {
        out += hide(joined.slice(index, close + run));
        index = close + run;
        continue;
      }
    }
    out += ch;
    index += 1;
  }
  return {
    masked: out,
    restore: value =>
      String(value).replace(/\u0000de-mdx-(\d+)\u0000/g, (whole, n) => blocks[Number(n)])
  };
}

function skipQuoted(source, start) {
  const quote = source[start];
  let i = start + 1;
  while (i < source.length) {
    if (source[i] === '\\') {
      i += 2;
      continue;
    }
    if (source[i] === quote) return i + 1;
    i += 1;
  }
  return source.length;
}

function skipBraces(source, start) {
  let depth = 0;
  let i = start;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      i = skipQuoted(source, i);
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i);
      i = nl < 0 ? source.length : nl;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2);
      i = close < 0 ? source.length : close + 2;
      continue;
    }
    if (ch === '{') depth += 1;
    if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
    i += 1;
  }
  return source.length;
}

function readTag(source, start) {
  const match = /^<([A-Z][A-Za-z0-9_.]*)/.exec(source.slice(start));
  if (!match) return null;
  const name = match[1];
  const attrStart = start + 1 + name.length;
  let i = attrStart;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '>') {
      let attrsRaw = source.slice(attrStart, i);
      const selfClosing = /\/\s*$/.test(attrsRaw);
      if (selfClosing) attrsRaw = attrsRaw.replace(/\/\s*$/, '');
      return { name, attrsRaw, selfClosing, end: i + 1 };
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      i = skipQuoted(source, i);
      continue;
    }
    if (ch === '{') {
      i = skipBraces(source, i);
      continue;
    }
    i += 1;
  }
  return null;
}

function decodeEntities(value) {
  return String(value)
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-f]+);/gi, (whole, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    })
    .replace(/&#(\d+);/g, (whole, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    });
}

class LiteralParser {
  constructor(source) {
    this.source = String(source);
    this.index = 0;
  }

  skipWs() {
    while (this.index < this.source.length && /\s/.test(this.source[this.index])) {
      this.index += 1;
    }
  }

  parseValue() {
    this.skipWs();
    const ch = this.source[this.index];
    if (ch === undefined) return undefined;
    if (ch === '"' || ch === "'") return this.parseString(ch);
    if (ch === '`') return this.parseTemplate();
    if (ch === '[') return this.parseArray();
    if (ch === '{') return this.parseObject();
    if (ch === '-' || (ch >= '0' && ch <= '9')) return this.parseNumber();
    return this.parseWord();
  }

  parseString(quote) {
    this.index += 1;
    let out = '';
    while (this.index < this.source.length) {
      const ch = this.source[this.index];
      this.index += 1;
      if (ch === '\\') {
        const next = this.source[this.index];
        this.index += 1;
        if (next === 'n') out += '\n';
        else if (next === 'r') out += '\r';
        else if (next === 't') out += '\t';
        else if (next === undefined) out += '\\';
        else out += next;
        continue;
      }
      if (ch === quote) break;
      out += ch;
    }
    return out;
  }

  parseTemplate() {
    this.index += 1;
    let out = '';
    while (this.index < this.source.length) {
      const ch = this.source[this.index];
      this.index += 1;
      if (ch === '\\') {
        const next = this.source[this.index];
        this.index += 1;
        if (next === 'n') out += '\n';
        else if (next === 'r') out += '\r';
        else if (next === 't') out += '\t';
        else if (next === undefined) out += '\\';
        else out += next;
        continue;
      }
      if (ch === '`') break;
      out += ch;
    }
    return out;
  }

  parseNumber() {
    const start = this.index;
    this.index += 1;
    while (this.index < this.source.length && /[0-9.eE+-]/.test(this.source[this.index])) {
      this.index += 1;
    }
    const value = Number(this.source.slice(start, this.index));
    return Number.isFinite(value) ? value : this.source.slice(start, this.index);
  }

  parseWord() {
    const match = /^[A-Za-z_$][\w$-]*/.exec(this.source.slice(this.index));
    if (!match) {
      this.index += 1;
      return '';
    }
    this.index += match[0].length;
    if (match[0] === 'true') return true;
    if (match[0] === 'false') return false;
    if (match[0] === 'null') return null;
    if (match[0] === 'undefined') return undefined;
    return match[0];
  }

  parseArray() {
    this.index += 1;
    const result = [];
    while (this.index < this.source.length) {
      this.skipWs();
      if (this.source[this.index] === ']') {
        this.index += 1;
        break;
      }
      if (this.source[this.index] === undefined) break;
      result.push(this.parseValue());
      this.skipWs();
      if (this.source[this.index] === ',') this.index += 1;
    }
    return result;
  }

  parseObject() {
    this.index += 1;
    const result = {};
    while (this.index < this.source.length) {
      this.skipWs();
      if (this.source[this.index] === '}') {
        this.index += 1;
        break;
      }
      if (this.source[this.index] === undefined) break;
      const ch = this.source[this.index];
      let key;
      if (ch === '"' || ch === "'") key = this.parseString(ch);
      else {
        const match = /^[A-Za-z0-9_$.-]+/.exec(this.source.slice(this.index));
        if (!match) {
          this.index += 1;
          continue;
        }
        key = match[0];
        this.index += match[0].length;
      }
      this.skipWs();
      if (this.source[this.index] === ':') {
        this.index += 1;
        result[key] = this.parseValue();
      } else {
        result[key] = true;
      }
      this.skipWs();
      if (this.source[this.index] === ',') this.index += 1;
    }
    return result;
  }
}

export function parseExpression(raw) {
  const source = String(raw).trim();
  if (!source) return '';
  const parser = new LiteralParser(source);
  try {
    const value = parser.parseValue();
    parser.skipWs();
    if (parser.index >= parser.source.length) return value;
  } catch {
    // Fall through to the raw expression text.
  }
  return source;
}

function parseAttrs(raw) {
  const attrs = {};
  const source = String(raw || '');
  let i = 0;
  while (i < source.length) {
    while (i < source.length && /[\s,]/.test(source[i])) i += 1;
    if (i >= source.length) break;
    const nameMatch = /^[A-Za-z_$][\w$-]*/.exec(source.slice(i));
    if (!nameMatch) {
      i += 1;
      continue;
    }
    const name = nameMatch[0];
    i += name.length;
    while (i < source.length && /\s/.test(source[i])) i += 1;
    if (source[i] !== '=') {
      attrs[name] = true;
      continue;
    }
    i += 1;
    while (i < source.length && /\s/.test(source[i])) i += 1;
    const ch = source[i];
    if (ch === '"' || ch === "'") {
      const end = skipQuoted(source, i);
      attrs[name] = decodeEntities(source.slice(i + 1, end - 1));
      i = end;
    } else if (ch === '{') {
      const end = skipBraces(source, i);
      attrs[name] = parseExpression(source.slice(i + 1, end - 1));
      i = end;
    } else {
      const start = i;
      while (i < source.length && !/\s/.test(source[i])) i += 1;
      attrs[name] = decodeEntities(source.slice(start, i));
    }
  }
  return attrs;
}

function isComponentName(name) {
  return /^[A-Z]/.test(name);
}

export function parseTree(source) {
  const root = { type: 'root', name: null, children: [] };
  const stack = [root];
  const appendText = text => {
    if (text) stack[stack.length - 1].children.push({ type: 'text', value: text });
  };
  let i = 0;
  while (i < source.length) {
    const lt = source.indexOf('<', i);
    if (lt === -1) {
      appendText(source.slice(i));
      break;
    }
    if (source[lt + 1] === '/') {
      const match = /^<\/([A-Za-z][A-Za-z0-9_.]*)[ \t]*>/.exec(source.slice(lt));
      if (match && isComponentName(match[1])) {
        appendText(source.slice(i, lt));
        for (let depth = stack.length - 1; depth > 0; depth -= 1) {
          if (stack[depth].name === match[1]) {
            stack.length = depth;
            break;
          }
        }
        i = lt + match[0].length;
        continue;
      }
    }
    if (isComponentName(source[lt + 1] || '')) {
      const tag = readTag(source, lt);
      if (tag) {
        appendText(source.slice(i, lt));
        const node = {
          type: 'component',
          name: tag.name,
          attrs: parseAttrs(tag.attrsRaw),
          children: []
        };
        stack[stack.length - 1].children.push(node);
        if (!tag.selfClosing) stack.push(node);
        i = tag.end;
        continue;
      }
    }
    appendText(source.slice(i, lt + 1));
    i = lt + 1;
  }
  return root.children;
}

export function unwrapStringExpression(value) {
  const trimmed = String(value).trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return value;
  const inner = trimmed.slice(1, -1).trim();
  if (!/^[`'"]/.test(inner)) return value;
  const parsed = parseExpression(inner);
  return typeof parsed === 'string' ? parsed : value;
}
