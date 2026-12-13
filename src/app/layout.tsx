import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import { ClientProviders } from '@/components/providers/ClientProviders'
import { rootMetadata } from '@/lib/site-metadata'
import './globals.css'

// Polices hébergées dans le projet (sous-ensemble latin, fichiers variables 400–700 issus de Google
// Fonts) : le build ne dépend plus d'un téléchargement chez Google, qui faisait échouer Vercel.
const inter = localFont({
  src: './fonts/Inter-latin-var.woff2',
  weight: '400 700',
  variable: '--font-sans',
  display: 'swap',
})

// Police du nouveau design client — appliquée uniquement dans l'espace client (.client-theme).
const dmSans = localFont({
  src: './fonts/DMSans-latin-var.woff2',
  weight: '400 700',
  variable: '--font-dm-sans',
  display: 'swap',
})

export const metadata: Metadata = {
  ...rootMetadata,
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Bis Repetita',
  },
  icons: {
    icon: '/icons/icon-192.png',
    apple: '/icons/apple-touch-icon.png',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#F9F8F6',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${inter.variable} ${dmSans.variable}`}>
      <body suppressHydrationWarning>
        <ClientProviders>
          {children}
        </ClientProviders>
      </body>
    </html>
  )
}
