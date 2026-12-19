'use client'

import { ArrowLeft, ExternalLink } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useWatch } from 'react-hook-form'
import type { z } from 'zod'
import { MediaProvider } from '~/components/admin/media/media-context'
import {
  adminFetch,
  Badge,
  Button,
  errorMessage,
  FormSection,
  TabPanel,
  Tabs,
  toast,
  useAdminForm,
} from '~/components/admin/ui'
import { settlePendingFields } from '~/components/admin/ui/pending-fields'
import { itemTitle, tabFields } from '~/lib/content-fields'
import type {
  ContentObject,
  ContentSection,
  ContentTab,
} from '~/lib/content-fields'
import { findDocument } from '~/modules/registry'
import { issuePath } from '~/modules/types'
import type { DocumentDef } from '~/modules/types'
import { ContentFields, ContentScopeProvider } from './content-field'
import {
  countUnder,
  findPageList,
  isPageList,
  readView,
  viewLabel,
  viewOfField,
  writeView,
} from './content-view'
import type { ContentView } from './content-view'
import {
  DocumentFrame,
  documentPath,
  environmentPath,
  saveDraft,
} from './document-frame'
import type { DocumentEditorProps } from './document-frame'
import { PageListSection } from './page-list'

const NO_TABS: ContentTab[] = []

/** Opens the saved draft on the website, in a tab of its own */
function PreviewButton({
  path,
  moduleId,
  page,
  disabled,
}: {
  path: string
  moduleId: string
  page: string
  disabled: boolean
}) {
  const [opening, setOpening] = useState(false)
  const open = async () => {
    // Opened by the click itself: after an await the browser would block it
    const tab = window.open('', '_blank')
    setOpening(true)
    try {
      const { links } = await adminFetch<{
        links: { name: string; url: string }[]
      }>(`${path}/preview`, { body: { module: moduleId, path: page } })
      if (!links[0]) throw new Error('No website to show it on')
      if (tab) {
        tab.opener = null
        tab.location.replace(links[0].url)
      } else {
        toast({
          title: 'Trình duyệt đã chặn tab xem trước',
          description: 'Hãy cho phép trang này mở cửa sổ mới rồi thử lại.',
        })
      }
    } catch (error) {
      tab?.close()
      toast({
        title: 'Chưa xem trước được',
        description: errorMessage(error),
        tone: 'danger',
      })
    } finally {
      setOpening(false)
    }
  }
  return (
    <Button
      variant='ghost'
      loading={opening}
      disabled={disabled}
      onClick={() => void open()}
    >
      <ExternalLink aria-hidden strokeWidth={1.75} />
      Xem trước
    </Button>
  )
}

function Section({
  section,
  parent,
  disabled,
}: {
  section: ContentSection
  parent: string
  disabled: boolean
}) {
  return (
    <FormSection title={section.title} description={section.description}>
      <fieldset disabled={disabled} className='min-w-0'>
        <ContentFields fields={section.fields} parent={parent} />
      </fieldset>
    </FormSection>
  )
}

/**
 * Edits a document of structured content: its tabs and sections come from the manifest,
 * and a list whose rows have pages opens them one at a time, in the same form. Saving
 * keeps a draft; whoever reads the document sees it only once it is published.
 */
