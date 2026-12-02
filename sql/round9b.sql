alter policy "ar read admin" on public.account_requests using (public.is_member() and (is_admin()));
alter policy "alog read admin" on public.activity_log using (public.is_member() and (is_admin()));
alter policy "assets delete" on public.assets using (public.is_member() and ((is_admin() OR ((user_id = auth.uid()) AND (scope = 'client'::text)))));
alter policy "assets insert" on public.assets with check (public.is_member() and ((is_member() AND (user_id = auth.uid()) AND ((scope = 'client'::text) OR is_admin()))));
alter policy "assets read" on public.assets using (public.is_member() and ((is_member() AND ((scope = 'client'::text) OR is_admin()))));
alter policy "attendance insert" on public.attendance with check (public.is_member() and ((user_id = auth.uid())));
alter policy "attendance read" on public.attendance using (public.is_member() and (((user_id = auth.uid()) OR is_manager())));
alter policy "attendance update" on public.attendance using (public.is_member() and ((user_id = auth.uid())));
alter policy "bc insert" on public.broadcasts with check (public.is_member() and ((is_manager() AND (from_user = auth.uid()))));
alter policy "bc read" on public.broadcasts using (public.is_member() and (is_member()));
alter policy "chat insert" on public.chat_messages with check (public.is_member() and ((is_member() AND (sender = auth.uid()) AND (((NOT is_admin()) AND (thread_user = auth.uid())) OR (is_admin() AND (thread_user <> auth.uid()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = chat_messages.thread_user) AND (p.role <> 'admin'::text)))))))));
alter policy "chat read" on public.chat_messages using (public.is_member() and ((is_member() AND ((thread_user = auth.uid()) OR is_admin()))));
alter policy "cm delete" on public.client_materials using (public.is_member() and (is_admin()));
alter policy "cm insert" on public.client_materials with check (public.is_member() and ((is_admin() AND (user_id = auth.uid()))));
alter policy "cm read" on public.client_materials using (public.is_member() and (is_member()));
alter policy "cm update" on public.client_materials using (public.is_member() and (is_admin())) with check (public.is_member() and (is_admin()));
alter policy "cm delete" on public.client_members using (public.is_member() and (is_manager()));
alter policy "cm read" on public.client_members using (public.is_member() and (is_member()));
alter policy "cm write" on public.client_members with check (public.is_member() and (is_manager()));
alter policy "cn delete" on public.client_notes using (public.is_member() and ((is_manager() OR (user_id = auth.uid()))));
alter policy "cn read" on public.client_notes using (public.is_member() and (is_member()));
alter policy "cn write" on public.client_notes with check (public.is_member() and ((is_member() AND (user_id = auth.uid()))));
alter policy "clients delete" on public.clients using (public.is_member() and (is_manager()));
alter policy "clients insert" on public.clients with check (public.is_member() and (is_admin()));
alter policy "clients read" on public.clients using (public.is_member() and (is_member()));
alter policy "clients update" on public.clients using (public.is_member() and (is_member()));
alter policy "ci delete" on public.content_items using (public.is_member() and (((user_id = auth.uid()) OR is_manager())));
alter policy "ci read" on public.content_items using (public.is_member() and (true));
alter policy "ci update" on public.content_items using (public.is_member() and (true)) with check (public.is_member() and (true));
alter policy "ci write" on public.content_items with check (public.is_member() and ((user_id = auth.uid())));
alter policy "decisions insert" on public.decisions with check (public.is_member() and ((is_manager() AND (decided_by = auth.uid()))));
alter policy "decisions read" on public.decisions using (public.is_member() and ((is_manager() OR (subject_user = auth.uid()))));
alter policy "expenses insert" on public.expenses with check (public.is_member() and ((is_member() AND (user_id = auth.uid()) AND (status = 'pending'::text))));
alter policy "expenses read" on public.expenses using (public.is_member() and ((is_member() AND ((user_id = auth.uid()) OR is_manager()))));
alter policy "expenses update" on public.expenses using (public.is_member() and ((is_manager() OR ((user_id = auth.uid()) AND (status = 'pending'::text))))) with check (public.is_member() and ((is_manager() OR ((user_id = auth.uid()) AND (status = ANY (ARRAY['pending'::text, 'cancelled'::text]))))));
alter policy "inv delete" on public.invoices using (public.is_member() and (is_manager()));
alter policy "inv read" on public.invoices using (public.is_member() and (is_manager()));
alter policy "inv update" on public.invoices using (public.is_member() and (is_manager())) with check (public.is_member() and (is_manager()));
alter policy "inv write" on public.invoices with check (public.is_member() and ((is_manager() AND (user_id = auth.uid()))));
alter policy "join_insert" on public.join_responses with check (public.is_member() and (true));
alter policy "leaves insert" on public.leaves with check (public.is_member() and (((user_id = auth.uid()) AND (status = 'pending'::text))));
alter policy "leaves read" on public.leaves using (public.is_member() and (((user_id = auth.uid()) OR is_manager())));
alter policy "leaves update" on public.leaves using (public.is_member() and ((is_manager() OR ((user_id = auth.uid()) AND (status = 'pending'::text))))) with check (public.is_member() and ((is_manager() OR ((user_id = auth.uid()) AND (status = ANY (ARRAY['pending'::text, 'cancelled'::text]))))));
alter policy "mn delete" on public.meeting_notes using (public.is_member() and (((user_id = auth.uid()) OR is_manager())));
alter policy "mn read" on public.meeting_notes using (public.is_member() and (true));
alter policy "mn update" on public.meeting_notes using (public.is_member() and (true)) with check (public.is_member() and (true));
alter policy "mn write" on public.meeting_notes with check (public.is_member() and ((user_id = auth.uid())));
alter policy "notif insert" on public.notifications with check (public.is_member() and ((actor = auth.uid())));
alter policy "notif read" on public.notifications using (public.is_member() and ((user_id = auth.uid())));
alter policy "notif update" on public.notifications using (public.is_member() and ((user_id = auth.uid())));
alter policy "pay delete" on public.payroll using (public.is_member() and (is_admin()));
alter policy "pay insert" on public.payroll with check (public.is_member() and (is_admin()));
alter policy "pay read" on public.payroll using (public.is_member() and (((user_id = auth.uid()) OR is_admin())));
alter policy "pay update" on public.payroll using (public.is_member() and (is_admin())) with check (public.is_member() and (is_admin()));
alter policy "profiles read" on public.profiles using (public.is_member() and (is_member()));
alter policy "profiles update" on public.profiles using (public.is_member() and (((id = auth.uid()) OR is_manager()))) with check (public.is_member() and (((id = auth.uid()) OR is_manager())));
alter policy "resign insert" on public.resignations with check (public.is_member() and (((user_id = auth.uid()) AND (status = 'pending'::text))));
alter policy "resign read" on public.resignations using (public.is_member() and (((user_id = auth.uid()) OR is_manager())));
alter policy "resign update" on public.resignations using (public.is_member() and ((is_manager() OR ((user_id = auth.uid()) AND (status = 'pending'::text))))) with check (public.is_member() and ((is_manager() OR ((user_id = auth.uid()) AND (status = ANY (ARRAY['pending'::text, 'withdrawn'::text]))))));
alter policy "ret delete" on public.retainers using (public.is_member() and (is_manager()));
alter policy "ret read" on public.retainers using (public.is_member() and (true));
alter policy "ret update" on public.retainers using (public.is_member() and (is_manager())) with check (public.is_member() and (is_manager()));
alter policy "ret write" on public.retainers with check (public.is_member() and (is_manager()));
alter policy "stars delete" on public.stars using (public.is_member() and (is_manager()));
alter policy "stars insert" on public.stars with check (public.is_member() and (is_manager()));
alter policy "stars read" on public.stars using (public.is_member() and (is_member()));
alter policy "ack insert" on public.task_ack with check (public.is_member() and ((user_id = auth.uid())));
alter policy "ack read" on public.task_ack using (public.is_member() and (is_member()));
alter policy "task comments insert" on public.task_comments with check (public.is_member() and (((user_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM tasks t
  WHERE ((t.id = task_comments.task_id) AND (t.team OR (t.created_by = auth.uid()) OR (t.assigned_to = auth.uid()) OR is_manager())))))));
