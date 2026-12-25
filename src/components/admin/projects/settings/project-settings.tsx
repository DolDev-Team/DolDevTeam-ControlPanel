'use client'

import {
  Badge,
  PageHeader,
  TabPanel,
  Tabs,
  useTabParam,
} from '~/components/admin/ui'
import type { ClientKey } from '~/server/repositories/client-keys'
import type { Connector } from '~/server/repositories/connectors'
import type {
  Environment,
  Project,
  ProjectPlatform,
} from '~/server/repositories/projects'
import type { ModuleOption } from '../new-project'
import { ConnectorsTab } from './connectors-tab'
import { EnvironmentsTab } from './environments-tab'
import { GeneralTab } from './general-tab'
import { KeysTab } from './keys-tab'
import { ModulesTab } from './modules-tab'
import { PlatformsTab } from './platforms-tab'

/** Values of `?tab=`, also used by the command palette and the overview's links */
const TABS = [
  'general',
  'platforms',
  'environments',
  'keys',
  'connectors',
  'modules',
] as const

const TAB_LABELS: Record<(typeof TABS)[number], string> = {
  general: 'Thông tin',
  platforms: 'Nền tảng',
  environments: 'Môi trường',
  keys: 'Khoá',
  connectors: 'Kết nối',
  modules: 'Module',
}

export interface ProjectSettingsProps {
  project: Project
  platforms: ProjectPlatform[]
  environments: Environment[]
  keys: ClientKey[]
  connectors: Connector[]
  modules: ModuleOption[]
  can: {
    manage: boolean
    keys: boolean
    serverKeys: boolean
    connectors: boolean
  }
  isOwner: boolean
  canStoreSecrets: boolean
  actorEmail: string
}

/** Everything about a project that is not a module's */
export function ProjectSettings({
  project,
  platforms,
  environments,
  keys,
  connectors,
  modules,
  can,
  isOwner,
  canStoreSecrets,
  actorEmail,
}: ProjectSettingsProps) {
  const [tab, setTab] = useTabParam(TABS)
  return (
    <>
      <PageHeader
        title='Cài đặt project'
        status={project.isArchived && <Badge>Đã lưu trữ</Badge>}
      />
      <Tabs
        value={tab}
        onValueChange={setTab}
        aria-label='Cài đặt project'
        items={TABS.map((value) => ({ value, label: TAB_LABELS[value] }))}
      >
        <TabPanel value='general'>
          <GeneralTab
            project={project}
            canManage={can.manage}
            isOwner={isOwner}
            actorEmail={actorEmail}
          />
        </TabPanel>
        <TabPanel value='platforms'>
          <PlatformsTab
            project={project}
            platforms={platforms}
            canManage={can.manage}
          />
        </TabPanel>
        <TabPanel value='environments'>
          <EnvironmentsTab
            slug={project.slug}
            environments={environments}
            canManage={can.manage}
            actorEmail={actorEmail}
          />
        </TabPanel>
        <TabPanel value='keys'>
          <KeysTab
            slug={project.slug}
            keys={keys}
            environments={environments}
            canManage={can.keys}
            canMakeServerKey={can.serverKeys}
            actorEmail={actorEmail}
          />
        </TabPanel>
        <TabPanel value='connectors'>
          <ConnectorsTab
            slug={project.slug}
            connectors={connectors}
            environments={environments}
            canManage={can.connectors}
            canStoreSecrets={canStoreSecrets}
            actorEmail={actorEmail}
          />
        </TabPanel>
        <TabPanel value='modules'>
          <ModulesTab
            project={project}
            modules={modules}
            canManage={can.manage}
          />
        </TabPanel>
      </Tabs>
    </>
  )
}
