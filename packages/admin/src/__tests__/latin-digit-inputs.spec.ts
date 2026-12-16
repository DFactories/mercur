import fs from "fs"
import path from "path"
import { describe, expect, it } from "vitest"

/**
 * Every currency input formats with Latin digits (release .47).
 *
 * react-currency-input-field, and @medusajs/ui's CurrencyInput on top of it,
 * format with the browser's locale when given no `intlConfig`. In a fa or
 * fa-IR browser that is Persian digits, which the library's own parser cannot
 * read back, so the amount saved is not the amount typed. Each use therefore
 * takes `latinDigitInput` from `lib/number-helper`, and so does each
 * `formatValue` call.
 *
 * The forms are driven in a simulated Persian browser by the
 * `*-persian-browser.spec.tsx` files. This scan covers every use, including
 * the ones those specs do not render, and every use added later.
 */
const SRC = path.join(__dirname, "..")

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : sourceFiles(full)
    }
    return /\.tsx?$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name)
      ? [full]
      : []
  })

/** The local names bound to a currency input component in `source`. */
const currencyInputNames = (source: string) => {
  const names = new Set<string>()
  for (const [, fallback, named] of source.matchAll(
    /import\s+(?!type\b)([\w$]+)?\s*,?\s*(?:\{([^}]*)\})?\s*from\s*["']react-currency-input-field["']/g,
  )) {
    if (fallback) {
      names.add(fallback)
    }
    if (named && /\bCurrencyInput\b/.test(named)) {
      names.add("CurrencyInput")
    }
  }
  for (const [, named] of source.matchAll(
    /import\s*\{([^}]*)\}\s*from\s*["']@medusajs\/ui["']/g,
  )) {
    if (/\bCurrencyInput\b/.test(named)) {
      names.add("CurrencyInput")
    }
  }
  return names
}

/** From `start`, the text up to the `>` that closes a JSX opening tag. */
const openingTag = (source: string, start: number) => {
  let depth = 0
  for (let i = start; i < source.length; i++) {
    const char = source[i]
    if (char === "{") {
      depth++
    } else if (char === "}") {
      depth--
    } else if (depth === 0 && (char === '"' || char === "'")) {
      i = source.indexOf(char, i + 1)
    } else if (depth === 0 && char === ">") {
      return source.slice(start, i + 1)
    }
  }
  return source.slice(start)
}

/** From the `(` at `start`, the text up to its matching `)`. */
const callArguments = (source: string, start: number) => {
  let depth = 0
  for (let i = start; i < source.length; i++) {
    if (source[i] === "(") {
      depth++
    } else if (source[i] === ")" && --depth === 0) {
      return source.slice(start, i + 1)
    }
  }
  return source.slice(start)
}

type Site = { where: string; text: string; needs: string }

const sites = (file: string): Site[] => {
  const source = fs.readFileSync(file, "utf-8")
  const names = currencyInputNames(source)
  if (!names.size) {
    return []
  }
  const where = (index: number) =>
    `${path.relative(SRC, file)}:${source.slice(0, index).split("\n").length}`
  const found: Site[] = []
  for (const name of names) {
    for (const match of source.matchAll(new RegExp(`<${name}(?=[\\s/>])`, "g"))) {
      found.push({
        where: where(match.index),
        text: openingTag(source, match.index),
        needs: "{...latinDigitInput}",
      })
    }
  }
  for (const match of source.matchAll(/\bformatValue\(/g)) {
    const open = match.index + "formatValue".length
    found.push({
      where: where(match.index),
      text: callArguments(source, open),
      needs: "latinDigitInput.intlConfig",
    })
  }
  return found
}

const all = sourceFiles(SRC).flatMap(sites)

describe("currency inputs in a Persian-locale browser", () => {
  it("finds the currency inputs", () => {
    expect(all.length).toBeGreaterThan(10)
  })

  it("formats every one with Latin digits", () => {
    expect(
      all
        .filter(({ text, needs }) => !text.includes(needs))
        .map(({ where }) => where),
    ).toEqual([])
  })
})