alter policy "task comments read" on public.task_comments using (public.is_member() and ((EXISTS ( SELECT 1
   FROM tasks t
  WHERE ((t.id = task_comments.task_id) AND (t.team OR (t.created_by = auth.uid()) OR (t.assigned_to = auth.uid()) OR is_manager()))))));
alter policy "tasks delete" on public.tasks using (public.is_member() and (is_admin()));
alter policy "tasks insert" on public.tasks with check (public.is_member() and ((is_admin() AND (created_by = auth.uid()))));
alter policy "tasks read" on public.tasks using (public.is_member() and ((team OR (created_by = auth.uid()) OR (assigned_to = auth.uid()) OR is_manager())));
alter policy "tasks update" on public.tasks using (public.is_member() and ((is_admin() OR (is_member() AND (assigned_to = auth.uid()))))) with check (public.is_member() and ((is_admin() OR (is_member() AND (assigned_to = auth.uid())))));
alter policy "te delete" on public.time_entries using (public.is_member() and (((user_id = auth.uid()) OR is_manager())));
alter policy "te read" on public.time_entries using (public.is_member() and (((user_id = auth.uid()) OR is_manager())));
alter policy "te update" on public.time_entries using (public.is_member() and ((user_id = auth.uid()))) with check (public.is_member() and ((user_id = auth.uid())));
alter policy "te write" on public.time_entries with check (public.is_member() and ((user_id = auth.uid())));
alter policy "voice insert" on public.voice_notes with check (public.is_member() and (((user_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM tasks t
  WHERE ((t.id = voice_notes.task_id) AND (t.team OR (t.created_by = auth.uid()) OR (t.assigned_to = auth.uid()) OR is_manager())))))));
alter policy "voice read" on public.voice_notes using (public.is_member() and ((EXISTS ( SELECT 1
   FROM tasks t
  WHERE ((t.id = voice_notes.task_id) AND (t.team OR (t.created_by = auth.uid()) OR (t.assigned_to = auth.uid()) OR is_manager()))))));