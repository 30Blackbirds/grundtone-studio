// What a person has chosen in ClientPicker, and what is sent for it.

export const NO_CLIENT = 'none'
export const NEW_CLIENT = 'new'

export interface ClientPick {
  /** The id of a client, or one of the two above. */
  value: string
  /** Of a new one. */
  name: string
}

export const pickOf = (id: string | null | undefined): ClientPick => ({
  value: id ?? NO_CLIENT,
  name: '',
})

/** `undefined`: a new client without a name, so there is nothing to send yet. */
export function chosenClient({ value, name }: ClientPick) {
  if (value === NO_CLIENT) return null
  if (value !== NEW_CLIENT) return { id: value }
  return name.trim() ? { name: name.trim() } : undefined
}
