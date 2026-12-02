# Selector Strategy — Deep Reference

> Referenced from `SKILL.md` § "Selector Strategy". Self-contained — read this file alone to build a durable, language-independent selector fallback chain for any element.

Core principle: selectors must survive i18n changes, copy edits, and CSS-in-JS rebuilds. Never key on visible text or accessible name. Prefer structural/functional attributes; allow semantic class only after filtering out build-generated hashes.

## 1. Signal durability table

| # | Signal | Durability | Why / Risk |
|---|---|---|---|
| 1 | `id` (not generated) | ★★★★★ | Unique by spec. Risk: frameworks emit runtime ids (`:r0:`, `ember123`, `radix-:rf:`, uuid) — filter via heuristic §3. |
| 2 | `name` (form fields) | ★★★★★ | Tied to submit payload — server contract, rarely renamed. |
| 3 | `data-testid` / `data-test` / `data-cy` | ★★★★★ | Purpose-built for automation. Risk: sometimes stripped in production builds — verify presence first. |
| 4 | Other semantic `data-*` | ★★★★☆ | `data-action`, `data-product-id` — internal JS contract, stable across UI restyles. |
| 5 | Functional attrs: `type`, static `role`, `action`, `autocomplete`, `rel` | ★★★★☆ | `[role="dialog"]` as a static attribute is fine — banned only as a `getByRole(name)` accessible-name matcher. `placeholder` is banned (i18n text). |
| 6 | `href`/`src` pattern (`^=`, `*=`, `$=`) | ★★★★☆ | Prefer `*=` over `^=` on multi-locale sites (`/en/checkout` vs `/checkout`). |
| 7 | Semantic/BEM class | ★★★☆☆ | New tier — only after passing the generated-class filter (§3). `nav__item--active` yes, `css-1a2b3c4` no. |
| 8 | Combo of 2-3 attributes | ★★★★☆ | Primary technique when no single attr is unique. |
| 9 | Stable ancestor anchor + relative descendant | ★★★☆☆ | `form[action*="login"] button[type="submit"]` — survives descendant reordering. |
| 10 | `:nth-of-type` scoped from an anchor | ★★☆☆☆ | More stable than `:nth-child` (immune to sibling-tag insertions). |
| 11 | `:nth-child` path from `body` | ★☆☆☆☆ | Last resort. ≤ 3 levels, only as the final fallback entry. |

### Icon-only buttons (no text, no distinctive attrs)

When a button's only content is an SVG icon, the icon itself is a language-independent signal. Ladder within this family:

| Signal | Durability | Example |
|---|---|---|
| SVG sprite ref | ★★★★☆ | `button:has(use[href="#icon-close"])`, `use[xlink\:href*="close"]` — semantic name, survives restyles |
| `data-icon` attr | ★★★★☆ | `button:has(svg[data-icon="xmark"])` — FontAwesome and friends |
| Semantic icon class | ★★★☆☆ | `button:has(svg.lucide-x)`, `.fa-trash` — icon-name classes pass the generated-check (§3) |
| `path[d]` prefix fingerprint | ★★☆☆☆ | `button:has(path[d^="M18 6 6 18"])` — the icon's geometry; stable until the icon library version changes |

Rules: always anchor to the clickable element via `:has()` (Chromium 105+, fine in Playwright/Puppeteer) — never target the `path` itself for a click. For `path[d]`, match a **prefix** (`^=` with the first ~15-20 chars): full `d` strings are long and tail precision can differ between builds. `buildSelectorChain()` (§5) does not auto-generate icon candidates — add them by hand as a mid-chain entry when the element has no attrs of its own.

## 2. Banned matchers (language-dependent — never use)

`getByText`, `:has-text(...)`, `text=...`, `getByRole(role, { name: ... })`, `aria-label` / `aria-labelledby`, `title`, `alt`, `placeholder`, button `value` used as a name matcher.

**Clarification:** a static attribute value is not a "text matcher". `[role="dialog"]`, `[type="submit"]`, `[autocomplete="email"]` are all fine — they select on markup, not on translatable copy. The ban targets APIs/attrs whose *value is the visible or accessible label a translator would change* (button text, `aria-label` copy, `title` tooltip, `alt` caption, `placeholder` hint).

## 3. Generated class/id heuristic

**GENERATED (reject outright):**

```
css-[a-z0-9]{4,}                              Emotion / Chakra
sc-[a-zA-Z]{4,}                               styled-components
jsx-[0-9]+                                    styled-jsx
jss[0-9]+ | makeStyles-.*                     MUI JSS
_{1,2}[a-zA-Z0-9]{5,}_{1,2}                   CSS Modules hash (short form)
\w+__\w+___[a-zA-Z0-9]{5,}                    CSS Modules hash (webpack form)
^(ember\d*|react-.*|:r.*:|radix-:.*|headlessui-.*)   framework runtime id
svelte-[a-z0-9]+                              Svelte scoped id
```

