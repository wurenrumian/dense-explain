/**
 * Dense Explain / generic MDX -> Markdown for Obsidian's reading view.
 *
 * Component wrappers are removed; shapes with a natural Markdown or Obsidian
 * equivalent become that element (headings, callouts, blockquotes, math,
 * mermaid/code fences, images, tables, lists). Anything else keeps its title
 * and text content and drops the tag. Nothing is evaluated as JavaScript.
 */

/**
 * Masks fenced code blocks and top-level inline code spans. Unlike the shared
 * Markdown masker, backticks inside JSX braces (`code={`...`}`, `{`...`}`) are
 * left alone so the MDX parser can read template-literal props and children.
 */
function maskMdxCode(text) {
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

function parseExpression(raw) {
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

function parseTree(source) {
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

function str(value) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return '';
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number') return String(value);
  }
  return '';
}

function dedent(text) {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const indents = lines
    .filter(line => line.trim())
    .map(line => (line.match(/^[ \t]*/) || [''])[0].length);
  const trim = indents.length ? Math.min(...indents) : 0;
  return lines.map(line => (line.trim() ? line.slice(trim) : '')).join('\n');
}

function joinBlocks(...blocks) {
  return blocks
    .map(block => (block == null ? '' : String(block).trim()))
    .filter(Boolean)
    .join('\n\n');
}

function quoteLines(content) {
  return String(content)
    .split('\n')
    .map(line => (line ? `> ${line}` : '>'))
    .join('\n');
}

function calloutBlock(type, title, content, fold = '') {
  const header = `> [!${type}]${fold}${title ? ` ${title}` : ''}`;
  const body = content ? quoteLines(content) : '';
  return body ? `${header}\n${body}` : header;
}

function codeFence(code, language = 'text') {
  const text = String(code ?? '').replace(/\n+$/, '');
  const runs = [...text.matchAll(/`+/g)].map(match => match[0].length);
  const fence = '`'.repeat(Math.max(3, ...runs.map(length => length + 1)));
  return `${fence}${language || 'text'}\n${text}\n${fence}`;
}

function escapeCell(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, '<br>');
}

function markdownTable(headers, rows) {
  const head = Array.isArray(headers) ? headers.map(escapeCell) : [];
  const body = Array.isArray(rows) ? rows.map(row => (Array.isArray(row) ? row : [row])) : [];
  if (!head.length && !body.length) return '';
  const columns = Math.max(head.length, ...body.map(row => row.length), 1);
  const normalizedHead = Array.from({ length: columns }, (_, index) => head[index] ?? '');
  const lines = [
    `| ${normalizedHead.join(' | ')} |`,
    `| ${normalizedHead.map(() => '---').join(' | ')} |`
  ];
  for (const row of body) {
    const cells = Array.from({ length: columns }, (_, index) => escapeCell(row[index] ?? ''));
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines.join('\n');
}

function listItemText(item) {
  if (item == null) return '';
  if (typeof item === 'string' || typeof item === 'number') return String(item);
  if (typeof item !== 'object') return '';
  const primary = firstString(
    item.title,
    item.label,
    item.name,
    item.text,
    item.symbol,
    item.question,
    item.from,
    item.id
  );
  const secondary = firstString(
    item.description,
    item.content,
    item.note,
    item.desc,
    item.observes,
    item.value
  );
  if (primary && secondary) return `**${primary}**：${secondary}`;
  if (primary) return `**${primary}**`;
  if (secondary) return secondary;
  return Object.values(item)
    .filter(value => ['string', 'number', 'boolean'].includes(typeof value))
    .map(String)
    .join(' · ');
}

function renderNodes(nodes, ctx) {
  return nodes
    .map(node => {
      if (node.type === 'text') {
        const value = node.value;
        if (!/\S/.test(value) && value.includes('\n')) return '';
        return value;
      }
      return renderComponent(node, ctx);
    })
    .join('');
}

function unwrapStringExpression(value) {
  const trimmed = String(value).trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return value;
  const inner = trimmed.slice(1, -1).trim();
  if (!/^[`'"]/.test(inner)) return value;
  const parsed = parseExpression(inner);
  return typeof parsed === 'string' ? parsed : value;
}

function collectFigures(nodes, map) {
  for (const node of nodes) {
    if (node.type !== 'component') continue;
    if ((node.name === 'Figure' || node.name === 'Image') && node.attrs.id) {
      const id = str(node.attrs.id);
      if (id && !map.has(id)) map.set(id, map.size + 1);
    }
    collectFigures(node.children, map);
  }
}

function collectReferences(nodes, map) {
  for (const node of nodes) {
    if (node.type !== 'component') continue;
    if (node.name === 'References' && Array.isArray(node.attrs.items)) {
      for (const item of node.attrs.items) {
        const id = item && typeof item === 'object' ? str(item.id ?? item.key ?? item.label) : '';
        if (id && !map.has(id)) map.set(id, map.size + 1);
      }
    }
    collectReferences(node.children, map);
  }
}

function renderVariableList(variables) {
  if (!Array.isArray(variables) || !variables.length) return '';
  return variables
    .map(item => {
      if (item == null) return '';
      if (typeof item !== 'object') return `- ${String(item)}`;
      const symbol = firstString(item.symbol, item.name, item.label);
      const value = firstString(item.value);
      const description = firstString(item.description, item.note);
      const head = symbol ? `**${symbol}**${value ? ` = ${value}` : ''}` : value;
      return [head, description].filter(Boolean).join('：');
    })
    .filter(Boolean)
    .map(line => `- ${line}`)
    .join('\n');
}

function renderTree(items, depth = 0) {
  if (!Array.isArray(items)) return '';
  const lines = [];
  for (const item of items) {
    if (item == null) continue;
    const indent = '  '.repeat(depth);
    if (typeof item !== 'object') {
      lines.push(`${indent}- ${String(item)}`);
      continue;
    }
    const label = firstString(item.label, item.title, item.name);
    const description = firstString(item.description, item.content, item.note);
    const text =
      [label && `**${label}**`, description].filter(Boolean).join('：') || listItemText(item);
    lines.push(`${indent}- ${text}`);
    if (Array.isArray(item.children)) lines.push(renderTree(item.children, depth + 1));
  }
  return lines.filter(Boolean).join('\n');
}

function branchLines(branches, depth = 0) {
  if (!Array.isArray(branches)) return '';
  const lines = [];
  for (const branch of branches) {
    if (!branch || typeof branch !== 'object') continue;
    const condition = firstString(branch.condition);
    const outcome = firstString(branch.outcome, branch.label, branch.text);
    const note = firstString(branch.note, branch.description);
    const head = [condition && `**${condition}**`, outcome].filter(Boolean).join(' → ');
    const line = [head, note].filter(Boolean).join(' — ');
    if (line) lines.push(`${'  '.repeat(depth)}- ${line}`);
    if (Array.isArray(branch.branches)) lines.push(branchLines(branch.branches, depth + 1));
  }
  return lines.filter(Boolean).join('\n');
}

function itemsFrom(attrs, keys) {
  for (const key of keys) {
    const value = attrs[key];
    if (Array.isArray(value)) return value;
  }
  return [];
}

const INLINE_COMPONENTS = new Set(['Math', 'Term', 'Source', 'Cite', 'FigureRef']);

function renderComponent(node, ctx) {
  const value = renderComponentInner(node, ctx);
  if (!value) return '';
  if (INLINE_COMPONENTS.has(node.name)) return value;
  return `\n\n${value}\n\n`;
}

function renderComponentInner(node, ctx) {
  const { name, attrs, children } = node;
  const rawChildren = renderNodes(children, ctx);
  const content = dedent(rawChildren).trim();
  const title = firstString(attrs.title);

  if (
    [
      'ScrollDocument',
      'ScrollProse',
      'ScrollGrid',
      'ScrollPair',
      'Columns',
      'Stack',
      'Grid',
      'Split'
    ].includes(name)
  ) {
    return content;
  }
  if (name === 'ScrollToc') return '';

  if (name === 'ScrollHeader') {
    return joinBlocks(title ? `# ${title}` : '', content);
  }
  if (name === 'ScrollSection') {
    return joinBlocks(title ? `## ${title}` : '', content);
  }

  if (name === 'Callout') {
    const typeMap = {
      info: 'info',
      success: 'success',
      tip: 'tip',
      warn: 'warning',
      warning: 'warning',
      danger: 'danger',
      error: 'failure'
    };
    const type = typeMap[firstString(attrs.type)] || 'info';
    return calloutBlock(type, title, content);
  }
  if (name === 'Insight') {
    const toneMap = { info: 'info', success: 'success', warn: 'warning', danger: 'danger' };
    const type = toneMap[firstString(attrs.tone)] || 'info';
    return calloutBlock(type, title || '关键判断', content);
  }
  if (name === 'Details') {
    const summary = firstString(attrs.summary, '详细展开');
    return calloutBlock('note', summary, content, '-');
  }
  if (name === 'Quote') {
    const author = firstString(attrs.author);
    const source = firstString(attrs.source);
    const attribution = [author && `— ${author}`, source && `（${source}）`]
      .filter(Boolean)
      .join(' ');
    return quoteLines(joinBlocks(content, attribution ? `*${attribution}*` : ''));
  }

  if (name === 'Math') {
    const formula = firstString(attrs.formula) || unwrapStringExpression(content).trim();
    return formula ? `$${formula}$` : '';
  }
  if (name === 'MathBlock') {
    const formula = firstString(attrs.formula) || unwrapStringExpression(content).trim();
    return joinBlocks(
      title ? `**${title}**` : '',
      formula ? `$$\n${formula}\n$$` : '',
      renderVariableList(attrs.variables)
    );
  }
  if (name === 'FormulaModel') {
    const formula = firstString(attrs.formula, attrs.expression) || content;
    return joinBlocks(
      `**${title || '公式模型'}**`,
      formula ? `> ${formula}` : '',
      renderVariableList(attrs.variables)
    );
  }

  if (name === 'Mermaid') {
    const chart = firstString(attrs.chart) || unwrapStringExpression(content).trim();
    if (!chart) return '';
    return joinBlocks(title ? `**${title}**` : '', codeFence(chart, 'mermaid'));
  }
  if (name === 'CodeBlock' || name === 'Implementation') {
    const code = attrs.code != null ? str(attrs.code) : unwrapStringExpression(rawChildren).trim();
    if (!code) return joinBlocks(title ? `**${title}**` : '', content);
    const language = firstString(attrs.language, 'text');
    const heading = title || (name === 'Implementation' ? '实现代码' : '');
    return joinBlocks(
      heading ? `**${heading}**` : '',
      codeFence(code, language),
      firstString(attrs.caption)
    );
  }
  if (name === 'CodeTabs') {
    const items = itemsFrom(attrs, ['items']);
    const parts = items.map(item => {
      if (!item || typeof item !== 'object') return '';
      const label = firstString(item.label, item.title);
      const code = str(item.code ?? item.content ?? item.value);
      return joinBlocks(
        label ? `**${label}**` : '',
        code ? codeFence(code, firstString(item.language, 'text')) : ''
      );
    });
    return joinBlocks(title ? `**${title}**` : '', ...parts, content);
  }
  if (name === 'AnnotatedCode') {
    const code = attrs.code != null ? str(attrs.code) : unwrapStringExpression(rawChildren).trim();
    const notes = itemsFrom(attrs, ['notes']).map(item => {
      if (!item || typeof item !== 'object') return String(item ?? '');
      return `第 ${firstString(item.line, '?')} 行：${firstString(item.text, item.note)}`;
    });
    return joinBlocks(
      title ? `**${title}**` : '',
      code ? codeFence(code, firstString(attrs.language, 'text')) : content,
      notes.length ? notes.map(line => `- ${line}`).join('\n') : '',
      firstString(attrs.caption)
    );
  }
  if (name === 'CodeDiff') {
    const language = firstString(attrs.language, 'text');
    const beforeLabel = firstString(attrs.beforeLabel, '修改前');
    const afterLabel = firstString(attrs.afterLabel, '修改后');
    const before = str(attrs.before);
    const after = str(attrs.after);
    return joinBlocks(
      `**${title || '代码对比'}**`,
      `**${beforeLabel}**`,
      before ? codeFence(before, language) : '',
      `**${afterLabel}**`,
      after ? codeFence(after, language) : '',
      firstString(attrs.caption)
    );
  }

  if (name === 'Figure' || name === 'Image') {
    const src = firstString(attrs.src);
    if (!src) return content;
    const alt = firstString(attrs.alt, attrs.label, title) || '图片';
    const image = `![${alt}](${src})`;
    const caption = firstString(attrs.caption, attrs.title);
    return joinBlocks(image, caption ? `*${caption}*` : '', content);
  }
  if (name === 'FigureRef') {
    if (content) return content;
    const id = firstString(attrs.id);
    const number = ctx.figures.get(id);
    return number ? `图 ${number}` : id ? `图 ${id}` : '';
  }
  if (name === 'Cite') {
    if (content) return content;
    const id = firstString(attrs.id);
    const number = ctx.references.get(id);
    return number ? `[${number}]` : id ? `[${id}]` : '';
  }
  if (name === 'References') {
    const items = itemsFrom(attrs, ['items']);
    const lines = items.map((item, index) => {
      if (!item || typeof item !== 'object') return `${index + 1}. ${String(item ?? '')}`;
      const authorYear = [firstString(item.authors, item.author), firstString(item.year)]
        .filter(Boolean)
        .join('，');
      const titleText = firstString(item.title);
      const tail = [firstString(item.source), firstString(item.note)].filter(Boolean).join('；');
      const link = firstString(item.url)
        ? `[${firstString(item.url)}](${firstString(item.url)})`
        : '';
      const parts = [
        authorYear && `${authorYear}.`,
        titleText && `*${titleText}*.`,
        tail && `${tail}.`,
        link
      ].filter(Boolean);
      return `${index + 1}. ${parts.join(' ')}`;
    });
    if (!lines.length) return content;
    return joinBlocks(`**${title || '参考文献'}**`, lines.join('\n'));
  }
  if (name === 'Source') {
    const label = firstString(attrs.label) || content;
    const href = firstString(attrs.href);
    if (!label && !href) return '';
    if (!href) return label;
    return `[${label || href}](${href})`;
  }
  if (name === 'Term') {
    const term = firstString(attrs.name, attrs.definition);
    if (term) return content ? `**${term}**：${content}` : `**${term}**`;
    return content;
  }
  if (name === 'Glossary') {
    const term = firstString(attrs.term);
    return term ? `**${term}**：${content}` : content;
  }
  if (name === 'LastReviewed') {
    const date = firstString(attrs.date);
    const by = firstString(attrs.by);
    const note = firstString(attrs.note);
    const parts = [date, by && `复核人：${by}`, note].filter(Boolean);
    return parts.length ? `*最后复核：${parts.join(' · ')}*` : '';
  }
  if (name === 'Confidence') {
    const levelMap = { high: '高', medium: '中', low: '低' };
    const level = levelMap[firstString(attrs.level)] || '中';
    const basis = firstString(attrs.basis);
    const label = `置信度：${level}${basis ? `（${basis}）` : ''}`;
    return content ? joinBlocks(`**${label}**`, content) : `**${label}**`;
  }

  if (name === 'LearningObjectives') {
    const items = itemsFrom(attrs, ['items']);
    const lines = items.map(item => `- ${listItemText(item)}`).filter(line => line !== '- ');
    return joinBlocks(title ? `**${title}**` : '', lines.length ? lines.join('\n') : content);
  }
  if (name === 'KeyTakeaways') {
    const items = itemsFrom(attrs, ['items']);
    const lines = items.map(item => `- ${listItemText(item)}`).filter(line => line !== '- ');
    return joinBlocks(`**${title || '关键要点'}**`, lines.length ? lines.join('\n') : content);
  }
  if (name === 'Checklist') {
    const statusMark = { pass: '[x]', fail: '[ ] ❌', todo: '[ ]', unknown: '[ ] ❓' };
    const items = itemsFrom(attrs, ['items']);
    const lines = items.map(item => {
      if (typeof item === 'string') return `- [ ] ${item}`;
      if (!item || typeof item !== 'object') return '';
      const status = firstString(item.status);
      const mark = statusMark[status] || '[ ]';
      const text = firstString(item.text, item.label, item.title);
      const note = firstString(item.note, item.description);
      return `- ${mark} ${[text, note && `（${note}）`].filter(Boolean).join('')}`;
    });
    return joinBlocks(`**${title || '验证清单'}**`, lines.filter(Boolean).join('\n') || content);
  }
  if (name === 'Flow') {
    const steps = itemsFrom(attrs, ['steps']);
    const lines = steps.map((item, index) => {
      if (item && typeof item === 'object') {
        const head = firstString(item.title, item.label) || `步骤 ${index + 1}`;
        const description = firstString(item.description, item.content, item.note);
        return `${index + 1}. **${head}**${description ? `：${description}` : ''}`;
      }
      return `${index + 1}. ${String(item ?? '')}`;
    });
    return joinBlocks(title ? `**${title}**` : '', lines.length ? lines.join('\n') : content);
  }
  if (name === 'Timeline') {
    const events = itemsFrom(attrs, ['events']);
    const lines = events.map(item => {
      if (item == null) return '';
      if (typeof item !== 'object') return `- ${String(item)}`;
      const label = firstString(item.label, item.title);
      const time = firstString(item.time, item.date);
      const text = firstString(item.content, item.desc, item.description);
      const head = [label && `**${label}**`, time && `（${time}）`].filter(Boolean).join('');
      return `- ${[head, text].filter(Boolean).join('：')}`;
    });
    return joinBlocks(title ? `**${title}**` : '', lines.filter(Boolean).join('\n') || content);
  }
  if (name === 'PropertyList') {
    const items = itemsFrom(attrs, ['items']);
    const lines = items.map(item => {
      if (item && typeof item === 'object') {
        const key = firstString(item.name, item.label, item.key);
        const value = firstString(item.value);
        const note = firstString(item.note, item.description);
        const detail = [value, note && `（${note}）`].filter(Boolean).join(' ');
        return `- ${[key && `**${key}**`, detail].filter(Boolean).join('：')}`;
      }
      return `- ${String(item ?? '')}`;
    });
    return joinBlocks(
      title ? `**${title}**` : '',
      lines.filter(line => line !== '- ').join('\n') || content
    );
  }
  if (name === 'KeyQuestion') {
    return content ? `> **关键问题**：${content}` : '';
  }
  if (name === 'NoteGrid') {
    const notes = itemsFrom(attrs, ['notes']);
    const lines = notes.map(note => `- ${listItemText(note)}`);
    return joinBlocks(
      title ? `**${title}**` : '',
      lines.filter(line => line !== '- ').join('\n') || content
    );
  }
  if (name === 'Tabs') {
    const items = itemsFrom(attrs, ['items']);
    const blocks = items.map(item => {
      if (!item || typeof item !== 'object') return '';
      const label = firstString(item.label, item.title);
      const body = firstString(item.content, item.text);
      return joinBlocks(label ? `**${label}**` : '', body);
    });
    return joinBlocks(title ? `**${title}**` : '', ...blocks, content);
  }
  if (name === 'TreeView') {
    const items = itemsFrom(attrs, ['items']);
    return joinBlocks(title ? `**${title}**` : '', renderTree(items) || content);
  }
  if (name === 'Tradeoff') {
    const options = itemsFrom(attrs, ['options']);
    const rows = options.map(option => {
      if (!option || typeof option !== 'object') return [String(option ?? ''), '', '', ''];
      return [
        firstString(option.name, option.label),
        firstString(option.benefit, option.pros),
        firstString(option.cost, option.cons),
        firstString(option.when)
      ];
    });
    return joinBlocks(
      `**${title || '工程权衡'}**`,
      rows.length ? markdownTable(['选项', '收益', '成本', '适用'], rows) : content
    );
  }
  if (
    name === 'FrameworkModel' ||
    name === 'PyramidModel' ||
    name === 'MatrixModel' ||
    name === 'FunnelModel'
  ) {
    const items = itemsFrom(attrs, [
      name === 'PyramidModel'
        ? 'levels'
        : name === 'MatrixModel'
          ? 'cells'
          : name === 'FunnelModel'
            ? 'steps'
            : 'elements'
    ]);
    const defaults = {
      FrameworkModel: '结构化模型',
      PyramidModel: '金字塔模型',
      MatrixModel: '二维矩阵',
      FunnelModel: '漏斗模型'
    };
    const lines = items.map((item, index) => {
      if (item && typeof item === 'object') {
        const head = firstString(item.title, item.label, item.name) || `第 ${index + 1} 项`;
        const description = firstString(item.description, item.content, item.note);
        return `- **${head}**${description ? `：${description}` : ''}`;
      }
      return `- ${String(item ?? '')}`;
    });
    const axes =
      name === 'MatrixModel'
        ? joinBlocks(
            firstString(attrs.xLabel) ? `*横轴：${firstString(attrs.xLabel)}*` : '',
            firstString(attrs.yLabel) ? `*纵轴：${firstString(attrs.yLabel)}*` : ''
          )
        : '';
    return joinBlocks(
      `**${title || defaults[name]}**`,
      axes,
      lines.join('\n') || content,
      name === 'FrameworkModel' ? firstString(attrs.question) : ''
    );
  }
  if (name === 'Chart') {
    const unit = firstString(attrs.unit);
    const valueHeader = unit ? `值（${unit}）` : '值';
    let rows = [];
    if (Array.isArray(attrs.series) && attrs.series.length) {
      const labels = Array.isArray(attrs.labels) ? attrs.labels : [];
      const series = attrs.series.filter(item => item && typeof item === 'object');
      const headers = ['项目', ...series.map(item => firstString(item.name, item.label) || '系列')];
      rows = labels.map((label, index) => [
        label,
        ...series.map(item => (Array.isArray(item.values) ? (item.values[index] ?? '') : ''))
      ]);
      return joinBlocks(
        `**${title || '图表'}**`,
        rows.length ? markdownTable(headers, rows) : content
      );
    }
    const data = Array.isArray(attrs.data) ? attrs.data : [];
    rows = data.map((item, index) => {
      if (item && typeof item === 'object') {
        const label = firstString(item.label, item.x) || String(index + 1);
        const value = item.value ?? item.y ?? '';
        return [label, value];
      }
      return [String(index + 1), item];
    });
    return joinBlocks(
      `**${title || '图表'}**`,
      rows.length ? markdownTable(['项目', valueHeader], rows) : content
    );
  }
  if (name === 'Compare') {
    const items = itemsFrom(attrs, ['items']).filter(item => item && typeof item === 'object');
    if (items.length) {
      const rows = Array.isArray(items[0].rows) ? items[0].rows : [];
      const headers = ['维度', ...items.map(item => firstString(item.label, item.title) || '方案')];
      const tableRows = rows.map((row, index) => [
        row,
        ...items.map(item => (Array.isArray(item.values) ? (item.values[index] ?? '') : ''))
      ]);
      return joinBlocks(title ? `**${title}**` : '', markdownTable(headers, tableRows));
    }
    return joinBlocks(title ? `**${title}**` : '', content);
  }
  if (name === 'DataTable' || name === 'DecisionMatrix') {
    const headers = Array.isArray(attrs.headers) ? attrs.headers : [];
    const rows = Array.isArray(attrs.rows) ? attrs.rows : [];
    const heading = title || (name === 'DecisionMatrix' ? '权衡矩阵' : '');
    return joinBlocks(
      heading ? `**${heading}**` : '',
      headers.length || rows.length ? markdownTable(headers, rows) : content,
      firstString(attrs.caption) ? `*${firstString(attrs.caption)}*` : ''
    );
  }
  if (name === 'StateMachine') {
    const states = itemsFrom(attrs, ['states']);
    const transitions = itemsFrom(attrs, ['transitions']);
    const stateLines = states.map(state => `- ${listItemText(state)}`);
    const transitionLines = transitions.map(step => {
      if (!step || typeof step !== 'object') return '';
      const event = firstString(step.event);
      const guard = firstString(step.guard);
      return `- ${firstString(step.from)} → ${firstString(step.to)}${event ? `：${event}` : ''}${guard ? `（${guard}）` : ''}`;
    });
    return joinBlocks(
      `**${title || '状态机'}**`,
      stateLines.filter(line => line !== '- ').join('\n'),
      transitionLines.filter(Boolean).join('\n'),
      content
    );
  }
  if (name === 'DecisionTree') {
    const question = firstString(attrs.question);
    const branches = branchLines(attrs.branches);
    return joinBlocks(
      `**${title || '决策路径'}**`,
      question ? `> ${question}` : '',
      branches || content
    );
  }
  if (name === 'FeedbackLoop') {
    const nodes = itemsFrom(attrs, ['nodes']);
    const labels = nodes.map(node => listItemText(node)).filter(Boolean);
    const chain = labels.length
      ? labels.map((label, index) => `${index + 1}. ${label}`).join('\n')
      : '';
    return joinBlocks(`**${title || '反馈回路'}**`, chain || content);
  }
  if (name === 'RelationMap') {
    const items = itemsFrom(attrs, ['items']);
    const lines = items.map(item => {
      if (!item || typeof item !== 'object') return '';
      const from = firstString(item.from, item.source);
      const type = firstString(item.type);
      const to = firstString(item.to, item.target);
      const note = firstString(item.note, item.description);
      return `- **${from}** —${type}→ **${to}**${note ? `：${note}` : ''}`;
    });
    return joinBlocks(`**${title || '关系速览'}**`, lines.filter(Boolean).join('\n') || content);
  }
  if (name === 'RelationPath') {
    const steps = itemsFrom(attrs, ['steps']);
    const lines = steps.map(step => {
      if (!step || typeof step !== 'object') return '';
      const level = firstString(step.level);
      const node = firstString(step.node, step.title);
      const relation = firstString(step.relation);
      const note = firstString(step.note, step.description);
      const head = [level && `**${level}**`, node].filter(Boolean).join(' ');
      return `- ${[head, relation, note].filter(Boolean).join(' · ')}`;
    });
    return joinBlocks(`**${title || '关系链'}**`, lines.filter(Boolean).join('\n') || content);
  }
  if (name === 'Metric') {
    const label = firstString(attrs.label);
    const value = firstString(attrs.value);
    const unit = firstString(attrs.unit);
    const delta = firstString(attrs.delta);
    const note = firstString(attrs.note);
    const head = [label && `**${label}**`, [value, unit].filter(Boolean).join(' ')]
      .filter(Boolean)
      .join('：');
    return joinBlocks(head, delta ? `变化：${delta}` : '', note);
  }
  if (name === 'Evidence') {
    const command = firstString(attrs.command);
    const observes = firstString(attrs.observes) || content;
    return joinBlocks(
      command ? `**证据**：\`${command}\`` : '',
      observes,
      !observes && !command ? content : ''
    );
  }
  if (name === 'FailureMode') {
    const parts = [
      firstString(attrs.symptom) && `- **症状**：${firstString(attrs.symptom)}`,
      firstString(attrs.cause) && `- **原因**：${firstString(attrs.cause)}`,
      firstString(attrs.evidence) && `- **证据**：${firstString(attrs.evidence)}`,
      firstString(attrs.remedy) && `- **修复**：${firstString(attrs.remedy)}`
    ].filter(Boolean);
    return joinBlocks(parts.join('\n') || '', content);
  }
  if (name === 'WorkedExample') {
    const problem = firstString(attrs.problem);
    return joinBlocks(`**${title || '推演过程'}**`, problem, content);
  }
  if (name === 'Step') {
    const number = firstString(attrs.number);
    const stepTitle = firstString(attrs.title, attrs.label);
    const reason = firstString(attrs.reason);
    const head = `${number ? `${number}. ` : ''}${stepTitle || '步骤'}`;
    return joinBlocks(`**${head}**${reason ? ` — *${reason}*` : ''}`, content);
  }
  if (name === 'Quiz') {
    const question = firstString(attrs.question) || '自测';
    const answer = firstString(attrs.answer);
    return joinBlocks(
      calloutBlock('question', question, content),
      answer ? calloutBlock('success', '答案', answer, '-') : ''
    );
  }
  if (
    name === 'Boundary' ||
    name === 'Example' ||
    name === 'Counterexample' ||
    name === 'Invariant'
  ) {
    const defaults = {
      Boundary: '边界与约束',
      Example: '典型示例',
      Counterexample: '反例与误区',
      Invariant: '不变量'
    };
    return joinBlocks(`**${title || defaults[name]}**`, content);
  }

  // Generic fallback: keep title and children / common array props as a list.
  const label =
    title ||
    firstString(attrs.label, attrs.summary, attrs.term, attrs.name, attrs.question, attrs.problem);
  if (content) return joinBlocks(label ? `**${label}**` : '', content);
  const items = itemsFrom(attrs, [
    'items',
    'steps',
    'events',
    'options',
    'notes',
    'elements',
    'levels',
    'cells'
  ]);
  if (items.length) {
    const lines = items.map(item => `- ${listItemText(item)}`).filter(line => line !== '- ');
    return joinBlocks(label ? `**${label}**` : '', lines.join('\n'));
  }
  if (label) return `**${label}**`;
  return '';
}

/**
 * Converts MDX source into Markdown that Obsidian's reading view can render
 * without showing JSX component tags. Code fences and inline code are masked
 * throughout so their contents are never rewritten.
 */
export function mdxToMarkdown(source) {
  const { masked, restore } = maskMdxCode(String(source ?? '').replace(/\r\n/g, '\n'));
  const withoutComments = masked.replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
  const nodes = parseTree(withoutComments);
  const ctx = {
    figures: new Map(),
    references: new Map()
  };
  collectFigures(nodes, ctx.figures);
  collectReferences(nodes, ctx.references);
  const markdown = renderNodes(nodes, ctx).trim();
  return restore(markdown);
}
