// selector-chain-probe.js — EXPLORE-to-SCRIPT selector bridge.
//
// SOURCE OF TRUTH: .claude/skills/browser/references/selector-strategy.md §5
// (`buildSelectorChain(el)`). This file is an EXECUTION COPY kept in sync by
// hand — if §5 changes, copy the updated function body here too. Phase 5 adds
// a mechanical sync check between this file and §5; until then, sync is
// manual and this comment is the only guard.
//
// Purpose: run via `agent-browser eval` (see references/explore-mode.md
// "Turning an @eN into a durable selector") to turn a live element — found
// during an EXPLORE session — into a durable 2-4 tier selector chain, so the
// result can be written into a SCRIPT-mode script. `@eN` accessibility refs
// die on the next snapshot (G2 in explore-mode.md); this is how a ref
// survives past that snapshot instead of being hand-copied into a file.
//
// Target resolution (in order):
//   1. globalThis.__ckTarget — a raw CSS selector string, when the agent
//      already knows roughly which element it wants.
//   2. document.activeElement — the bridge for `ab focus @eN`: focusing the
//      ref moves browser focus onto the real DOM node, so reading
//      activeElement recovers it without needing a selector at all. This
//      ONLY works for focusable elements (button, input, textarea, select,
//      a[href], [tabindex]) — anything else (a plain <div>, <span>, <li>)
//      never becomes activeElement, so it must go through __ckTarget
//      instead.
//
// Uniqueness: every entry in the returned chain is already uniqueness-checked
// inside buildSelectorChain() itself (isUnique() -> querySelectorAll(sel)
// .length === 1, selector-strategy.md §4 step 4) — this file does not
// reimplement that check, it only consumes the chain buildSelectorChain()
// already verified.
//
// Out of scope: shadow DOM. buildSelectorChain() walks el.parentElement and
// calls document.querySelectorAll() — both stop at a shadow root boundary.
// An element inside an open or closed shadow tree will not be found via
// __ckTarget (document.querySelectorAll can't pierce it) and, if it somehow
// becomes activeElement, its ancestor-anchor candidates will be wrong past
// the shadow boundary. No workaround here — pierce the shadow root yourself
// before calling this probe, or treat the element as out of reach.

