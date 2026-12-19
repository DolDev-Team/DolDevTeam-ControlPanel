/**
 * A field that holds text it has not handed to the form yet, such as an image address
 * still being checked. A save has to wait for these, or it validates what the form had
 * before the person typed. Kept apart from the fields so useAdminForm need not load them.
 */
export interface PendingField {
  /** The field on the page, to tell which form it belongs to */
  element: () => HTMLElement | null
  /** Finishes the handover. Resolves to whether the form now holds what was typed */
  commit: () => Promise<boolean>
  /** Lets go of the text. The form's own value was never touched */
  discard: () => void
}

const pendingFields = new Set<PendingField>()
const listeners = new Set<() => void>()

/** Adds a field while it holds such text. Returns the function that takes it off */
export function trackPendingField(field: PendingField): () => void {
  pendingFields.add(field)
  return () => {
    pendingFields.delete(field)
    listeners.forEach((listener) => listener())
  }
}

/** Calls back whenever a field stops holding such text */
export function subscribePendingFields(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The pending fields inside `root`, or all of them with no root */
function pendingIn(root: ParentNode | null): PendingField[] {
  return [...pendingFields].filter((field) => {
    const element = field.element()
    return !root || (element !== null && root.contains(element))
  })
}

/** Whether a save would have anything to wait for */
export function hasPendingFields(root: ParentNode | null): boolean {
  return pendingIn(root).length > 0
}

/** Undo and reload put a form back: what it never took goes with the rest */
export function discardPendingFields(root: ParentNode | null): void {
  pendingIn(root).forEach((field) => field.discard())
}

/**
 * Hands over everything typed inside `root`, and answers the first field that could
 * not take it, in page order. A save stops there: the person meant what they typed.
 */
export async function settlePendingFields(
  root: ParentNode | null
): Promise<HTMLElement | null> {
  const fields = pendingIn(root)
  const outcomes = await Promise.all(fields.map((field) => field.commit()))
  return fields.find((_, index) => !outcomes[index])?.element() ?? null
}
