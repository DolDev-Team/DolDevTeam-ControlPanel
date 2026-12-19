import '~/styles/fonts.css'
import '~/styles/globals.css'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { BRAND } from '~/lib/brand'

export const metadata: Metadata = {
  title: BRAND.name,
  icons: { icon: BRAND.logo },
}

export const viewport: Viewport = {
  themeColor: '#f0f9ff',
  viewportFit: 'cover',
}

/** The files in public/fonts never change under one name, so they cache for good */
const FONT_PRELOADS = [
  '/fonts/inter-latin-v1.woff2',
  '/fonts/inter-vietnamese-v1.woff2',
  '/fonts/playfair-latin-v1.woff2',
  '/fonts/playfair-vietnamese-v1.woff2',
]

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang='vi' data-scroll-behavior='smooth'>
      <head>
        {FONT_PRELOADS.map((href) => (
          <link
            key={href}
            rel='preload'
            href={href}
            as='font'
            type='font/woff2'
            crossOrigin='anonymous'
          />
        ))}
      </head>
      <body>{children}</body>
    </html>
  )
}
