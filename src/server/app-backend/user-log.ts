import 'server-only'
import type { AppUser } from '~/lib/app-users'

/** How the log speaks of an app's account */

export const APP_USER_ENTITY = 'app_user'

export function userEntity({ id, email, phone }: AppUser) {
  return {
    entityType: APP_USER_ENTITY,
    entityId: id,
    entityLabel: email ?? phone ?? id,
  }
}

/** What can be changed about an account, so a log entry shows from what to what */
export function userView({
  email,
  phone,
  name,
  emailConfirmedAt,
}: AppUser): Record<string, unknown> {
  return {
    email,
    ...(phone ? { phone } : {}),
    name,
    emailConfirmed: emailConfirmedAt !== null,
  }
}
