import { describe, expect, test } from 'bun:test'
import { PLATFORMS } from '~/lib/platforms'
import { MODULE_PAGES } from '~/modules/pages'
import { MODULES, findDocument } from '~/modules/registry'
import type { DocumentDef } from '~/modules/types'

/** Rules every module keeps, so adding one only means adding it */

const ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
/** Names apps read in JSON, so any language can have a property called that */
const FIELD_KEY = /^[a-z][A-Za-z0-9]*$/
/** Pages a project has without any module */
const TAKEN_PATHS = ['settings']

function unique(names: string[]) {
  expect(names).toEqual([...new Set(names)])
}

describe('the registry', () => {
  test('every module has a page, and every page a module', () => {
    expect(Object.keys(MODULE_PAGES).sort()).toEqual(
      MODULES.map(({ id }) => id).sort()
    )
  })

  test('ids are usable in addresses and permissions, and not taken', () => {
    unique(MODULES.map(({ id }) => id))
    for (const { id, actions } of MODULES) {
      expect(id).toMatch(ID)
      expect(TAKEN_PATHS).not.toContain(id)
      // Opening the page asks for it
      expect(actions).toContain('read')
    }
  })
})

for (const { id, documents } of MODULES) {
  describe(`module ${id}`, () => {
    const definitions = documents as DocumentDef[]

    test('documents and fields have stable, distinct names', () => {
      unique(definitions.map(({ key }) => key))
      for (const { key, fields = [] } of definitions) {
        expect(key).toMatch(ID)
        expect(findDocument(id, key)?.key).toBe(key)
        unique(fields.map((field) => field.key))
        for (const field of fields) expect(field.key).toMatch(FIELD_KEY)
      }
    })

    test('an empty document is valid and changes nothing', () => {
      for (const { empty, schema, changes } of definitions) {
        expect(schema.safeParse(empty).success).toBe(true)
        expect(changes(empty, empty)).toEqual([])
      }
    })

    test('reading never throws, and gives something that can be compared', () => {
      const broken = [undefined, null, 0, '', [], {}, { base: [] }, { x: 1 }]
      for (const { read, changes, empty } of definitions) {
        for (const value of broken) {
          const layers = changes(empty, read(value)).map(({ layer }) => layer)
          for (const layer of layers)
            expect(['base', ...PLATFORMS]).toContain(layer)
        }
      }
    })
  })
}
