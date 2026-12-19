'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { FormProvider } from 'react-hook-form'
import { z } from 'zod'
import { ADMIN_HOME } from '~/components/admin/shell/nav'
import {
  adminFetch,
  Button,
  ConfirmDialog,
  FormDialog,
  FormSection,
  SaveBar,
  TextareaField,
  TextField,
  toast,
  useAdminForm,
  useDialogState,
} from '~/components/admin/ui'
import { stepUpShape } from '~/lib/auth-schema'
import { projectInfoSchema } from '~/lib/project-schema'
import type { Project } from '~/server/repositories/projects'

/** Deleting asks for the slug to be typed, so the wrong project is never the one gone */
function deleteSchema(slug: string) {
  return z.object({
    slug: z
      .string()
      .trim()
      .refine((value) => value === slug, {
        message: `Hãy nhập đúng ${slug}`,
      }),
    ...stepUpShape,
  })
}

function DangerZone({
  project,
  isOwner,
  actorEmail,
}: {
  project: Project
  isOwner: boolean
  actorEmail: string
}) {
  const router = useRouter()
  const [askArchive, setAskArchive] = useState(false)
  const removal = useDialogState<true>()
  const { isArchived } = project

  const toggleArchive = async () => {
    await adminFetch(`/projects/${project.slug}`, {
      method: 'PATCH',
      body: { isArchived: !isArchived, expectedUpdatedAt: project.updatedAt },
    })
    toast({
      title: isArchived ? 'Đã bỏ lưu trữ' : 'Đã lưu trữ',
      tone: 'success',
    })
    router.refresh()
  }

  return (
    <FormSection title='Ngừng dùng project'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <p className='adm-help min-w-0 flex-1 basis-72'>
          {isArchived
            ? 'Project đang được lưu trữ nên không có trong danh sách chính.'
            : 'Lưu trữ đưa project khỏi danh sách chính. App đã phát hành không bị ảnh hưởng, và bạn bỏ lưu trữ được bất cứ lúc nào.'}
        </p>
        <Button onClick={() => setAskArchive(true)}>
          {isArchived ? 'Bỏ lưu trữ' : 'Lưu trữ'}
        </Button>
      </div>
      {isOwner && (
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <p className='adm-help min-w-0 flex-1 basis-72'>
            Xoá hẳn project cùng cấu hình, lịch sử, khoá và bí mật của nó. Không
            thể hoàn tác.
          </p>
          <Button variant='danger' onClick={() => removal.show(true)}>
            Xoá project
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={askArchive}
        onOpenChange={setAskArchive}
        title={
          isArchived
            ? `Bỏ lưu trữ ${project.name}?`
            : `Lưu trữ ${project.name}?`
        }
        description={
          isArchived
            ? 'Project trở lại danh sách chính.'
            : 'Cấu hình, khoá và lịch sử được giữ nguyên.'
        }
        confirmLabel={isArchived ? 'Bỏ lưu trữ' : 'Lưu trữ'}
        onConfirm={toggleArchive}
      />
      {removal.state && (
        <FormDialog
          key={removal.state.session}
          open={removal.state.open}
          onClose={removal.hide}
          title={`Xoá project ${project.name}?`}
          description='Không thể hoàn tác. App đang dùng khoá của project này sẽ không nhận được cấu hình nữa.'
          confirmLabel='Xoá project'
          tone='danger'
          confirmAs={actorEmail}
          schema={deleteSchema(project.slug)}
          initial={{ slug: '', currentPassword: '' }}
          savedToast={`Đã xoá ${project.name}`}
          run={(value) =>
            adminFetch(`/projects/${project.slug}`, {
              method: 'DELETE',
              body: value,
            })
          }
          onDone={() => router.replace(ADMIN_HOME)}
        >
          <TextField
            name='slug'
            label={`Nhập ${project.slug} để xác nhận`}
            autoComplete='off'
            required
          />
        </FormDialog>
      )}
    </FormSection>
  )
}

/** Name, description and icon. The slug is shown but fixed: shipped apps remember it */
export function GeneralTab({
  project,
  canManage,
  isOwner,
  actorEmail,
}: {
  project: Project
  canManage: boolean
  isOwner: boolean
  actorEmail: string
}) {
  const f = useAdminForm({
    schema: projectInfoSchema,
    initial: {
      name: project.name,
      description: project.description,
      iconUrl: project.iconUrl,
    },
    updatedAt: project.updatedAt,
    draftKey: `project:${project.id}`,
    save: (value, { expectedUpdatedAt }) =>
      adminFetch<Project>(`/projects/${project.slug}`, {
        method: 'PATCH',
        body: { ...value, expectedUpdatedAt },
      }),
  })
  return (
    <div className='grid gap-6'>
      <FormProvider {...f.form}>
        <form onSubmit={f.submit} noValidate>
          <FormSection title='Thông tin'>
            <TextField
              name='name'
              label='Tên'
              layout='row'
              autoComplete='off'
              disabled={!canManage}
              required
            />
            <div className='adm-field adm-field--row'>
              <div className='adm-field-text'>
                <span className='adm-label'>Mã project</span>
                <p className='adm-help'>
                  Không đổi được, vì app đã phát hành dùng mã này.
                </p>
              </div>
              <div className='adm-field-body'>
                <code className='text-[14px]'>{project.slug}</code>
              </div>
            </div>
            <TextareaField
              name='description'
              label='Mô tả'
              layout='row'
              rows={2}
              emptyAs='null'
              disabled={!canManage}
            />
            <TextField
              name='iconUrl'
              label='Địa chỉ icon'
              help='Để trống thì dùng chữ cái đầu của tên.'
              type='url'
              layout='row'
              emptyAs='null'
              disabled={!canManage}
            />
          </FormSection>
          {canManage && <SaveBar {...f.saveBar} hideWhenClean />}
        </form>
      </FormProvider>
      {canManage && (
        <DangerZone
          project={project}
          isOwner={isOwner}
          actorEmail={actorEmail}
        />
      )}
    </div>
  )
}
