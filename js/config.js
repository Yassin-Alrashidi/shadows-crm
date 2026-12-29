/* Shadows CRM settings. Leave the two Supabase values empty to run in on-device demo mode.
   Both values are PUBLIC by design (security lives in the database rules, see sql/schema.sql). */
window.CRM_CONFIG = {
  supabaseUrl: 'https://tqvkxqivvmdynvofnjsa.supabase.co',
  supabaseKey: 'sb_publishable_IKoqQapl_eqYsDRNrHGzaQ_b_2VR_AI',
  annualLeaveDays: 21,
  /* Supabase free plan: 1 GB file storage, 500 MB database (Supabase pricing page, checked 2 Dec 2026). Change here if the plan changes. */
  storageLimitMB: 1024,
  dbLimitMB: 500,
  vapidPublicKey: 'BJF4TEWzBKOUwhrrj49y1RCe-Q2u6g6JeifXZnCMNcrADSsGd67CK8LfPzhLUYhlBMffDPkSY1tfy0NnVUE-TEA',  /* Public Web Push VAPID key (safe to be public). Pair with VAPID_PRIVATE_KEY in Supabase Secrets. */
  adminEmails: []  /* demo mode only; the live admins come from public.admin_emails in the database */
};
