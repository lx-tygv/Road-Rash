function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function compareLex(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function deepClone(v) {
  if (v === undefined) return undefined;
  return JSON.parse(JSON.stringify(v));
}

function normalizeValue(value, keyName) {
  if (Array.isArray(value)) {
    const arr = value.map(v => normalizeValue(v, null));
    if (keyName === 'tags' || keyName === 'related') {
      if (arr.every(x => typeof x === 'string')) arr.sort(compareLex);
    }
    return arr;
  }
  if (isPlainObject(value)) {
    const out = {};
    for (const key of Object.keys(value).sort(compareLex)) {
      if (value[key] === undefined) continue;
      out[key] = normalizeValue(value[key], key);
    }
    return out;
  }
  return value;
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function makeLineToken(type, text, aLine, bLine) {
  const token = { type, text };
  if (aLine !== undefined) token.aLine = aLine;
  if (bLine !== undefined) token.bLine = bLine;
  return token;
}

function simpleLineDiff(a, b) {
  const out = [];
  for (let i = 0; i < a.length; i++) out.push(makeLineToken('del', a[i], i + 1, undefined));
  for (let j = 0; j < b.length; j++) out.push(makeLineToken('add', b[j], undefined, j + 1));
  return out;
}

export function lineDiff(beforeText, afterText) {
  const norm = s => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n') : '');
  const aText = norm(beforeText);
  const bText = norm(afterText);
  const a = aText === '' ? [] : aText.split('\n');
  const b = bText === '' ? [] : bText.split('\n');
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  if (n * m > 4_000_000) return simpleLineDiff(a, b);

  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * width + j] = a[i] === b[j]
        ? dp[(i + 1) * width + (j + 1)] + 1
        : Math.max(dp[(i + 1) * width + j], dp[i * width + (j + 1)]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push(makeLineToken('ctx', a[i], i + 1, j + 1));
      i++;
      j++;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
      out.push(makeLineToken('del', a[i], i + 1, undefined));
      i++;
    } else {
      out.push(makeLineToken('add', b[j], undefined, j + 1));
      j++;
    }
  }
  while (i < n) {
    out.push(makeLineToken('del', a[i], i + 1, undefined));
    i++;
  }
  while (j < m) {
    out.push(makeLineToken('add', b[j], undefined, j + 1));
    j++;
  }
  return out;
}

function makeChange(path, kind, before, after) {
  const change = { path, kind };
  if (kind === 'changed' || kind === 'removed') change.before = deepClone(before);
  if (kind === 'changed' || kind === 'added') change.after = deepClone(after);
  const leafName = path.split('.').pop();
  const isTextVar = leafName === '$text' || leafName.endsWith('$text');
  if (isTextVar) {
    const bStr = typeof before === 'string' ? before : '';
    const aStr = typeof after === 'string' ? after : '';
    change.lineDiff = lineDiff(bStr, aStr);
  }
  return change;
}

function compareAtomic(path, before, after, changes) {
  const beforePresent = before !== undefined;
  const afterPresent = after !== undefined;
  if (!beforePresent && !afterPresent) return;
  if (!beforePresent) {
    changes.push(makeChange(path, 'added', undefined, after));
    return;
  }
  if (!afterPresent) {
    changes.push(makeChange(path, 'removed', before, undefined));
    return;
  }
  if (deepEqual(before, after)) return;
  changes.push(makeChange(path, 'changed', before, after));
}

function diffStructural(before, after, path, changes) {
  const beforePresent = before !== undefined;
  const afterPresent = after !== undefined;
  if (!beforePresent && !afterPresent) return;
  if (!beforePresent) {
    changes.push(makeChange(path, 'added', undefined, after));
    return;
  }
  if (!afterPresent) {
    changes.push(makeChange(path, 'removed', before, undefined));
    return;
  }
  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).sort(compareLex);
    for (const key of keys) {
      const childPath = path ? `${path}.${key}` : key;
      diffStructural(before[key], after[key], childPath, changes);
    }
    return;
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const max = Math.max(before.length, after.length);
    for (let i = 0; i < max; i++) {
      diffStructural(before[i], after[i], `${path}[${i}]`, changes);
    }
    return;
  }
  if (deepEqual(before, after)) return;
  changes.push(makeChange(path, 'changed', before, after));
}

const SEMANTIC_FIELDS = ['layer', 'group', 'name', 'en', 'summary', 'trigger', 'tags', 'status', 'sourceId', 'notes', 'related'];
const KNOWN_ENTRY_FIELDS = new Set(['id', 'qualityNotes', 'preview', 'extracted', 'validation', ...SEMANTIC_FIELDS]);

