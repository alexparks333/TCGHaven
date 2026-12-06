import type { Metadata } from 'next'
import { Suspense } from 'react'
import AuthActionPage from '@/components/auth/AuthActionPage'

export const metadata: Metadata = { title: 'Reset your password · TCGHaven' }

export default function Page() {
  return <Suspense><AuthActionPage /></Suspense>
}
