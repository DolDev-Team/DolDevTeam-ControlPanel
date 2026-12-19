import { z } from 'zod'
import { emailSchema, stepUpShape } from './auth-schema'

/**
 * Accounts of an app that signs people in with Supabase Auth, as this panel creates and
 * edits them. The same for every such app, so nothing here names one.
 */

export interface AppUser {
  id: string
  email: string | null
  phone: string | null
  name: string | null
  /** How they sign in, such as 'email', 'google' or 'apple' */
  providers: string[]
  isAnonymous: boolean
  createdAt: string | null
  lastSignInAt: string | null
  emailConfirmedAt: string | null
  bannedUntil: string | null
}

/** What people call an account: its name, else whatever it signs in with */
export function userTitle({ name, email, phone, id }: AppUser): string {
  return name || email || phone || id
}

export function isBanned(
  { bannedUntil }: Pick<AppUser, 'bannedUntil'>,
  now: number = Date.now()
): boolean {
  return bannedUntil !== null && Date.parse(bannedUntil) > now
}

const PROVIDER_LABELS: Record<string, string> = {
  email: 'Email',
  phone: 'Số điện thoại',
  google: 'Google',
  apple: 'Apple',
  facebook: 'Facebook',
  github: 'GitHub',
  azure: 'Microsoft',
}

export function providerLabel(provider: string): string {
  return Object.hasOwn(PROVIDER_LABELS, provider)
    ? PROVIDER_LABELS[provider]
    : provider
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function isUuid(text: string): boolean {
  return UUID.test(text)
}

export const USER_PASSWORD_MIN_LENGTH = 8
/** The Auth server hashes with bcrypt, which reads no further than this */
const USER_PASSWORD_MAX_BYTES = 72

const userPassword = z
  .string()
  .min(USER_PASSWORD_MIN_LENGTH)
  .refine(
    (value) =>
      new TextEncoder().encode(value).length <= USER_PASSWORD_MAX_BYTES,
    'Mật khẩu quá dài'
  )

/** Empty means no name of its own: the app falls back to the sign-in provider's */
const userName = z.string().trim().max(100)

export const newAppUserSchema = z
  .object({
    ...stepUpShape,
    email: emailSchema,
    password: userPassword,
    name: userName,
    /** False leaves the account waiting for its confirmation email */
    emailConfirmed: z.boolean(),
  })
  .strict()

/** Only what changes is sent. The Auth API can confirm an email, never undo it */
export const appUserChangesSchema = z
  .object({
    ...stepUpShape,
    email: emailSchema.optional(),
    password: userPassword.optional(),
    name: userName.optional(),
    confirmEmail: z.literal(true).optional(),
  })
  .strict()
  .refine(
    ({ currentPassword: _password, ...changes }) =>
      Object.values(changes).some((value) => value !== undefined),
    'Chưa có thay đổi nào'
  )

/** The same rules for a form, where an empty password keeps the old one */
export function appUserFormSchema({ email }: Pick<AppUser, 'email'>) {
  const allowEmpty = (schema: z.ZodString | z.ZodEffects<z.ZodString>) =>
    z
      .string()
      .superRefine((value, context) => {
        if (value === '') return
        const parsed = schema.safeParse(value)
        for (const { message } of parsed.error?.issues ?? []) {
          context.addIssue({ code: z.ZodIssueCode.custom, message })
        }
      })
      .transform((value) => value.trim() && value)
  return z.object({
    ...stepUpShape,
    // Someone who signed up with a phone number has none, and may go without
    email: email === null ? allowEmpty(emailSchema) : emailSchema,
    name: userName,
    password: allowEmpty(userPassword),
    confirmEmail: z.boolean(),
  })
}

/** Functions an app's database may offer. Without them the panel does less, and says so */
export const LIST_USERS_FUNCTION = 'admin_list_users'
export const REVOKE_SESSIONS_FUNCTION = 'admin_revoke_sessions'

/**
 * Supabase has no request for ending someone's sessions, nor for finding people by
 * name. Two functions give both, callable with the Secret key alone. Shown only where
 * they are missing, and they replace nothing that is there.
 */
export const APP_USERS_SQL = `do $sql$ begin
  if to_regproc('public.${REVOKE_SESSIONS_FUNCTION}') is null then
    create function public.${REVOKE_SESSIONS_FUNCTION}(p_user uuid)
    returns integer language plpgsql security definer set search_path = '' as $$
    declare v_count integer;
    begin
      delete from auth.sessions where user_id = p_user;
      get diagnostics v_count = row_count;
      return v_count;
    end $$;
    revoke all on function public.${REVOKE_SESSIONS_FUNCTION}(uuid)
      from public, anon, authenticated;
    grant execute on function public.${REVOKE_SESSIONS_FUNCTION}(uuid) to service_role;
  end if;

  if to_regproc('public.${LIST_USERS_FUNCTION}') is null then
    create function public.${LIST_USERS_FUNCTION}(
      p_search text default null, p_limit integer default 25, p_offset integer default 0
    ) returns table (
      id uuid, email text, display_name text, provider text, created_at timestamptz,
      last_sign_in_at timestamptz, banned_until timestamptz,
      email_confirmed_at timestamptz, total_count bigint
    ) language sql stable security definer set search_path = '' as $$
      select u.id, u.email::text,
        coalesce(u.raw_user_meta_data->>'display_name',
          u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
        u.raw_app_meta_data->>'provider', u.created_at, u.last_sign_in_at,
        u.banned_until, u.email_confirmed_at, count(*) over ()
      from auth.users u
      where u.deleted_at is null and (
        coalesce(btrim(p_search), '') = ''
        or strpos(lower(concat_ws(' ', u.email, u.phone, u.raw_user_meta_data->>'display_name',
          u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name')),
          lower(btrim(p_search))) > 0)
      order by u.created_at desc, u.id
      limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)
    $$;
    revoke all on function public.${LIST_USERS_FUNCTION}(text, integer, integer)
      from public, anon, authenticated;
    grant execute on function public.${LIST_USERS_FUNCTION}(text, integer, integer)
      to service_role;
  end if;
end $sql$;
notify pgrst, 'reload schema';
`
