'use client'

import { AlertCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { FormProvider, useController, useWatch } from 'react-hook-form'
import type { Path } from 'react-hook-form'
import { projectHref, settingsHref } from '~/components/admin/shell/nav'
import {
  adminFetch,
  Button,
  Checkbox,
  ConflictDialog,
  Field,
  FormSection,
  isSavingToLeave,
  leaveSentinel,
  PageHeader,
  PasswordField,
  RepeatableField,
  SwitchField,
  TabPanel,
  Tabs,
  TextareaField,
  TextField,
  useAdminForm,
} from '~/components/admin/ui'
import { sortPlatforms } from '~/lib/platforms'
import { emptySupabase, newProjectSchema } from '~/lib/project-schema'
import type {
  NewProject,
  NewProjectForm,
  PlatformInput,
} from '~/lib/project-schema'
import {
  PROJECT_TEMPLATES,
  TEAM_SITE_MODULE,
  projectTemplate,
} from '~/lib/project-templates'
import type { ProjectTemplateId } from '~/lib/project-templates'
import { appData } from '~/modules/app-data/manifest'
import type { CreatedProject } from '~/server/provision'
import {
  ProvisionSteps,
  SupabaseFields,
  useTypedEnvironments,
} from './connect-supabase'
import { ChoiceCards } from './new-project-choices'
import { PlatformsField } from './platforms-field'
import { SlugField } from './slug-field'

export interface ModuleOption {
  id: string
  name: string
  description: string
}

interface Step {
  id: string
  label: string
  /** The form fields checked before going on */
  fields: Path<NewProjectForm>[]
}

const STEPS: Step[] = [
  { id: 'template', label: 'Mẫu', fields: [] },
  {
    id: 'info',
    label: 'Thông tin',
    fields: ['name', 'slug', 'description', 'iconUrl'],
  },
  { id: 'platforms', label: 'Nền tảng', fields: ['platforms'] },
  { id: 'environments', label: 'Môi trường', fields: ['environments'] },
  { id: 'modules', label: 'Module', fields: ['modules'] },
]

const SUPABASE_STEP: Step = {
  id: 'supabase',
  label: 'Supabase',
  fields: ['supabase', 'currentPassword'],
}

/** The platforms of a template, keeping what was typed for the ones that stay */
function platformRows(
  id: ProjectTemplateId,
  typed: PlatformInput[]
): PlatformInput[] {
  return sortPlatforms(
    projectTemplate(id).platforms.map(
      (platform) =>
        typed.find((row) => row.platform === platform) ?? {
          platform,
          identifier: null,
          storeUrl: null,
        }
    )
  )
}

function ModulesField({ modules }: { modules: ModuleOption[] }) {
  const { field } = useController({ name: 'modules' })
  const chosen = field.value as string[]
  return (
    <Field
      label='Module'
      help='Bật hay tắt lại được bất cứ lúc nào trong Cài đặt project.'
    >
      <div data-field='modules' className='grid gap-4'>
        {modules.map(({ id, name, description }) => (
          <div key={id} className='grid gap-1'>
            <Checkbox
              checked={chosen.includes(id)}
              onCheckedChange={(on) =>
                field.onChange(
                  on ? [...chosen, id] : chosen.filter((other) => other !== id)
                )
              }
              label={name}
              help={description}
            />
            {id === TEAM_SITE_MODULE && chosen.includes(id) && (
              <p role='status' className='pl-7 text-[13px] leading-5'>
                Module này chỉ dành cho website của Dol Dev Team.
              </p>
            )}
          </div>
        ))}
      </div>
    </Field>
  )
}

/** Mirrors the address the project will have */
function SlugHelp() {
  const slug: unknown = useWatch({ name: 'slug' })
  return (
    <>
      Có trong địa chỉ trang quản trị và trong app, nên không đổi được sau khi
      tạo.
      {typeof slug === 'string' && slug && (
        <>
          {' '}
          Địa chỉ: <code>{projectHref(slug)}</code>
        </>
      )}
    </>
  )
}

/** The last step: a Supabase project for the app, or none for now */
function SupabaseStep({
  canStoreSecrets,
  actorEmail,
}: {
  canStoreSecrets: boolean
  actorEmail: string
}) {
  const environments = useTypedEnvironments()
  const modules: unknown = useWatch({ name: 'modules' })
  const source: unknown = useWatch({ name: 'supabase.source' })
  if (!canStoreSecrets) {
    return (
      <p className='adm-error'>
        Chưa nối được: máy chủ chưa có biến APP_ENCRYPTION_KEY hợp lệ để mã hoá
        khoá. Bạn vẫn tạo project được, rồi nối sau.
      </p>
    )
  }
  return (
    <div className='grid gap-5'>
      <SupabaseFields
        environments={environments}
        canSkip
        isAppDataOn={Array.isArray(modules) && modules.includes(appData.id)}
      />
      {source !== 'later' && (
        <PasswordField
          name='currentPassword'
          label='Mật khẩu của bạn'
          help='Xác nhận đây đúng là bạn trước khi nối cơ sở dữ liệu.'
          autoComplete='current-password'
          username={actorEmail}
        />
      )}
    </div>
  )
}

/** The project exists; this is what became of its Supabase connection */
function CreatedReport({
  project,
  onOpen,
}: {
  project: CreatedProject
  onOpen: (href: string) => void
}) {
  const { slug, name, provision } = project
  if (!provision) return null
  return (
    <>
      <PageHeader
        title={`Đã thêm ${name}`}
        description={
          provision.ok
            ? 'Project và kết nối Supabase đều dùng được ngay.'
            : 'Project dùng được ngay. Kết nối Supabase chưa xong, bạn sửa rồi nối lại ở Cài đặt project.'
        }
      />
      <FormSection title='Kết nối Supabase'>
        <ProvisionSteps report={provision} />
      </FormSection>
      <div className='mt-6 flex flex-wrap justify-end gap-3'>
        {!provision.ok && (
          <Button onClick={() => onOpen(settingsHref(slug, 'connectors'))}>
            Xem kết nối
          </Button>
        )}
        <Button variant='primary' onClick={() => onOpen(projectHref(slug))}>
          Mở project
        </Button>
      </div>
    </>
  )
}

/**
 * The "add project" wizard: a template fills the steps, each still editable, then the
 * project exists with its keys, and with its Supabase connected if asked to.
 */
export function NewProjectWizard({
  modules,
  canConnect,
  canStoreSecrets,
  actorEmail,
}: {
  modules: ModuleOption[]
  /** May this person store connections. Without it there is no Supabase step */
  canConnect: boolean
  canStoreSecrets: boolean
  actorEmail: string
}) {
  const router = useRouter()
  const created = useRef<CreatedProject | null>(null)
  const [report, setReport] = useState<CreatedProject | null>(null)
  const [template, setTemplate] = useState<ProjectTemplateId>(
    PROJECT_TEMPLATES[0].id
  )
  const steps = canConnect ? [...STEPS, SUPABASE_STEP] : STEPS
  const first = projectTemplate(PROJECT_TEMPLATES[0].id)

  /** Goes to the project, without leaving the blank form behind in the history */
  const open = (href: string) => {
    void leaveSentinel().then(() => router.replace(href))
  }

  const f = useAdminForm<NewProjectForm, NewProject>({
    schema: newProjectSchema,
    initial: {
      name: '',
      slug: '',
      description: null,
      iconUrl: null,
      platforms: platformRows(first.id, []),
      environments: first.environments,
      modules: first.modules,
      supabase: emptySupabase('later', first.environments),
      currentPassword: '',
    },
    updatedAt: null,
    tabOfField: (path) =>
      steps.find(({ fields }) => fields.some((name) => path.startsWith(name)))
        ?.id ?? steps[0].id,
    tabLabels: Object.fromEntries(steps.map(({ id, label }) => [id, label])),
    savedToast: ({ name }) => `Đã thêm ${name}`,
    save: async ({ supabase, currentPassword, ...value }) => {
      const connects = supabase !== undefined && supabase.source !== 'later'
      created.current = await adminFetch<CreatedProject>('/projects', {
        method: 'POST',
        body: connects ? { ...value, supabase, currentPassword } : value,
      })
      return { updatedAt: created.current.updatedAt }
    },
    onSaved: () => {
      const project = created.current
      if (!project || isSavingToLeave()) return
      if (project.provision) setReport(project)
      else open(projectHref(project.slug))
    },
  })
  const { form } = f
  const index = steps.findIndex(({ id }) => id === f.activeTab)
  const isLast = index === steps.length - 1

  /** Fills the later steps again. The environments are the same in every template */
  const applyTemplate = (id: ProjectTemplateId) => {
    const options = { shouldDirty: true, shouldValidate: false }
    setTemplate(id)
    form.setValue(
      'platforms',
      platformRows(id, form.getValues('platforms') as PlatformInput[]),
      options
    )
    form.setValue('modules', projectTemplate(id).modules, options)
  }

  /** The steps differ in height, so each one starts from its top */
  const goTo = (step: number) => {
    f.setActiveTab(steps[step].id)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  const next = async () => {
    const { fields } = steps[index]
    if (
      fields.length === 0 ||
      (await form.trigger(fields, { shouldFocus: true }))
    ) {
      goTo(index + 1)
    }
  }

  /** Enter moves on until there is nowhere left to go */
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (isLast) {
      void f.submit(event)
      return
    }
    event.preventDefault()
    void next()
  }

  if (report) return <CreatedReport project={report} onOpen={open} />

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate>
        <PageHeader
          title='Thêm project'
          description='Một project là một sản phẩm: một app, một website, hoặc cả hai cùng tên.'
        />
        <Tabs
          value={f.activeTab}
          onValueChange={f.setActiveTab}
          aria-label='Các bước'
          items={steps.map(({ id, label }, position) => ({
            value: id,
            label: `${position + 1}. ${label}`,
            errorCount: f.tabErrors[id],
          }))}
        >
          <TabPanel value='template'>
            <FormSection
              title='Bắt đầu từ mẫu nào?'
              description='Mẫu điền sẵn nền tảng, môi trường và module ở các bước sau. Bạn vẫn sửa được từng bước.'
            >
              <ChoiceCards
                name='template'
                label='Mẫu project'
                choices={PROJECT_TEMPLATES.map((row) => ({
                  value: row.id,
                  label: row.name,
                  help: row.description,
                }))}
                value={template}
                onChange={applyTemplate}
              />
            </FormSection>
          </TabPanel>
          <TabPanel value='info'>
            <FormSection title='Thông tin'>
              <TextField
                name='name'
                label='Tên'
                placeholder='Dol Share'
                autoComplete='off'
                layout='row'
                required
              />
              <SlugField
                name='slug'
                from='name'
                label='Mã project'
                help={<SlugHelp />}
                autoComplete='off'
                layout='row'
                required
              />
              <TextareaField
                name='description'
                label='Mô tả'
                help='Một câu để người khác biết đây là gì.'
                layout='row'
                rows={2}
                emptyAs='null'
              />
              <TextField
                name='iconUrl'
                label='Địa chỉ icon'
                help='Để trống thì dùng chữ cái đầu của tên.'
                type='url'
                placeholder='https://'
                layout='row'
                emptyAs='null'
              />
            </FormSection>
          </TabPanel>
          <TabPanel value='platforms'>
            <FormSection title='Nền tảng'>
              <PlatformsField />
            </FormSection>
          </TabPanel>
          <TabPanel value='environments'>
            <FormSection
              title='Môi trường'
              description='Mỗi môi trường có cấu hình và khoá riêng, để thử ở Staging trước khi tới người dùng thật.'
            >
              <RepeatableField
                name='environments'
                label='Danh sách môi trường'
                itemLabel='Môi trường'
                addLabel='Thêm môi trường'
                newItem={() => ({ key: '', name: '', isProtected: false })}
                min={1}
                max={10}
                renderItem={(position) => (
                  <div className='grid gap-4 sm:grid-cols-2'>
                    <TextField
                      name={`environments.${position}.name`}
                      label='Tên'
                      autoComplete='off'
                      required
                    />
                    <SlugField
                      name={`environments.${position}.key`}
                      from={`environments.${position}.name`}
                      label='Mã'
                      autoComplete='off'
                      required
                    />
                    <div className='sm:col-span-2'>
                      <SwitchField
                        name={`environments.${position}.isProtected`}
                        label='Bảo vệ'
                        help='Xuất bản ở đây phải nhập lại mật khẩu.'
                      />
                    </div>
                  </div>
                )}
              />
            </FormSection>
          </TabPanel>
          <TabPanel value='modules'>
            <FormSection
              title='Module'
              description='Những phần của trang quản trị mà project này dùng.'
            >
              <ModulesField modules={modules} />
            </FormSection>
          </TabPanel>
          {canConnect && (
            <TabPanel value='supabase'>
              <FormSection
                title='Supabase của app'
                description='Nơi app giữ người dùng và dữ liệu. Nối ở đây thì xem được ngay trong trang quản trị.'
              >
                <SupabaseStep
                  canStoreSecrets={canStoreSecrets}
                  actorEmail={actorEmail}
                />
              </FormSection>
            </TabPanel>
          )}
        </Tabs>

        {f.errorSummary && (
          <p role='alert' className='adm-error mt-4'>
            <AlertCircle aria-hidden='true' />
            <span>{f.errorSummary}</span>
          </p>
        )}
        <div className='mt-6 flex flex-wrap justify-end gap-3'>
          {index > 0 && (
            <Button
              variant='ghost'
              disabled={f.saving}
              onClick={() => goTo(index - 1)}
            >
              Quay lại
            </Button>
          )}
          {isLast ? (
            <Button
              key='create'
              type='submit'
              variant='primary'
              loading={f.saving}
            >
              Tạo project
            </Button>
          ) : (
            <Button key='next' type='submit' variant='primary'>
              Tiếp tục
            </Button>
          )}
        </div>
        {f.conflict && <ConflictDialog conflict={f.conflict} />}
      </form>
    </FormProvider>
  )
}
