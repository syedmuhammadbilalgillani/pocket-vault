import "server-only"
import { cacheLife, cacheTag, revalidateTag } from "next/cache"

export type CacheResource =
  | "accounts"
  | "budgets"
  | "categories"
  | "notifications"
  | "rules"
  | "transactions"
  | "vault-categories"
  | "vault-items"

// Every tag is per user, so one person's write never empties another's cache.
const userTag = (resource: CacheResource, userId: string) => `${resource}:${userId}`

// Call inside a "use cache" function. Lists every resource the result depends on.
export function cacheUserData(userId: string, ...resources: CacheResource[]) {
  cacheLife("userData")
  cacheTag(...resources.map((resource) => userTag(resource, userId)))
}

// Call after a write. `expire: 0` means the next read waits for fresh data
// (read-your-own-writes), and unlike updateTag it also works in Route Handlers.
// Never call this during a render.
export function invalidateUserData(userId: string, ...resources: CacheResource[]) {
  for (const resource of resources) revalidateTag(userTag(resource, userId), { expire: 0 })
}
