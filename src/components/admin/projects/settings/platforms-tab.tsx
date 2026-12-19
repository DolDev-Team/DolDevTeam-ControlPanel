'use client'

import { FormProvider } from 'react-hook-form'
import { z } from 'zod'
import {
  adminFetch,
  FormSection,
  SaveBar,
  useAdminForm,
} from '~/components/admin/ui'
import { platformsUpdateSchema } from '~/lib/project-schema'
import type { Project, ProjectPlatform } from '~/server/repositories/projects'
import { PlatformsField } from '../platforms-field'

const schema = z.object({ platforms: platformsUpdateSchema.shape.platforms })

/** Which systems the app ships on. Switching one off keeps its stored settings */
export function PlatformsTab({
  project,
  platforms,
  canManage,
}: {
  project: Project
  platforms: ProjectPlatform[]
  canManage: boolean
}) {
  const f = useAdminForm({
    schema,
    initial: {
      platforms: platforms.map(({ platform, identifier, storeUrl }) => ({
        platform,
        identifier,
        storeUrl,
      })),
    },
    updatedAt: project.updatedAt,
    save: async (value, { expectedUpdatedAt }) => {
      const { project: saved } = await adminFetch<{ project: Project }>(
        `/projects/${project.slug}/platforms`,
        { method: 'PUT', body: { ...value, expectedUpdatedAt } }
      )
      return { updatedAt: saved.updatedAt }
    },
  })
  return (
    <FormProvider {...f.form}>
      <form onSubmit={f.submit} noValidate>
        <FormSection
          title='Nền tảng'
          description='Bỏ một nền tảng sẽ ẩn tab cấu hình của nó. Giá trị đã đặt vẫn được giữ, chọn lại là có.'
        >
          <PlatformsField disabled={!canManage} />
        </FormSection>
        {canManage && <SaveBar {...f.saveBar} hideWhenClean />}
      </form>
    </FormProvider>
  )
}
