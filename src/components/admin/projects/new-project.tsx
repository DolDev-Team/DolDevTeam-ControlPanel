'use client'

import { AlertCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useRef } from 'react'
import type { FormEvent } from 'react'
import { FormProvider, useController, useWatch } from 'react-hook-form'
import type { Path } from 'react-hook-form'
import { projectHref } from '~/components/admin/shell/nav'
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
  RepeatableField,
  SwitchField,
  TabPanel,
  Tabs,
  TextareaField,
  TextField,
  useAdminForm,
} from '~/components/admin/ui'
import { DEFAULT_ENVIRONMENTS, newProjectSchema } from '~/lib/project-schema'
import type { NewProject, NewProjectForm } from '~/lib/project-schema'
import type { Project } from '~/server/repositories/projects'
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
  {
    id: 'info',
    label: 'Thông tin',
    fields: ['name', 'slug', 'description', 'iconUrl'],
  },
  { id: 'platforms', label: 'Nền tảng', fields: ['platforms'] },
  { id: 'environments', label: 'Môi trường', fields: ['environments'] },
  { id: 'modules', label: 'Module', fields: ['modules'] },
]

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
          <Checkbox
            key={id}
            checked={chosen.includes(id)}
            onCheckedChange={(on) =>
              field.onChange(
                on ? [...chosen, id] : chosen.filter((other) => other !== id)
              )
            }
            label={name}
            help={description}
          />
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

/** The "add app" wizard: four short steps, then the project exists with its keys */
export function NewProjectWizard({ modules }: { modules: ModuleOption[] }) {
  const router = useRouter()
  const created = useRef<Project | null>(null)
  const f = useAdminForm<NewProjectForm, NewProject>({
    schema: newProjectSchema,
    initial: {
      name: '',
      slug: '',
      description: null,
      iconUrl: null,
      platforms: [],
      environments: DEFAULT_ENVIRONMENTS,
      modules: modules.map(({ id }) => id),
    },
    updatedAt: null,
    tabOfField: (path) =>
      STEPS.find(({ fields }) => fields.some((name) => path.startsWith(name)))
        ?.id ?? STEPS[0].id,
    tabLabels: Object.fromEntries(STEPS.map(({ id, label }) => [id, label])),
    savedToast: ({ name }) => `Đã thêm ${name}`,
    save: async (value) => {
      created.current = await adminFetch<Project>('/projects', {
        method: 'POST',
        body: value,
      })
      return { updatedAt: created.current.updatedAt }
    },
    onSaved: () => {
      const slug = created.current?.slug
      if (!slug || isSavingToLeave()) return
      void leaveSentinel().then(() => router.replace(projectHref(slug)))
    },
  })
  const { form } = f
  const index = STEPS.findIndex(({ id }) => id === f.activeTab)
  const isLast = index === STEPS.length - 1

  /** The steps differ in height, so each one starts from its top */
  const goTo = (step: number) => {
    f.setActiveTab(STEPS[step].id)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  const next = async () => {
    if (await form.trigger(STEPS[index].fields, { shouldFocus: true })) {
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
          items={STEPS.map(({ id, label }, position) => ({
            value: id,
            label: `${position + 1}. ${label}`,
            errorCount: f.tabErrors[id],
          }))}
        >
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
