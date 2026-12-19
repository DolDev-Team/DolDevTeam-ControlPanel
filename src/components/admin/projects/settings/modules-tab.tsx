'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import {
  adminFetch,
  errorMessage,
  Field,
  FormSection,
  Switch,
  toast,
} from '~/components/admin/ui'
import type { Project } from '~/server/repositories/projects'
import type { ModuleOption } from '../new-project'

/** Switches parts of the panel on and off for this project. Each one saves at once */
export function ModulesTab({
  project,
  modules,
  canManage,
}: {
  project: Project
  modules: ModuleOption[]
  canManage: boolean
}) {
  const router = useRouter()
  const [latest, setLatest] = useState(project)
  const [seen, setSeen] = useState(project)
  const [busy, setBusy] = useState<string | null>(null)
  if (project !== seen) {
    setSeen(project)
    setLatest(project)
  }

  const toggle = async ({ id, name }: ModuleOption, on: boolean) => {
    setBusy(id)
    try {
      const saved = await adminFetch<Project>(`/projects/${project.slug}`, {
        method: 'PATCH',
        body: {
          modules: on
            ? [...latest.modules, id]
            : latest.modules.filter((other) => other !== id),
          expectedUpdatedAt: latest.updatedAt,
        },
      })
      setLatest(saved)
      toast({
        title: on ? `Đã bật ${name}` : `Đã tắt ${name}`,
        tone: 'success',
      })
    } catch (error) {
      toast({
        title: 'Chưa đổi được',
        description: errorMessage(error),
        tone: 'danger',
      })
    } finally {
      setBusy(null)
      router.refresh()
    }
  }

  return (
    <FormSection
      title='Module'
      description='Tắt một module chỉ ẩn nó khỏi project. Cấu hình và lịch sử được giữ nguyên.'
    >
      {modules.map((module) => (
        <Field
          key={module.id}
          label={module.name}
          help={module.description}
          layout='row'
        >
          <Switch
            checked={latest.modules.includes(module.id)}
            disabled={!canManage || busy !== null}
            onCheckedChange={(on) => void toggle(module, on)}
          />
        </Field>
      ))}
    </FormSection>
  )
}
