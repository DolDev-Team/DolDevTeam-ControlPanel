'use client'

import { useController, useWatch } from 'react-hook-form'
import {
  Field,
  RepeatableField,
  Select,
  SelectField,
  SwitchField,
  useFieldError,
} from '~/components/admin/ui'
import type { AssignmentInput } from '~/lib/auth-schema'
import { PLATFORM_SCOPES, PLATFORM_SCOPE_LABELS } from '~/lib/platforms'
import type { ProjectOption, RoleOption } from './people'

/** Select holds text only, and null is what an assignment stores for every project */
const EVERY_PROJECT = '*'

const SCOPE_OPTIONS = PLATFORM_SCOPES.map((value) => ({
  value,
  label: PLATFORM_SCOPE_LABELS[value],
}))

/** Mobile and Desktop come apart here, so people can be trusted with one of them */
const NEW_ASSIGNMENT: AssignmentInput = {
  role: 'viewer',
  projectId: null,
  platforms: 'all',
}

function ProjectField({
  name,
  projects,
}: {
  name: string
  projects: ProjectOption[]
}) {
  const { field } = useController({ name })
  const error = useFieldError(name)
  return (
    <Field label='Project' error={error}>
      <div data-field={name}>
        <Select
          value={field.value ?? EVERY_PROJECT}
          onValueChange={(value) =>
            field.onChange(value === EVERY_PROJECT ? null : value)
          }
          options={[
            { value: EVERY_PROJECT, label: 'Mọi project' },
            ...projects.map(({ id, name: label }) => ({ value: id, label })),
          ]}
        />
      </div>
    </Field>
  )
}

/** Says what the chosen role allows, where it is chosen */
function RoleRow({
  index,
  roles,
  projects,
}: {
  index: number
  roles: RoleOption[]
  projects: ProjectOption[]
}) {
  const path = `assignments.${index}`
  const role: unknown = useWatch({ name: `${path}.role` })
  return (
    <div className='grid gap-3 sm:grid-cols-3'>
      <SelectField
        name={`${path}.role`}
        label='Vai trò'
        options={roles.map(({ key, name }) => ({ value: key, label: name }))}
      />
      <ProjectField name={`${path}.projectId`} projects={projects} />
      <SelectField
        name={`${path}.platforms`}
        label='Nền tảng'
        options={SCOPE_OPTIONS}
      />
      <p className='adm-help sm:col-span-3'>
        {roles.find(({ key }) => key === role)?.description}
      </p>
    </div>
  )
}

/** Owner or not, and if not which roles where. Shared by adding and editing */
export function AccessFields({
  roles,
  projects,
}: {
  roles: RoleOption[]
  projects: ProjectOption[]
}) {
  const isOwner: unknown = useWatch({ name: 'isOwner' })
  return (
    <>
      <SwitchField
        name='isOwner'
        label='Chủ sở hữu'
        help='Toàn quyền với mọi project, gồm cả người vận hành và hệ thống.'
      />
      {isOwner !== true && (
        <RepeatableField
          name='assignments'
          label='Vai trò'
          itemLabel='Vai trò'
          addLabel='Thêm vai trò'
          newItem={() => ({ ...NEW_ASSIGNMENT })}
          sortable={false}
          max={50}
          help='Chưa có vai trò nào thì người này đăng nhập được nhưng không thấy project nào. Vai trò chỉ gồm Mobile hay Desktop sẽ không sửa được giá trị chung của mọi nền tảng.'
          renderItem={(index) => (
            <RoleRow index={index} roles={roles} projects={projects} />
          )}
        />
      )}
    </>
  )
}
