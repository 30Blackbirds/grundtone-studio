/** One line in the permissions service that says who may do what with a brand. */
export type ProjectLink =
  | { kind: 'org'; id: string }
  | { kind: 'user' | 'machine'; id: string; role: 'viewer' | 'editor' | 'admin' }