**Entropy rule** (catches hashes the regexes miss): a token ≥ 6 chars is treated as GENERATED when ≥ 30% of its characters are digits, OR it contains 4+ consecutive consonants (no vowel) — both are signatures of hash output, not human-authored names.

**Classification:**

| Class | Meaning | Usable? |
|---|---|---|
| GENERATED | Matches a regex above or fails the entropy check | No — drop from candidate pool |
| SUSPECT | Tailwind/utility class (`flex`, `text-sm`, `hover:bg-blue-500`) | Only combined with another attribute, never alone |
| STABLE | BEM (`block__elem--mod`), kebab/snake with real English words, no hash suffix | Yes — treat as tier 7 signal |

Bias intentionally toward false-reject over false-keep: a wrongly-dropped stable class still leaves the chain a structural fallback (§4 step 5); a wrongly-kept generated class silently breaks on the next rebuild.

## 4. Scoring algorithm — "Anchor + Attr combo + Chain"

1. **Collect signals** — read attributes of the element plus 3-4 ancestors; discard banned attrs (§2) and classify every class token (§3).
2. **Generate candidates** — single attr → 2-3 attr combos → stable-class selectors → ancestor-anchor + descendant → `nth-of-type` scoped → `nth-child` path.
3. **Score** each candidate: `tier_weight − depth_penalty − class_only_penalty − nth_penalty` (tier weight from §1's star rating; depth penalty grows with ancestor distance; class-only penalty applies when a candidate has zero non-class attrs; nth penalty is heaviest for `nth-child`).
4. **Verify uniqueness** — `document.querySelectorAll(sel).length === 1`. Drop non-unique candidates; if none of a tier are unique, try combining more attributes or scoping to a parent before falling to the next tier.
5. **Emit a chain of 2-4 selectors, signal-family diverse** — enforce max **1 class-based selector per chain**. Ideal shape: one attr-combo selector + one anchor-descendant selector + one structural fallback. Never emit 3 class-only variants — a single CSS refactor kills the whole chain.
6. **Runtime**: try selectors in order (see §7); log a warning whenever the primary selector misses and a fallback had to fire, so drift gets noticed instead of silently degrading.

## 5. Helper — `buildSelectorChain(el)`

Pure JS, no dependencies. Paste into `page.evaluate()` or DevTools console. Upgrades the old `uniqueAttrSelector`: filters generated classes/ids, adds stable classes to the attribute pool, adds ancestor anchoring, and returns a **sorted array** of selectors instead of a single string.

```javascript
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
```

Example output: `["[data-testid=\"submit-btn\"]", "form[action*=\"/login\"] button[type=\"submit\"]", "form > button:nth-of-type(1)"]`.

Execution copy for `agent-browser eval` (EXPLORE mode bridge): `references/selector-chain-probe.js` — see `explore-mode.md` § "Turning an @eN into a durable selector".

## 6. Per-framework notes

- **React** — runtime ids like `:r3:` are GENERATED, filter them. Styled-components (`sc-*`) and CSS Modules hashes are GENERATED; prefer `data-testid` if the codebase has it.
- **Vue** — scoped-style attrs (`data-v-7ba5bd90`) are a hash but **stable within one build** — classify as SUSPECT, combine with a tag/attr, don't rely on it alone across deploys.
- **Svelte** — `svelte-xxxxx` classes are GENERATED (per-compile hash), always filtered.
- **MUI** — `jss123`/`makeStyles-root-45` GENERATED; use MUI's own `data-testid` props when present, else structural.
- **Chakra** — `css-1a2b3c4` (Emotion) GENERATED; Chakra components accept `data-*` passthrough — prefer that.
- **Tailwind** — utility classes are SUSPECT, never a sole selector; fine as a secondary signal in a combo.

## 7. Runtime usage pattern

Try the chain in order; log when the primary selector misses so drift is visible instead of silently degrading.

```javascript
async function locateWithFallback(page, chain, label = 'target') {
  for (let i = 0; i < chain.length; i++) {
    const sel = chain[i];
    if (!sel) continue;
    const loc = page.locator(sel);
    if (await loc.count() === 1) {
      if (i > 0) console.warn(`[selector-fallback] ${label}: primary missed, used tier ${i} -> ${sel}`);
      return loc;
    }
  }
  throw new Error(`[selector-fallback] ${label}: no selector in chain matched uniquely`);
}

// usage
const chain = ['[data-testid="submit-btn"]', 'form[action*="/login"] button[type="submit"]', 'form > button:nth-of-type(1)'];
const submitBtn = await locateWithFallback(page, chain, 'login submit');
// click via ghost-cursor per SKILL.md "Human Mouse" — raw .click() only for local/no-bot-check pages
await cursor.actions.click({ target: await submitBtn.elementHandle() });
```

Puppeteer equivalent: replace `page.locator(sel)` + `.count()` with `page.$$(sel)` and check `.length === 1`, then `page.click(sel)`.
