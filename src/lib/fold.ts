const COMBINING_MARKS = /[\u0300-\u036f]/g

/**
 * Plain lower-case letters, so 'thu vien anh' finds 'Thư viện ảnh'. NFD takes
 * the accents apart but leaves đ and Đ whole, because they are letters of their
 * own in Unicode, so those are mapped by hand.
 */
export function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
}

/** A URL slug from any text: 'Dol Share Đẹp!' becomes 'dol-share-dep' */
export function slugify(value: string): string {
  return fold(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}
