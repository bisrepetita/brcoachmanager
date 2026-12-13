import type { CSSProperties } from 'react'

// Rendu des créneaux « hors séance » posés sous les séances dans les vues Jour/Semaine.
export function externalEventStyle(tone: 'google' | 'busy' = 'google'): { box: CSSProperties; text: string } {
  switch (tone) {
    case 'busy':
      return { box: { background: 'rgba(122,117,112,0.12)', borderLeft: '3px solid #A09890' }, text: '#7A7570' }
    default:
      return { box: { background: 'rgba(66,133,244,0.10)', borderLeft: '3px solid #4285F4' }, text: '#4285F4' }
  }
}
