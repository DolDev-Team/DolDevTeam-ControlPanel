import type { ReactNode } from 'react'
import type { ProjectPage } from '~/server/auth/guard'
import type { Environment } from '~/server/repositories/projects'
import { AppDataModulePage } from './app-data/page'
import { AppUsersModulePage } from './app-users/page'
import { CustomConfigModulePage } from './custom-config/page'
import { DocumentsModulePage } from './documents-page'
import type { ModuleManifest } from './types'
import { WebsiteModulePage } from './website/page'

export interface ModulePageProps extends ProjectPage {
  module: ModuleManifest
  environment: Environment
  /** What follows the module's id in the address */
  segments: string[]
  /** What follows the question mark, without the environment */
  query: Record<string, string>
}

type ModulePage = (props: ModulePageProps) => ReactNode | Promise<ReactNode>

/**
 * The screen of each module, by its id. DocumentsModulePage draws any module from its
 * documents, so most need nothing written here but a line.
 */
export const MODULE_PAGES: Record<string, ModulePage> = {
  'remote-config': DocumentsModulePage,
  website: WebsiteModulePage,
  'app-users': AppUsersModulePage,
  'app-data': AppDataModulePage,
  'custom-config': CustomConfigModulePage,
}
