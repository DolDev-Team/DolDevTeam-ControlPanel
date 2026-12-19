/** How what is published here reaches the apps and websites that read it */

/** The shape of the file, for whoever reads it. A change that breaks readers adds one */
export const PUBLISHED_FORMAT = 1

export interface PublishedDocument {
  number: number
  publishedAt: string | null
  value: unknown
}

/** One environment of one project: everything published in it, by module and document */
export interface PublishedFile {
  format: typeof PUBLISHED_FORMAT
  project: string
  environment: string
  exportedAt: string
  documents: Record<string, Record<string, PublishedDocument>>
}

export interface SiteReport {
  name: string
  ok: boolean
  message: string
}

/** What happened after a release: the file, then each website told about it */
export interface DeliveryReport {
  stored: boolean
  /** Why the file is not up to date, in a sentence */
  problem: string | null
  sites: SiteReport[]
}

export type DeliveryState =
  /** The file holds exactly what is published */
  | 'current'
  /** There is a file, with something older in it */
  | 'behind'
  | 'missing'
  /** Every public key of this environment was revoked, so nobody can read it */
  | 'no_key'
  /** Storage did not answer, so nobody can say */
  | 'unknown'

export interface DeliveryView {
  state: DeliveryState
  /** Where apps and websites read this environment, one address per public key */
  addresses: string[]
}
