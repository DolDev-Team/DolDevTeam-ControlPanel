/** Page numbers in an address, for lists longer than one page */

/** The page asked for. Anything that is not one is the first */
export function readPage(text: string | string[] | undefined): number {
  const page = Number(text)
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 1_000_000) : 1
}

export function countPages(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize))
}
