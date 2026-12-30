// What the screens and the server both need to know about a key.

interface KeyKind {
  keyType: string
  environment: string
}

/** A test key for an app gets the draft; every other key gets what is published. */
export const showsDraft = (key: KeyKind): boolean =>
  key.keyType === 'publishable' && key.environment === 'test'

/** Keys from before keys had names are known by how they start. */
export const keyLabel = (key: { name: string | null; keyPrefix: string }): string =>
  key.name ?? `${key.keyPrefix}…`
