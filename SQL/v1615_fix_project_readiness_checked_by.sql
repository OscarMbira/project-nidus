-- =============================================================================
-- v1615 — Fix: project readiness check / authorisation always failed (found by the v1360 gate, S2)
-- =============================================================================
-- validate_project_readiness stored readiness_checked_by = auth.uid() (the sign-in id), but the column references
-- public.users(id) (the profile id, a different value). Every readiness check therefore failed with
-- "violates foreign key constraint projects_readiness_checked_by_fkey", so no project could be validated or
-- authorised from the Create Project screen (authorise_project calls this function). The function already looks up
-- the profile id (v_user_id); it now stores that. authorise_project then made the same mistake with
-- authorised_by_user_id; fixed the same way. Body otherwise identical to v1492. Idempotent; no data changes.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.validate_project_readiness(p_project_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_project RECORD;
    v_issues JSONB := '[]'::JSONB;
    v_board_members_count INTEGER;
    v_readiness_status VARCHAR(50);
    v_user_id UUID;
BEGIN
    SELECT id INTO v_user_id
    FROM users
    WHERE auth_user_id = auth.uid()
    LIMIT 1;

    SELECT * INTO v_project
    FROM projects
    WHERE id = p_project_id
    AND is_deleted = FALSE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Project not found'
        );
    END IF;

    IF v_project.executive_user_id IS NULL THEN
        v_issues := v_issues || jsonb_build_object('field', 'executive_user_id', 'message', 'Executive/Sponsor must be assigned');
    END IF;

    IF v_project.business_objective IS NULL OR trim(v_project.business_objective) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'business_objective', 'message', 'Business objective is required');
    END IF;

    IF v_project.strategic_alignment IS NULL OR trim(v_project.strategic_alignment) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'strategic_alignment', 'message', 'Strategic alignment is required');
    END IF;

    IF v_project.expected_benefits_summary IS NULL OR trim(v_project.expected_benefits_summary) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'expected_benefits_summary', 'message', 'Expected benefits summary is required');
    END IF;

    IF v_project.benefit_owner_user_id IS NULL THEN
        v_issues := v_issues || jsonb_build_object('field', 'benefit_owner_user_id', 'message', 'Benefit owner must be assigned');
    END IF;

    IF v_project.delivery_methodology IS NULL OR trim(v_project.delivery_methodology) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'delivery_methodology', 'message', 'Delivery methodology is required');
    END IF;

    IF v_project.lifecycle_template IS NULL OR trim(v_project.lifecycle_template) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'lifecycle_template', 'message', 'Lifecycle template is required');
    END IF;

    IF v_project.stage_model IS NULL OR trim(v_project.stage_model) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'stage_model', 'message', 'Stage model is required');
    END IF;

    IF v_project.tolerance_time_days IS NULL AND v_project.tolerance_cost_percentage IS NULL THEN
        v_issues := v_issues || jsonb_build_object('field', 'tolerances', 'message', 'At least one tolerance (time or cost) must be defined');
    END IF;

    IF v_project.budget_amount IS NULL OR v_project.budget_amount <= 0 THEN
        v_issues := v_issues || jsonb_build_object('field', 'budget_amount', 'message', 'Budget amount must be greater than zero');
    END IF;

    IF v_project.budget_type IS NULL OR trim(v_project.budget_type) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'budget_type', 'message', 'Budget type (capex/opex/mixed) is required');
    END IF;

    IF v_project.funding_source IS NULL OR trim(v_project.funding_source) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'funding_source', 'message', 'Funding source is required');
    END IF;

    IF v_project.budget_approval_status IS NULL OR trim(v_project.budget_approval_status) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'budget_approval_status', 'message', 'Budget approval status is required');
    END IF;

    IF v_project.initial_risk_rating IS NULL OR trim(v_project.initial_risk_rating) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'initial_risk_rating', 'message', 'Initial risk rating is required');
    END IF;

    IF v_project.complexity_rating IS NULL OR trim(v_project.complexity_rating) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'complexity_rating', 'message', 'Complexity rating is required');
    END IF;

    IF v_project.mandate_status IS NULL OR trim(v_project.mandate_status) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'mandate_status', 'message', 'Mandate status is required');
    END IF;

    IF v_project.business_case_status IS NULL OR trim(v_project.business_case_status) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'business_case_status', 'message', 'Business case status is required');
    END IF;

    -- v1492: Project Setup initiation pack confirmation
    IF v_project.brief_status IS NULL OR trim(v_project.brief_status) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'brief_status', 'message', 'Brief / Charter status is required');
    END IF;

    IF v_project.pid_status IS NULL OR trim(v_project.pid_status) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'pid_status', 'message', 'PID status is required');
    END IF;

    IF v_project.benefits_review_plan_status IS NULL OR trim(v_project.benefits_review_plan_status) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'benefits_review_plan_status', 'message', 'Benefits Review Plan status is required');
    END IF;

    IF v_project.funding_approval_status IS NULL OR trim(v_project.funding_approval_status) = '' THEN
        v_issues := v_issues || jsonb_build_object('field', 'funding_approval_status', 'message', 'Funding approval status is required');
    END IF;

    IF v_project.board_required = TRUE THEN
        SELECT COUNT(*) INTO v_board_members_count
        FROM project_board_members
        WHERE project_id = p_project_id
        AND is_active = TRUE
        AND is_deleted = FALSE;

        IF v_board_members_count = 0 THEN
            v_issues := v_issues || jsonb_build_object('field', 'board_members', 'message', 'Board members are required when board is enabled');
        END IF;
    END IF;

    IF v_project.planned_start_date IS NOT NULL AND v_project.planned_end_date IS NOT NULL THEN
        IF v_project.planned_end_date < v_project.planned_start_date THEN
            v_issues := v_issues || jsonb_build_object('field', 'planned_end_date', 'message', 'End date must be after start date');
        END IF;
    END IF;

    IF jsonb_array_length(v_issues) = 0 THEN
        v_readiness_status := 'pass';
    ELSE
        v_readiness_status := 'fail';
    END IF;

    UPDATE projects
    SET readiness_status = v_readiness_status,
        readiness_issues = v_issues,
        readiness_checked_at = NOW(),
        readiness_checked_by = v_user_id  -- v1615: the profile id (users.id), not the sign-in id
    WHERE id = p_project_id;

    PERFORM log_project_action(
        p_project_id,
        'validate_readiness',
        jsonb_build_object(
            'readiness_status', v_readiness_status,
            'issues_count', jsonb_array_length(v_issues),
            'validated_by', v_user_id,
            'project_name', v_project.project_name
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'readiness_status', v_readiness_status,
        'issues', v_issues,
        'issues_count', jsonb_array_length(v_issues)
    );
END;
$$;

-- authorise_project had the same mistake: authorised_by_user_id (references users.id) was set to auth.uid().
CREATE OR REPLACE FUNCTION authorise_project(p_project_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_project RECORD;
    v_readiness_result JSONB;
    v_current_user_id UUID;
    v_is_pmo_admin BOOLEAN;
    v_user_id UUID;
BEGIN
    -- Get current user
    v_current_user_id := auth.uid();

    IF v_current_user_id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'User not authenticated'
        );
    END IF;

    -- Get internal user ID
    SELECT id INTO v_user_id
    FROM users
    WHERE auth_user_id = v_current_user_id
    LIMIT 1;

    -- Check if user is PMO Admin
    SELECT EXISTS(
        SELECT 1
        FROM user_roles ur
        JOIN roles r ON ur.role_id = r.id
        JOIN users u ON ur.user_id = u.id
        WHERE u.auth_user_id = v_current_user_id
        AND r.role_name = 'pmo_admin'
        AND ur.is_active = TRUE
        AND ur.is_deleted = FALSE
        AND r.is_deleted = FALSE
    ) INTO v_is_pmo_admin;

    IF NOT v_is_pmo_admin THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Only PMO Admin can authorise projects'
        );
    END IF;

    -- Get project
    SELECT * INTO v_project
    FROM projects
    WHERE id = p_project_id
    AND is_deleted = FALSE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Project not found'
        );
    END IF;

    -- Check if already authorised
    IF v_project.intake_status = 'authorised' THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Project is already authorised'
        );
    END IF;

    -- Run readiness validation
    v_readiness_result := validate_project_readiness(p_project_id);

    IF (v_readiness_result->>'readiness_status') != 'pass' THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Project does not meet authorisation readiness criteria',
            'readiness_result', v_readiness_result
        );
    END IF;

    -- Authorise project
    UPDATE projects
    SET intake_status = 'authorised',
        authorised_by_user_id = v_user_id,  -- v1615: the profile id (users.id), not the sign-in id
        authorised_at = NOW(),
        updated_at = NOW(),
        updated_by = v_user_id
    WHERE id = p_project_id;

    -- Log action
    PERFORM log_project_action(
        p_project_id,
        'authorise',
        jsonb_build_object(
            'previous_status', v_project.intake_status,
            'new_status', 'authorised',
            'authorised_by', v_user_id,
            'authorised_at', NOW(),
            'project_name', v_project.project_name
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Project authorised successfully',
        'project_id', p_project_id,
        'authorised_at', NOW()
    );
END;
$$;

COMMENT ON FUNCTION public.validate_project_readiness(UUID) IS
  'Validates project authorisation readiness (v156 + v1492 Brief/PID/BRP document statuses; v1615 readiness_checked_by = users.id)';

NOTIFY pgrst, 'reload schema';

-- ── Check (read-only): the stored checker must be a profile id ───────────────
SELECT count(*) AS readiness_checks_by_unknown_profile
  FROM public.projects p
 WHERE p.readiness_checked_by IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p.readiness_checked_by);
