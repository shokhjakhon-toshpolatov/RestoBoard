#!/usr/bin/env node
// Fails (exit 1) when
//  1. a key present in en/<ns>.json is missing in uz or ru (plural forms are compared per language's CLDR categories),
//     or uz/ru have keys that en lacks, or {{placeholders}} differ between languages;
//  2. a literal t('ns:key') used in src/ does not exist in en;
//  3. user-visible text is hardcoded in JSX (text nodes, aria-label / placeholder / title / alt / label / hint attributes,
//     label|header|title|text: '...' props, toast('...'), new Error('...')).
// Add `// i18n-ignore` to a line to silence rule 3 for it.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const I18N = join(root, 'src/i18n')
const LANGS = ['uz', 'ru']
const PLURAL = ['zero', 'one', 'two', 'few', 'many', 'other']
const errors = []

// ---------------------------------------------------------------- 1. key parity
const load = (lang) => {
  const out = {}
  for (const f of readdirSync(join(I18N, lang)).filter((f) => f.endsWith('.json'))) {
    const walk = (o, p) => { for (const [k, v] of Object.entries(o)) (typeof v === 'object' ? walk(v, `${p}.${k}`) : (out[`${p}.${k}`] = v)) }
    walk(JSON.parse(readFileSync(join(I18N, lang, f), 'utf8')), f.replace('.json', ''))
  }
  return out
}
const en = load('en')
const base = (k) => k.replace(/_(zero|one|two|few|many|other)$/, '')
const isPlural = (k) => /_(zero|one|two|few|many|other)$/.test(k)
const enBases = new Set(Object.keys(en).map(base))
const vars = (s) => [...String(s).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort().join(',')
for (const lang of LANGS) {
  const tr = load(lang)
  const cats = new Intl.PluralRules(lang).resolvedOptions().pluralCategories
  const trBases = new Set(Object.keys(tr).map(base))
  for (const b of enBases) {
    if (!trBases.has(b)) { errors.push(`[${lang}] missing key: ${b}`); continue }
    const pluralInEn = Object.keys(en).some((k) => base(k) === b && isPlural(k))
    if (pluralInEn) for (const c of cats) if (!(`${b}_${c}` in tr)) errors.push(`[${lang}] missing plural form ${b}_${c}`)
  }
  for (const b of trBases) if (!enBases.has(b)) errors.push(`[${lang}] extra key not in en: ${b}`)
  for (const [k, v] of Object.entries(tr)) {
    if (typeof v === 'string' && !v.trim()) errors.push(`[${lang}] empty value: ${k}`)
    const e = en[k] ?? en[`${base(k)}_other`]
    if (e !== undefined && vars(e) !== vars(v)) errors.push(`[${lang}] placeholder mismatch in ${k}: en {${vars(e)}} vs {${vars(v)}}`)
  }
}

// ---------------------------------------------------------------- source scan
const files = []
const walkDir = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? (f !== 'i18n' && walkDir(p)) : /\.(tsx?|ts)$/.test(f) && files.push(p) } }
walkDir(join(root, 'src'))
walkDir(join(I18N)) // the i18n helpers themselves (LangSwitcher etc.) are scanned too
const uniq = [...new Set(files)]

const used = new Map()
const hard = []
const word = /[A-Za-zА-Яа-яЁё]{2,}/
const attr = /\b(aria-label|placeholder|title|alt|label|hint)=("([^"]*)"|'([^']*)')/g
const prop = /\b(label|header|title|text|hint|placeholder|empty)\s*:\s*(['"`])((?:(?!\2).)*)\2/g
const call = /\b(toast|confirm|alert)\(\s*(['"`])((?:(?!\2).)*)\2/g
const err = /new Error\(\s*(['"`])((?:(?!\1).)*)\1/g
const textNode = /(?<![=\-])>\s*([A-Za-zА-Яа-яЁё0-9][^<>{}\n=;()&|?:]*[A-Za-zА-Яа-яЁё.!][^<>{}\n=;()&|?:]*)\s*</g
const skipVal = (v) => !word.test(v) || /^[\w./:#-]+$/.test(v) && !/\s/.test(v) && /[/#.]/.test(v) // urls, paths, css-ish
for (const f of uniq) {
  const lines = readFileSync(f, 'utf8').split('\n')
  lines.forEach((line, i) => {
    if (/i18n-ignore/.test(line) || /^\s*(\/\/|\*|\/\*)/.test(line) || /^\s*import /.test(line)) return
    for (const m of line.matchAll(/\bt\(\s*['"`]([\w-]+:[\w.-]+)['"`]/g)) (used.get(m[1]) ?? used.set(m[1], []).get(m[1])).push(`${relative(root, f)}:${i + 1}`)
    const rel = `${relative(root, f)}:${i + 1}`
    for (const m of line.matchAll(attr)) { const v = m[3] ?? m[4]; if (word.test(v) && !skipVal(v)) hard.push(`${rel}  ${m[1]}="${v}"`) }
    for (const m of line.matchAll(prop)) { const v = m[3].replace(/\$\{[^}]*\}/g, ''); if (word.test(v) && !/^[\w.-]+$/.test(v)) hard.push(`${rel}  ${m[1]}: '${m[3]}'`) }
    for (const m of line.matchAll(call)) if (word.test(m[3]) && !/^[\w.:-]+$/.test(m[3])) hard.push(`${rel}  ${m[0]}`)
    for (const m of line.matchAll(err)) if (word.test(m[2]) && !/^[\w.:-]+$/.test(m[2])) hard.push(`${rel}  ${m[0]}`)
    if (/\.tsx$/.test(f)) for (const m of line.matchAll(textNode)) {
      const v = m[1].trim()
      if (!v || /[=;]/.test(v)) continue
      if (/^[\w.]+$/.test(v) && !/\s/.test(v) && /^[A-Za-z]+[.]?\w*$/.test(v) && /[A-Z]|\./.test(v) === false && v.length < 12 && /^(Promise|string|number|void|boolean|unknown)$/.test(v)) continue   // generics like Promise<
      hard.push(`${rel}  text "${v}"`)
    }
  })
}
for (const [key, where] of used) {
  const [ns, k] = key.split(':')
  const flat = `${ns}.${k}`
  if (!(flat in en) && !(flat + '_other' in en)) errors.push(`unknown key ${key} used at ${where[0]}`)
}
for (const h of hard) errors.push(`hardcoded text: ${h}`)

if (errors.length) {
  console.error(errors.join('\n'))
  console.error(`\ni18n:check failed with ${errors.length} problem(s)`)
  process.exit(1)
}
console.log(`i18n:check ok: ${Object.keys(en).length} en keys, ${LANGS.join('+')} complete, ${used.size} used keys exist, no hardcoded JSX text`)