function buildSelectorChain(el, maxAncestors = 3) {
  const GENERATED_RE = [
    /^css-[a-z0-9]{4,}$/i,
    /^sc-[a-zA-Z]{4,}$/,
    /^jsx-\d+$/,
    /^(jss\d+|makeStyles-.+)$/,
    /^_{1,2}[a-zA-Z0-9]{5,}_{1,2}$/,
    /^\w+__\w+___[a-zA-Z0-9]{5,}$/,
    /^(ember\d*|react-.+|:r.*:|radix-:.+|headlessui-.+)$/,
    /^svelte-[a-z0-9]+$/i,
  ];
  const TEXT_ATTRS = new Set(['style', 'aria-label', 'aria-labelledby', 'title', 'alt', 'placeholder', 'value']);

  function hasHighEntropy(s) {
    if (s.length < 6) return false;
    const digits = (s.match(/\d/g) || []).length;
    if (digits / s.length >= 0.3) return true;
    return /[bcdfghjklmnpqrstvwxyz]{4,}/i.test(s);
  }
  function classifyToken(tok) {
    if (GENERATED_RE.some(re => re.test(tok)) || hasHighEntropy(tok)) return 'GENERATED';
    if (/^-?[a-z]+(-[a-z0-9]+)*:?[a-z-]*$/i.test(tok) && /^(hover|focus|active|dark|sm|md|lg|xl|2xl|flex|grid|text|bg|border|rounded|gap|space|justify|items|font|w|h|m|p)[-:]/.test(tok)) return 'SUSPECT';
    return 'STABLE';
  }
  function stableClasses(node) {
    return Array.from(node.classList).filter(c => classifyToken(c) === 'STABLE');
  }
  function isUnique(sel) {
    try { return document.querySelectorAll(sel).length === 1; } catch { return false; }
  }

  function candidatesFor(node, tag) {
    const out = [];
    const id = node.getAttribute('id');
    if (id && classifyToken(id) !== 'GENERATED') out.push({ sel: `#${CSS.escape(id)}`, weight: 5 });
    const name = node.getAttribute('name');
    if (name) out.push({ sel: `${tag}[name="${CSS.escape(name)}"]`, weight: 5 });
    ['data-testid', 'data-test', 'data-cy'].forEach(a => {
      const v = node.getAttribute(a);
      if (v) out.push({ sel: `[${a}="${CSS.escape(v)}"]`, weight: 5 });
    });
    Array.from(node.attributes)
      .filter(a => a.name.startsWith('data-') && !['data-testid', 'data-test', 'data-cy'].includes(a.name))
      .forEach(a => out.push({ sel: `[${a.name}="${CSS.escape(a.value)}"]`, weight: 4 }));
    ['type', 'role', 'action', 'autocomplete', 'rel'].forEach(a => {
      const v = node.getAttribute(a);
      if (v) out.push({ sel: `${tag}[${a}="${CSS.escape(v)}"]`, weight: 4 });
    });
    ['href', 'src'].forEach(a => {
      const v = node.getAttribute(a);
      if (v) out.push({ sel: `${tag}[${a}*="${CSS.escape(v.slice(0, 40))}"]`, weight: 4 });
    });
    stableClasses(node).forEach(c => out.push({ sel: `${tag}.${CSS.escape(c)}`, weight: 3, family: 'class' }));
    return out;
  }

  const tag = el.tagName.toLowerCase();
  let pool = candidatesFor(el, tag);

  // Combine top attr-only candidates pairwise for a stronger combo tier
  const attrOnly = pool.filter(c => !c.family);
  for (let i = 0; i < attrOnly.length; i++) {
    for (let j = i + 1; j < attrOnly.length; j++) {
      pool.push({ sel: attrOnly[i].sel + attrOnly[j].sel.replace(tag, ''), weight: 4.5, family: 'combo' });
    }
  }

  // Ancestor anchor + descendant
  let anc = el.parentElement, depth = 0;
  while (anc && depth < maxAncestors) {
    const ancTag = anc.tagName.toLowerCase();
    const ancCands = candidatesFor(anc, ancTag).filter(c => !c.family);
    if (ancCands.length) {
      const best = ancCands.sort((a, b) => b.weight - a.weight)[0];
      pool.push({ sel: `${best.sel} ${tag}`, weight: 3.5 - depth * 0.3, family: 'anchor' });
    }
    anc = anc.parentElement;
    depth++;
  }

  // Structural fallback: nth-of-type scoped from parent
  if (el.parentElement) {
    const idx = Array.from(el.parentElement.children).filter(c => c.tagName === el.tagName).indexOf(el) + 1;
    pool.push({ sel: `${el.parentElement.tagName.toLowerCase()} > ${tag}:nth-of-type(${idx})`, weight: 2, family: 'structural' });
  }

  const scored = pool
    .map(c => ({ ...c, unique: isUnique(c.sel) }))
    .filter(c => c.unique)
    .sort((a, b) => b.weight - a.weight);

  const chain = [];
  const familiesUsed = new Set();
  for (const c of scored) {
    const fam = c.family || 'attr';
    if (fam === 'class' && familiesUsed.has('class')) continue; // max 1 class-based selector
    if (chain.length >= 4) break;
    chain.push(c.sel);
    familiesUsed.add(fam);
  }
  return chain.length ? chain : [null]; // null → caller builds full nth-child path from body
}

// Entry point — resolves the target element, then hands it to
// buildSelectorChain(). See header for the __ckTarget / activeElement
// resolution order.
(function () {
  const rawSelector = typeof globalThis.__ckTarget === 'string' ? globalThis.__ckTarget : null;
  const el = rawSelector ? document.querySelector(rawSelector) : document.activeElement;
  if (!el || el === document.body) {
    throw new Error(
      'selector-chain-probe: no target element resolved — set globalThis.__ckTarget to a CSS ' +
      'selector, or run `ab focus @eN` first so document.activeElement points at the element.'
    );
  }
  return buildSelectorChain(el);
})();