export function ContentEditor({
  siteOrigin,
  canUpload,
  canPreview,
  ...editor
}: DocumentEditorProps & {
  siteOrigin: string | null
  canUpload: boolean
  canPreview: boolean
}) {
  const { state, writable } = editor
  const definition = findDocument(
    editor.moduleId,
    editor.documentKey
  ) as DocumentDef
  const tabs = definition.tabs ?? NO_TABS
  const fields = tabFields(tabs)
  const path = documentPath(editor)
  const live = (state.published ?? definition.empty) as ContentObject
  const isLocked = writable.length === 0

  const schema = (
    definition.schema as z.ZodType<ContentObject, z.ZodTypeDef, ContentObject>
  ).superRefine((value, context) => {
    for (const issue of definition.guard?.(live, value) ?? []) {
      context.addIssue({
        code: 'custom',
        path: issuePath(issue.path),
        message: issue.message,
      })
    }
  })

  const f = useAdminForm<ContentObject, ContentObject>({
    schema,
    initial: state.draft as ContentObject,
    updatedAt: state.updatedAt,
    draftKey: `document:${path}`,
    tabOfField: (field) => viewOfField(tabs, field),
    tabLabels: (view, value) => viewLabel(tabs, view, value),
    savedToast: 'Đã lưu bản nháp',
    save: (value, { expectedUpdatedAt }) =>
      saveDraft(path, value, expectedUpdatedAt),
  })
  const values = useWatch({ control: f.form.control }) as ContentObject

  const bodyRef = useRef<HTMLDivElement>(null)
  /** What takes the focus once the view asked for is on the page */
  const focusNext = useRef<string | null>(null)
  useEffect(() => {
    const selector = focusNext.current
    focusNext.current = null
    if (!selector) return
    const target = bodyRef.current?.querySelector<HTMLElement>(selector)
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest' })
  }, [f.activeTab])

  /** An address still being checked belongs to fields that are about to go away */
  const go = async (next: ContentView, focus: string) => {
    const refused = await settlePendingFields(bodyRef.current)
    if (refused) {
      refused.focus()
      return
    }
    focusNext.current = focus
    f.setActiveTab(writeView(next))
  }

  const view = readView(f.activeTab)
  const tab = tabs.find(({ id }) => id === view.tab) ?? tabs[0]
  const list = view.item && findPageList(tab, view.item.list)
  const rows = list ? (values[list.key] as ContentObject[]) : []
  // Undoing an added row takes it away from under its own page
  const item = view.item && rows[view.item.index]
  const liveRow =
    list && item
      ? (live[list.key] as ContentObject[]).find(({ id }) => id === item.id)
      : undefined

  let body
  if (list && view.item && item) {
    const { index, tab: itemTab } = view.item
    const parent = `${list.key}.${index}`
    const about = list.pages.summary?.(item)
    const openTab = (id: string): ContentView => ({
      tab: tab.id,
      item: { list: list.key, index, tab: id },
    })
    const panels = list.pages.tabs.map(({ id, sections }) => (
      <TabPanel key={id} value={id}>
        {sections.map((section) => (
          <Section
            key={section.title}
            section={section}
            parent={parent}
            disabled={isLocked}
          />
        ))}
      </TabPanel>
    ))
    body = (
      <>
        <div className='mb-4 flex flex-wrap items-center gap-x-3 gap-y-2'>
          <Button
            size='sm'
            variant='ghost'
            onClick={() =>
              void go(
                { tab: tab.id, item: null },
                `[data-sort-row="${CSS.escape(String(item.id))}"] [data-open]`
              )
            }
          >
            <ArrowLeft aria-hidden strokeWidth={1.75} />
            {list.label}
          </Button>
          <h2 tabIndex={-1} data-item-title className='adm-section-title'>
            {itemTitle(list, item, index)}
          </h2>
          {about?.badges?.map(({ label, tone }) => (
            <Badge key={label} tone={tone}>
              {label}
            </Badge>
          ))}
        </div>
        {/* Another row is another set of fields: nothing of this one may stay */}
        <Tabs
          key={String(item.id)}
          value={itemTab}
          onValueChange={(id) => f.setActiveTab(writeView(openTab(id)))}
          aria-label={itemTitle(list, item, index)}
          className={list.pages.tabs.length > 1 ? undefined : 'adm-tabs-single'}
          items={list.pages.tabs.map(({ id, label }) => ({
            value: id,
            label,
            errorCount: f.tabErrors[writeView(openTab(id))],
          }))}
        >
          {panels}
        </Tabs>
      </>
    )
  } else {
    body = (
      <Tabs
        value={tab.id}
        onValueChange={f.setActiveTab}
        aria-label={definition.label}
        className={tabs.length > 1 ? undefined : 'adm-tabs-single'}
        items={tabs.map(({ id, label }) => ({
          value: id,
          label,
          errorCount: countUnder(f.tabErrors, id),
        }))}
      >
        {tabs.map(({ id, sections }) => (
          <TabPanel key={id} value={id}>
            {sections.map((section) => {
              const pages = section.fields.find(isPageList)
              if (!pages) {
                return (
                  <Section
                    key={section.title}
                    section={section}
                    parent=''
                    disabled={isLocked}
                  />
                )
              }
              const viewOf = (index: number): ContentView => ({
                tab: id,
                item: { list: pages.key, index, tab: pages.pages.tabs[0].id },
              })
              return (
                <PageListSection
                  key={section.title}
                  title={section.title}
                  description={section.description}
                  field={pages}
                  fields={fields}
                  live={live[pages.key] as ContentObject[]}
                  errorsOf={(index) =>
                    countUnder(f.tabErrors, `${id}:${pages.key}:${index}`)
                  }
                  onOpen={(index) =>
                    void go(viewOf(index), '[data-item-title]')
                  }
                  disabled={isLocked}
                />
              )
            })}
          </TabPanel>
        ))}
      </Tabs>
    )
  }

  const itemPage =
    list && item && item.published !== false
      ? list.pages.path?.(item)
      : undefined
  return (
    <DocumentFrame
      f={f}
      // What is there for the whole document stays off the page of one row
      editor={item ? { ...editor, intro: undefined } : editor}
      actions={
        canPreview && (
          <PreviewButton
            path={environmentPath(editor)}
            moduleId={editor.moduleId}
            page={itemPage ?? definition.previewPath ?? '/'}
            disabled={f.dirty || f.saving}
          />
        )
      }
    >
      <MediaProvider
        value={{ projectSlug: editor.projectSlug, siteOrigin, canUpload }}
      >
        {isLocked && (
          <p className='adm-help mb-4'>
            Vai trò của bạn chỉ xem được phần này.
          </p>
        )}
        <div ref={bodyRef}>
          <ContentScopeProvider value={{ fields, live: liveRow }}>
            {body}
          </ContentScopeProvider>
        </div>
      </MediaProvider>
    </DocumentFrame>
  )
}