function diffEntry(beforeEntry, afterEntry) {
  const before = normalizeValue(beforeEntry || {}, null);
  const after = normalizeValue(afterEntry || {}, null);
  const changes = [];

  for (const field of SEMANTIC_FIELDS) {
    compareAtomic(field, before[field], after[field], changes);
  }
  const extraFields = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]))
    .filter(k => !KNOWN_ENTRY_FIELDS.has(k))
    .sort(compareLex);
  for (const field of extraFields) {
    compareAtomic(field, before[field], after[field], changes);
  }

  // qualityNotes.*
  const qa = isPlainObject(before.qualityNotes) ? before.qualityNotes : {};
  const qb = isPlainObject(after.qualityNotes) ? after.qualityNotes : {};
  if (before.qualityNotes !== undefined || after.qualityNotes !== undefined) {
    const keys = Array.from(new Set([...Object.keys(qa), ...Object.keys(qb)])).sort(compareLex);
    for (const key of keys) {
      compareAtomic(`qualityNotes.${key}`, qa[key], qb[key], changes);
    }
  }

  // preview.mode/url/steps
  const pa = isPlainObject(before.preview) ? before.preview : undefined;
  const pb = isPlainObject(after.preview) ? after.preview : undefined;
  if (pa !== undefined || pb !== undefined) {
    const a = pa || {};
    const b = pb || {};
    compareAtomic('preview.mode', a.mode, b.mode, changes);
    compareAtomic('preview.url', a.url, b.url, changes);
    compareAtomic('preview.steps', a.steps, b.steps, changes);
  }

  // extracted.params and extracted.sources
  const ea = isPlainObject(before.extracted) ? before.extracted : {};
  const eb = isPlainObject(after.extracted) ? after.extracted : {};
  if (before.extracted !== undefined || after.extracted !== undefined) {
    diffStructural(ea.params, eb.params, 'extracted.params', changes);
    const sa = Array.isArray(ea.sources) ? ea.sources : [];
    const sb = Array.isArray(eb.sources) ? eb.sources : [];
    const maxSources = Math.max(sa.length, sb.length);
    for (let i = 0; i < maxSources; i++) {
      const aSrc = sa[i];
      const bSrc = sb[i];
      if (!aSrc && bSrc) {
        for (const field of ['file', 'startLine', 'endLine', 'sha256']) {
          if (bSrc[field] !== undefined) changes.push(makeChange(`extracted.sources[${i}].${field}`, 'added', undefined, bSrc[field]));
        }
        for (const field of Object.keys(bSrc).filter(k => !['file', 'startLine', 'endLine', 'sha256'].includes(k)).sort(compareLex)) {
          changes.push(makeChange(`extracted.sources[${i}].${field}`, 'added', undefined, bSrc[field]));
        }
      } else if (aSrc && !bSrc) {
        for (const field of ['file', 'startLine', 'endLine', 'sha256']) {
          if (aSrc[field] !== undefined) changes.push(makeChange(`extracted.sources[${i}].${field}`, 'removed', aSrc[field], undefined));
        }
        for (const field of Object.keys(aSrc).filter(k => !['file', 'startLine', 'endLine', 'sha256'].includes(k)).sort(compareLex)) {
          changes.push(makeChange(`extracted.sources[${i}].${field}`, 'removed', aSrc[field], undefined));
        }
      } else if (aSrc && bSrc) {
        const fields = Array.from(new Set([...Object.keys(aSrc), ...Object.keys(bSrc)])).sort(compareLex);
        for (const field of fields) {
          compareAtomic(`extracted.sources[${i}].${field}`, aSrc[field], bSrc[field], changes);
        }
      }
    }
  }

  // validation.ok / validation.warnings
  const va = isPlainObject(before.validation) ? before.validation : {};
  const vb = isPlainObject(after.validation) ? after.validation : {};
  if (before.validation !== undefined || after.validation !== undefined) {
    compareAtomic('validation.ok', va.ok, vb.ok, changes);
    compareAtomic('validation.warnings', va.warnings, vb.warnings, changes);
    for (const key of Array.from(new Set([...Object.keys(va), ...Object.keys(vb)])).sort(compareLex)) {
      if (key === 'ok' || key === 'warnings') continue;
      compareAtomic(`validation.${key}`, va[key], vb[key], changes);
    }
  }

  return changes;
}

export function diffSnapshots(a, b) {
  const entriesA = a && isPlainObject(a.entries) ? a.entries : {};
  const entriesB = b && isPlainObject(b.entries) ? b.entries : {};
  const idsA = Object.keys(entriesA).sort(compareLex);
  const idsB = Object.keys(entriesB).sort(compareLex);
  const setA = new Set(idsA);
  const setB = new Set(idsB);
  const added = idsB.filter(id => !setA.has(id));
  const removed = idsA.filter(id => !setB.has(id));
  const modified = [];
  let unchanged = 0;
  for (const id of idsB) {
    if (!setA.has(id)) continue;
    const changes = diffEntry(entriesA[id], entriesB[id]);
    if (changes.length > 0) modified.push({ id, changes });
    else unchanged++;
  }
  return {
    summary: {
      added: added.length,
      removed: removed.length,
      modified: modified.length,
      unchanged,
    },
    added,
    removed,
    modified,
    coverage: {
      before: a && a.coverage !== undefined ? deepClone(a.coverage) : null,
      after: b && b.coverage !== undefined ? deepClone(b.coverage) : null,
    },
  };
}
