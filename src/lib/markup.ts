/**
 * The markup a title of the website accepts. The website reads it with the same code:
 * a change here has to be made there too.
 */

/** One run of text inside a line of a title */
export interface TitleSegment {
  text: string
  emphasis: boolean
}

export type TitleLine = TitleSegment[]

const NBSP = '\u00a0'
const ESCAPABLE = ['*', '~', '\\']

interface Token {
  char: string
  /** Came from an escape, so it never acts as markup */
  literal: boolean
}

/** Splits a source into lines of tokens, resolving escapes and line breaks */
function tokenize(source: string): Token[][] {
  const lines: Token[][] = [[]]
  const text = source.replace(/\r\n?/g, '\n')
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    const next = text[index + 1]
    if (char === '\n') {
      lines.push([])
    } else if (char === '\\' && next === 'n') {
      lines.push([])
      index += 1
    } else if (char === '\\' && ESCAPABLE.includes(next)) {
      lines[lines.length - 1].push({ char: next, literal: true })
      index += 1
    } else {
      lines[lines.length - 1].push({ char, literal: false })
    }
  }
  return lines
}

/** Whether the token is an asterisk that can open or close emphasis */
function isMarker(token: Token | undefined): boolean {
  return token?.char === '*' && !token.literal
}

/** Index of the marker closing one opened at `open`, with text in between */
function findClosingMarker(tokens: Token[], open: number): number {
  for (let index = open + 1; index < tokens.length; index += 1) {
    if (isMarker(tokens[index])) return index > open + 1 ? index : -1
  }
  return -1
}

/** Reads one line: `~` is a no-break space, `*text*` is emphasis */
function parseLine(tokens: Token[]): TitleLine {
  const segments: TitleLine = []
  /** Appends text, joining it to a previous segment of the same style */
  const push = (text: string, emphasis: boolean) => {
    const last = segments[segments.length - 1]
    if (last?.emphasis === emphasis) last.text += text
    else segments.push({ text, emphasis })
  }
  /** One token as text */
  const charOf = (token: Token) =>
    token.char === '~' && !token.literal ? NBSP : token.char

  for (let index = 0; index < tokens.length; index += 1) {
    const closing = isMarker(tokens[index])
      ? findClosingMarker(tokens, index)
      : -1
    if (closing === -1) {
      // An unmatched asterisk stays an asterisk, so '5 * 3' keeps its meaning
      push(charOf(tokens[index]), false)
    } else {
      push(
        tokens
          .slice(index + 1, closing)
          .map(charOf)
          .join(''),
        true
      )
      index = closing
    }
  }
  return segments
}

/**
 * Parses title markup: a line break (a real one or a typed `\n`), `*text*` for
 * emphasis, `~` for a no-break space. It returns data for views to render as
 * React nodes, never HTML, so `<script>` in a title stays plain text.
 */
export function parseTitle(source: string): TitleLine[] {
  return tokenize(source)
    .map(parseLine)
    .filter((line) => line.length > 0)
}

/** A title as one line of plain text, for metadata and accessible labels */
export function titleToText(source: string): string {
  return parseTitle(source)
    .map((line) => line.map((segment) => segment.text).join(''))
    .join(' ')
}
