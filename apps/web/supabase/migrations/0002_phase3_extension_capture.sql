-- =============================================================================
-- Phase 3 schema addition — Chrome extension capture
-- Apply after 0001_phase1_schema.sql (Supabase SQL editor).
--
-- The adapter version that produced a capture is stored so a broken site
-- layout can be traced to the extension release that captured it.
-- =============================================================================

alter table jobs add column adapter_version text;
