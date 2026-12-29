/** Who can make an account here, from /api/features. */
export type SignUp = 'open' | 'invite' | 'closed'

export const isInvitationPath = (path: string | undefined): path is string =>
  /^\/invitations\/(project\/)?[\w-]+$/.test(path ?? '')

/** Whether this visitor gets a sign-up form. The server decides again. */
export const maySignUp = (signUp: SignUp, goingTo: string | undefined): boolean =>
  signUp === 'open' || (signUp === 'invite' && isInvitationPath(goingTo))
