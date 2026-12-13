// Page d'arrivée d'un client connecté (après connexion, inscription, ou quand il tombe sur une
// page coach/admin). Un visiteur non connecté, lui, arrive sur le Planning.
export const CLIENT_HOME = '/home'

// Page d'arrivée d'un admin ou d'un coach : le tableau de bord (contenu adapté au rôle).
export const ADMIN_HOME = '/dashboard'
export const COACH_HOME = '/dashboard'

export function staffHome(roles: string[]): string {
  return roles.includes('admin') ? ADMIN_HOME : COACH_HOME
}
