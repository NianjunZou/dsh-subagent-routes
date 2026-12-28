/**
 * Deterministic resolution of a human model name to exact child LLM routes.
 *
 * Why: operators say "Opus 4.5" or "dsf 3.2", while `subagent` compares exact
 * `provider`/`model` strings. Guessing produces rejections; asking an LLM to
 * guess produces confident wrong strings. This module keeps one small,
 * explainable scorer and no network or model call, so the answer is repeatable.
 *
 * @module @pianner/dsh-subagent-routes/resolve
 */

/**
 * Word-level aliases applied before normalization. An empty canonical drops the
 * word ("claude opus 4.5" → "opus 4.5"). Matching is word-bounded on the raw
 * text so a short alias never rewrites a longer model name (`gem` inside
 * "gemini" stays untouched).
 */
const ALIASES = [
  ['deepseekv', 'deepseek'],
  ['dpsk', 'deepseek'],
  ['dsf', 'deepseek'],
  ['dsv', 'deepseek'],
  ['ds', 'deepseek'],
  ['claudeopus', 'opus'],
  ['claude', ''],
  ['gem', 'gemini'],
]

/** Minimum score a candidate must reach to be reported as a match. */
export const MATCH_THRESHOLD = 0.5

/**
 * Normalize text for comparison: lowercase and drop separators/punctuation so
 * "Claude Opus 4.5" and "opus45" collapse to comparable forms.
 * @param text - Raw text.
 * @returns Normalized text.
 */
export function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

/**
 * Replace word-level aliases in the raw text.
 * @param raw - Raw query text.
 * @returns Text with aliases replaced by their canonical names.
 */
export function expand(raw) {
  let text = String(raw ?? '').toLowerCase()
  for (const [alias, canonical] of ALIASES) {
    const pattern = new RegExp(`(^|[^a-z0-9])${alias}(?=[^a-z0-9]|$)`, 'g')
    text = text.replace(pattern, `$1${canonical}`)
  }
  return text
}

/**
 * Split a normalized query into atoms: runs of letters and runs of digits, so
 * "deepseek32" checks both the family and the version independently.
 * @param text - Normalized, alias-expanded query.
 * @returns Atom list; empty when the query carried nothing usable.
 */
export function atoms(text) {
  return [...new Set(text.match(/[a-z]+|[0-9]+/g) ?? [])].filter((atom) => atom.length > 0)
}

/**
 * Levenshtein distance with one shared buffer.
 * @param left - First string.
 * @param right - Second string.
 * @returns Edit distance.
 */
function distance(left, right) {
  if (left === right) return 0
  if (left.length === 0) return right.length
  if (right.length === 0) return left.length
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost)
    }
    previous = current
  }
  return previous[right.length]
}

/**
 * Score one candidate key against a query.
 * @param key - Normalized candidate key.
 * @param query - Normalized, alias-expanded query.
 * @param queryAtoms - Atoms of the query.
 * @returns Score in [0, 1].
 */
function scoreKey(key, query, queryAtoms) {
  if (key.length === 0 || query.length === 0) return 0
  if (key === query) return 1

  const matched = queryAtoms.filter((atom) => key.includes(atom)).length
  const coverage = queryAtoms.length === 0 ? 0 : matched / queryAtoms.length
  if (coverage === 1) {
    // Prefer the shortest key that explains every atom: "glm flash" must beat
    // the plain model, whose id happens to contain "glm" but not "flash".
    return 0.7 + 0.25 * (query.length / Math.max(key.length, query.length))
  }
  if (coverage >= 0.75) return 0.55 + 0.2 * coverage
  if (key.includes(query) || query.includes(key)) {
    return 0.5 + 0.3 * (Math.min(key.length, query.length) / Math.max(key.length, query.length))
  }
  const ratio = 1 - distance(key, query) / Math.max(key.length, query.length)
  return ratio >= 0.8 ? 0.4 + 0.2 * ratio : 0
}

/**
 * Build the normalized keys a candidate can be recognized by.
 * @param candidate - Route candidate.
 * @returns Distinct keys, longest first.
 */
export function keysOf(candidate) {
  // Provider id and display name make agent-level routes (for example the ACP
  // adapter's `acp-<agentId>` providers) discoverable by human name too.
  const keys = [
    normalize(candidate.name),
    normalize(candidate.model),
    normalize(candidate.provider),
    normalize(candidate.providerName),
  ].filter((key) => key.length > 0)
  return [...new Set(keys)].sort((a, b) => b.length - a.length)
}

/**
 * Rank candidates against a human name. Every candidate above the threshold is
 * returned: trimming to a fixed count is how a family sibling silently
 * disappears from the options.
 * @param candidates - Routes with `provider`, `model`, `name`; already limited
 *   to routes the Session may delegate to.
 * @param query - Human text such as "Opus 4.5" or "dsf 3.2".
 * @returns The best score per candidate, descending; ties keep input order.
 */
export function resolve(candidates, query) {
  const normalizedQuery = normalize(expand(query))
  if (normalizedQuery.length === 0) return []
  const queryAtoms = atoms(normalizedQuery)
  return candidates
    .map((candidate) => {
      const best = keysOf(candidate).reduce(
        (top, key) => Math.max(top, scoreKey(key, normalizedQuery, queryAtoms)),
        0,
      )
      return { candidate, score: best }
    })
    .filter((entry) => entry.score >= MATCH_THRESHOLD)
    .sort((left, right) => right.score - left.score)
}
