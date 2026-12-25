import { Check, Circle } from 'lucide-react'
import Link from 'next/link'
import { FormSection } from '~/components/admin/ui/field'
import type { SetupStep, SetupStepId } from '~/server/overview'

interface StepWords {
  title: string
  /** What is missing, or why it matters */
  help: (missing: string[]) => string
  action: string
}

const STEP_WORDS: Record<SetupStepId, StepWords> = {
  environments: {
    title: 'Có môi trường Staging và Production',
    help: (missing) => `Còn thiếu ${missing.join(' và ')}.`,
    action: 'Thêm môi trường',
  },
  modules: {
    title: 'Bật module',
    help: () => 'Chọn những gì app này cần.',
    action: 'Chọn module',
  },
  supabase: {
    title: 'Nối Supabase của app',
    help: (missing) => `Chưa có kết nối cho ${missing.join(', ')}.`,
    action: 'Thêm kết nối',
  },
  publish: {
    title: 'Xuất bản lần đầu',
    help: () => 'App chỉ nhận những gì đã xuất bản.',
    action: 'Mở để xuất bản',
  },
}

/** What is left before an app can live from this project. Gone once all is done */
export function SetupChecklist({ steps }: { steps: SetupStep[] }) {
  if (steps.every(({ isDone }) => isDone)) return null
  const done = steps.filter(({ isDone }) => isDone).length
  return (
    <FormSection
      title='Thiết lập project'
      description={`Xong ${done} trên ${steps.length} bước.`}
    >
      <ol className='grid gap-3'>
        {steps.map(({ id, isDone, missing, href, canDo }) => {
          const { title, help, action } = STEP_WORDS[id]
          const Icon = isDone ? Check : Circle
          return (
            <li
              key={id}
              className='flex items-start gap-3 text-[14px] leading-5'
            >
              <Icon
                aria-label={isDone ? 'Đã xong' : 'Chưa xong'}
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  isDone ? 'text-[color:var(--ok)]' : 'text-muted-foreground'
                }`}
                strokeWidth={1.75}
              />
              <span className='min-w-0 flex-1'>
                <span
                  className={isDone ? 'text-muted-foreground' : 'font-medium'}
                >
                  {title}
                </span>
                {!isDone && (
                  <span className='adm-help block'>
                    {help(missing)}
                    {!canDo && ' Vai trò của bạn không làm được bước này.'}
                  </span>
                )}
              </span>
              {!isDone && canDo && (
                <Link href={href} className='adm-link text-[13px]'>
                  {action}
                </Link>
              )}
            </li>
          )
        })}
      </ol>
    </FormSection>
  )
}
