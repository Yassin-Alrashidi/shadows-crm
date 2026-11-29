/* Shadows CRM settings. Leave the two Supabase values empty to run in on-device demo mode.
   Both values are PUBLIC by design (security lives in the database rules, see sql/schema.sql). */
window.CRM_CONFIG = {
  supabaseUrl: 'https://tqvkxqivvmdynvofnjsa.supabase.co',
  supabaseKey: 'sb_publishable_IKoqQapl_eqYsDRNrHGzaQ_b_2VR_AI',
  annualLeaveDays: 21,
  adminEmails: []  /* demo mode only; the live admins come from public.admin_emails in the database */
};
