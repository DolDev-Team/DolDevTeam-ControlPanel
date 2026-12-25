import { moduleHref } from '~/components/admin/shell/nav'
import { findModule } from '~/modules/registry'

/** The page of one document. A module with a single document opens on it */
export function documentHref(
  slug: string,
  moduleId: string,
  key: string,
  environment?: string
): string {
  const hasSeveral = (findModule(moduleId)?.documents.length ?? 0) > 1
  return moduleHref(
    slug,
    hasSeveral ? `${moduleId}/${key}` : moduleId,
    environment
  )
}
