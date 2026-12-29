// Synced rows carry two timestamps:
//   updatedAt - server clock, the /api/sync/pull cursor
//   editedAt  - when the user made the edit, used for last-write-wins

export function localEdit() {
  const now = new Date()
  return { updatedAt: now, editedAt: now }
}

export function syncedEdit(clientEditedAt: Date) {
  const now = new Date()
  // Clamped so a device with a fast clock can't win every later conflict.
  return { updatedAt: now, editedAt: clientEditedAt < now ? clientEditedAt : now }
}

// The native app knows edit time as `updatedAt`, so that is what goes on the wire.
export function toWire<T extends { editedAt: Date; updatedAt: Date }>({ editedAt, ...row }: T) {
  return { ...row, updatedAt: editedAt }
}
