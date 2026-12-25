import {
  Boxes,
  Code2,
  Flag,
  FolderOpen,
  Gauge,
  Globe2,
  History,
  KeyRound,
  LayoutDashboard,
  Megaphone,
  Package,
  Power,
  Server,
  Settings2,
  SlidersHorizontal,
  Table2,
  UserCog,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { NavIcon } from './nav'

/** What each name in a manifest or the navigation draws */
export const NAV_ICONS: Record<NavIcon, LucideIcon> = {
  projects: Boxes,
  project: Package,
  overview: LayoutDashboard,
  settings: Settings2,
  operators: UserCog,
  activity: History,
  system: Server,
  sliders: SlidersHorizontal,
  website: Globe2,
  people: Users,
  table: Table2,
  gauge: Gauge,
  power: Power,
  flag: Flag,
  megaphone: Megaphone,
  key: KeyRound,
  files: FolderOpen,
  code: Code2,
}
