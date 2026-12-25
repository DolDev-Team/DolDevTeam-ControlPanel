'use client'

import Link from 'next/link'
import { useSyncExternalStore } from 'react'
import { CopyBlock } from '~/components/admin/setup/copy-block'
import { FormSection } from '~/components/admin/ui'

const subscribeNever = () => () => {}

/** How a build machine takes the variables. The key stays out of the command and its log */
export function CiCommand({
  environmentName,
  keysHref,
}: {
  environmentName: string
  keysHref: string
}) {
  const origin = useSyncExternalStore(
    subscribeNever,
    () => window.location.origin,
    () => 'https://dia-chi-trang-quan-tri'
  )
  return (
    <FormSection
      title='Lấy biến khi dựng app'
      description={`Máy dựng app nhận biến dùng chung và biến riêng của ${environmentName}, theo môi trường của khoá.`}
    >
      <CopyBlock
        label='Lệnh cho máy dựng app'
        text={[
          '# DOL_PANEL_KEY là khoá máy chủ (csk_…), lưu trong phần secret của CI',
          'curl --fail --silent --show-error \\',
          '  --header "Authorization: Bearer $DOL_PANEL_KEY" \\',
          `  "${origin}/api/v1/variables?format=dotenv" --output .env.ci`,
          'set -a && . ./.env.ci && set +a',
        ].join('\n')}
      >
        <p className='adm-help'>
          Tạo khoá loại Máy chủ cho môi trường này ở{' '}
          <Link href={keysHref} className='adm-link'>
            Cài đặt project, thẻ Khoá
          </Link>
          . Ai có khoá này đọc được mọi giá trị ở trên, nên đừng đặt nó trong
          app và đừng đưa .env.ci vào git. Bỏ <code>?format=dotenv</code> để
          nhận JSON.
        </p>
      </CopyBlock>
    </FormSection>
  )
}
