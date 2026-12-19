'use client'

import { createContext, useContext } from 'react'

export interface MediaAccess {
  projectSlug: string
  /** Where the website is, to show images that ship with it. null when not known */
  siteOrigin: string | null
  /** May upload and delete, rather than only choose */
  canUpload: boolean
}

const MediaContext = createContext<MediaAccess | null>(null)

export const MediaProvider = MediaContext.Provider

/** Which project's images an image field offers */
export function useMedia(): MediaAccess {
  const media = useContext(MediaContext)
  if (!media) throw new Error('useMedia needs a MediaProvider above it')
  return media
}

/** The address to load a stored image from. null for a website's own with no website */
export function imageSource(
  url: string,
  siteOrigin: string | null
): string | null {
  if (!url.startsWith('/')) return url || null
  return siteOrigin && `${siteOrigin}${url}`
}
