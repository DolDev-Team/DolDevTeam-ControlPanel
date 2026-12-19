import { Fragment } from 'react'

const CODE =
  /^(?:bun run|openssl|https:|\.env|\\\$|\$|#|service_role|[A-Z][A-Z0-9]*_)/

/**
 * What a setup sentence quotes: commands, variable names and files, then the
 * English labels of the Supabase and Vercel dashboards.
 */
const TOKEN =
  /(bun run db [\w:-]+(?: <[\w-]+>)?|openssl rand -base64 32|https:\/\/<ref>\.supabase\.co|\b[A-Z][A-Z0-9]*_[A-Z0-9_]*(?:=[a-z]+)?|\.env(?:\.example)?\b|\\\$|\bservice_role\b|(?<=\s)[$#](?=[\s:,])|Project Settings > Environment Variables|Settings > API Keys|SQL Editor|Resume project|Secret key|publishable key|\bRedeploy\b|\bConnect\b|\bRun\b)/

/** Inline code, for anything typed or pasted as written */
export function Code({ children }: { children: string }) {
  return (
    <code className='rounded-[4px] bg-background-alt box-decoration-clone px-1 py-px font-mono text-[12px] leading-[18px] text-foreground [overflow-wrap:anywhere]'>
      {children}
    </code>
  )
}

/** Sets a sentence's commands and names apart, so the eye finds them at once */
export function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split(TOKEN).map((part, index) => {
        if (index % 2 === 0) {
          return <Fragment key={index}>{part}</Fragment>
        }
        return CODE.test(part) ? (
          <Code key={index}>{part}</Code>
        ) : (
          <span key={index} className='font-medium text-foreground'>
            {part}
          </span>
        )
      })}
    </>
  )
}
