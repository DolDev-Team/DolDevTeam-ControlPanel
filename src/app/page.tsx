import { redirect } from 'next/navigation'

/** The panel is all there is here */
export default function RootPage() {
  redirect('/admin')
}
