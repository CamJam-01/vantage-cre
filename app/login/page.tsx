import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUserProfile } from '@/lib/users/roles';
import { LoginForm } from './login-form';

type PageProps = {
  searchParams: Promise<{ account?: string | string[] }>;
};

export default async function LoginPage({ searchParams }: PageProps) {
  const supabase = await createClient();
  // A valid Auth session without an app profile must be able to reach sign-in.
  if (await getCurrentUserProfile(supabase)) redirect('/search');

  const { account } = await searchParams;
  return <LoginForm accountUnavailable={account === 'unavailable'} />;
}
