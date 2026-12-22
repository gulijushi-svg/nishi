import { common } from '@kit.AbilityKit'
import { relationalStore } from '@kit.ArkData'
import { ParcelUpdate, PickupParcel, updateParcels } from './PickupParcel'

// A single encrypted row holds at most 100 short, structured entries. Replacing it is atomic.
// Sequence operations across screen changes so a just-confirmed item survives an immediate reopen.
let pending: Promise<void> = Promise.resolve()

export function accessParcels(context: common.Context, action: string, target?: PickupParcel): Promise<ParcelUpdate> {
  const result = pending.then(() => access(context, action, target))
  pending = result.then(() => {}, () => {})
  return result
}

async function access(context: common.Context, action: string, target?: PickupParcel): Promise<ParcelUpdate> {
  const db = await relationalStore.getRdbStore(context, {
    name: 'nishi_parcels.db', securityLevel: relationalStore.SecurityLevel.S3, encrypt: true
  })
  try {
    await db.executeSql('CREATE TABLE IF NOT EXISTS local_pickups (id INTEGER PRIMARY KEY, records TEXT NOT NULL)')
    const result = await db.querySql('SELECT records FROM local_pickups WHERE id = 1')
    let raw = '[]'
    try {
      if (result.goToFirstRow()) raw = result.getString(0)
    } finally {
      result.close()
    }
    const items = JSON.parse(raw) as PickupParcel[]
    const next = updateParcels(items, Date.now(), action, target)
    const saved = JSON.stringify(next.items)
    if (saved !== raw) {
      await db.executeSql('INSERT OR REPLACE INTO local_pickups (id, records) VALUES (1, ?)', [saved])
    }
    return next
  } finally {
    await db.close()
  }
}
