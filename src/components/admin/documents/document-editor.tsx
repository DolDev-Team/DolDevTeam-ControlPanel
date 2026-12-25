'use client'

import { useWatch } from 'react-hook-form'
import type { Control } from 'react-hook-form'
import {
  FormSection,
  TabPanel,
  Tabs,
  useAdminForm,
} from '~/components/admin/ui'
import type {
  FieldDef,
  FieldValue,
  Layered,
  LayeredFormValues,
  LayeredSchema,
} from '~/lib/fields'
import { toFormValues } from '~/lib/fields'
import { PLATFORM_LABELS, layerLabel } from '~/lib/platforms'
import type { Layer, Platform } from '~/lib/platforms'
import { findDocument } from '~/modules/registry'
import type { DocumentDef } from '~/modules/types'
import { ConfigField } from './config-field'
import { DocumentFrame, documentPath, saveDraft } from './document-frame'
import type { DocumentEditorProps } from './document-frame'

const NO_FIELDS: FieldDef[] = []

/** The fields of one layer. A platform shows the common value where it has none */
function LayerFields({
  fields,
  layer,
  control,
  disabled,
}: {
  fields: FieldDef[]
  layer: Layer
  control: Control<LayeredFormValues, unknown, LayeredFormValues>
  disabled: boolean
}) {
  const base = useWatch({ control, name: 'base' })
  const inheritedOf = (key: string): FieldValue | null => {
    const value = base[key]
    return value === undefined || Number.isNaN(value) ? null : value
  }
  return (
    <>
      {fields.map((field) => (
        <ConfigField
          key={field.key}
          field={field}
          name={
            layer === 'base'
              ? `base.${field.key}`
              : `overrides.${layer}.${field.key}`
          }
          inherited={layer === 'base' ? undefined : inheritedOf(field.key)}
          disabled={disabled}
        />
      ))}
    </>
  )
}

/**
 * Edits a document made of declared fields: one tab for the value every platform
 * shares, one per platform for what differs there. Saving keeps a draft; apps see it
 * only once it is published. A module whose documents have fields needs no screen of
 * its own.
 */
export function DocumentEditor({
  platforms,
  ...editor
}: DocumentEditorProps & { platforms: Platform[] }) {
  const { state, writable } = editor
  const definition = findDocument(
    editor.moduleId,
    editor.documentKey
  ) as DocumentDef
  const fields = definition.fields ?? NO_FIELDS
  const path = documentPath(editor)

  const layers: Layer[] = ['base', ...platforms]

  const f = useAdminForm<LayeredFormValues, LayeredFormValues>({
    // Back to the form's own shape, so an emptied box reads as unchanged after a save
    schema: (definition.schema as unknown as LayeredSchema).transform((value) =>
      toFormValues(fields, platforms, value)
    ),
    initial: toFormValues(fields, platforms, state.draft as Layered),
    updatedAt: state.updatedAt,
    draftKey: `document:${path}`,
    tabOfField: (field) => /^overrides\.(\w+)/.exec(field)?.[1] ?? 'base',
    tabLabels: Object.fromEntries(
      layers.map((layer) => [layer, layerLabel(layer)])
    ),
    savedToast: 'Đã lưu bản nháp',
    save: (value, { expectedUpdatedAt }) =>
      saveDraft(path, value, expectedUpdatedAt),
  })
  const overrides = useWatch({ control: f.form.control, name: 'overrides' })

  return (
    <DocumentFrame f={f} editor={editor}>
      <Tabs
        value={f.activeTab}
        onValueChange={f.setActiveTab}
        aria-label='Nền tảng'
        items={layers.map((layer) => {
          const filled =
            layer === 'base'
              ? 0
              : Object.values(overrides[layer] ?? {}).filter(
                  (value) => value !== null && value !== undefined
                ).length
          return {
            value: layer,
            label: filled
              ? `${layerLabel(layer)} · ${filled} khác`
              : layerLabel(layer),
            errorCount: f.tabErrors[layer],
          }
        })}
      >
        {layers.map((layer) => {
          const locked = !writable.includes(layer)
          let about =
            layer === 'base'
              ? 'Dùng cho mọi nền tảng không đặt giá trị riêng.'
              : `Chỉ điền những gì ${PLATFORM_LABELS[layer]} cần khác. Ô để trống theo giá trị chung.`
          if (locked) about = 'Vai trò của bạn chỉ xem được phần này.'
          return (
            <TabPanel key={layer} value={layer}>
              <FormSection title={layerLabel(layer)} description={about}>
                <LayerFields
                  fields={fields}
                  layer={layer}
                  control={f.form.control}
                  disabled={locked}
                />
              </FormSection>
            </TabPanel>
          )
        })}
      </Tabs>
    </DocumentFrame>
  )
}
