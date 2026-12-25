'use client'

import { useState } from 'react'
import { CopyBlock } from '~/components/admin/setup/copy-block'
import { TabPanel, Tabs } from '~/components/admin/ui'
import type { Sample, SampleId } from './samples'

/** The samples, one tab per kind of app. Opens on the kind this project is */
export function IntegrationSamples({
  samples,
  initial,
}: {
  samples: Sample[]
  initial: SampleId
}) {
  const [open, setOpen] = useState<string>(initial)
  return (
    <Tabs
      className='min-w-0'
      value={open}
      onValueChange={setOpen}
      items={samples.map(({ id, label }) => ({ value: id, label }))}
      aria-label='Mã mẫu theo loại app'
    >
      {samples.map(({ id, notes, files }) => (
        <TabPanel key={id} value={id} className='grid gap-6'>
          <ul className='adm-help grid list-disc gap-1 pl-5'>
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
          {files.map(({ label, code }) => (
            <CopyBlock key={label} label={label} text={code} />
          ))}
        </TabPanel>
      ))}
    </Tabs>
  )
}
