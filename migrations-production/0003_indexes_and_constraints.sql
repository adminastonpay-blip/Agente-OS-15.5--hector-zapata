-- ASTON OS 15.5 production D1 migration 0003
-- Query indexes for canonical and runtime D1 consumers. All are idempotent.
CREATE INDEX IF NOT EXISTS idx_documents_tenant_created ON documents(tenant, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_tenant_index_status_created ON documents(tenant, index_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_msg_sess ON messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_obj_tenant ON objects(tenant, type_id);
CREATE INDEX IF NOT EXISTS idx_link_tenant_from ON links(tenant, from_id, type);
CREATE INDEX IF NOT EXISTS idx_link_tenant_to ON links(tenant, to_id, type);
CREATE INDEX IF NOT EXISTS idx_lin_tenant_obj_ts ON lineage_events(tenant, object_id, ts DESC);
CREATE INDEX IF NOT EXISTS idx_ext_cert_tenant ON extraction_certificates(tenant, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ext_cert_hash ON extraction_certificates(input_hash);
CREATE INDEX IF NOT EXISTS idx_otv_active ON object_type_versions(tenant, type_id, status);
CREATE INDEX IF NOT EXISTS idx_contracts_tenant ON data_contracts(tenant, source);
CREATE INDEX IF NOT EXISTS idx_quarantine_tenant ON quarantine_objects(tenant, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_access_policies_tenant ON access_policies(tenant, role, object_type, action);
CREATE INDEX IF NOT EXISTS idx_access_decisions_tenant ON access_decisions(tenant, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_decisions_tenant ON decisions(tenant, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_decision_evidence ON decision_evidence(decision_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_decision_feedback ON decision_feedback(decision_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_plans_tenant ON agent_plans(tenant, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_actions_plan ON agent_actions(plan_id, created_at);
CREATE INDEX IF NOT EXISTS idx_agent_plan_approvals_lookup
  ON agent_plan_approvals(tenant, plan_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_plan_approvals_actor
  ON agent_plan_approvals(tenant, approver_actor, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_economy_ledger_tenant_ts ON economy_ledger(tenant, ts DESC);
CREATE INDEX IF NOT EXISTS idx_decision_ledger_tenant_ts ON decision_ledger(tenant, ts DESC);
CREATE INDEX IF NOT EXISTS idx_risk_envelopes_v2_tenant_updated ON risk_envelopes_v2(tenant, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_risk_envelopes_legacy_tenant_agent ON risk_envelopes(tenant, agent_id);
CREATE INDEX IF NOT EXISTS idx_risk_assessments_tenant_created ON risk_assessments(tenant, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_code_certs_tenant_status_ts ON code_certs(tenant, status, ts DESC);
CREATE INDEX IF NOT EXISTS idx_decision_packages_tenant_created ON decision_packages(tenant, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_decision_certificates_tenant_issued ON decision_certificates(tenant, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_passports_tenant_trust ON agent_passports(tenant, trust_score DESC);
CREATE INDEX IF NOT EXISTS idx_micro_tools_tenant_created ON micro_tools(tenant, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_defense_incidents_tenant_updated ON defense_incidents(tenant, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_risk_policies_tenant_issued ON risk_policies(tenant, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_constitutions_tenant_created ON agent_constitutions(tenant, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_decision_certificate_issuance_tenant_status ON decision_certificate_issuance(tenant, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_decision_certificate_outbox_tenant_status ON decision_certificate_outbox(tenant, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_durable_decision_packages_tenant_status ON durable_decision_packages(tenant, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_decision_certificate_reservations_tenant_decision ON decision_certificate_reservations(tenant, decision_id, status);
CREATE INDEX IF NOT EXISTS idx_decision_certificate_reservation_events_tenant_decision ON decision_certificate_reservation_events(tenant, decision_id, created_at DESC);
