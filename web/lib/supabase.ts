import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost:54321';
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'missing-anon-key';

// The anon key is public by design; Row Level Security in the database enforces access.
export const supabase = createClient(url, anon);
