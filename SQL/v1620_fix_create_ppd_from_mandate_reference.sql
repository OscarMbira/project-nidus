-- =====================================================================================
-- v1620 — Fix create_ppd_from_mandate(): it called the dropped generate_ppd_reference()
--         (v1360 finding F18)
-- =====================================================================================
-- Problem: v756b moved project_product_descriptions.ppd_reference to Admin ID Generation and
-- dropped generate_ppd_reference(). create_ppd_from_mandate() (v177) still called it, so
-- "create the Project Product Description from the mandate" failed at run time with
-- "function generate_ppd_reference() does not exist".
--
-- Fix: same function, same signature and behaviour, except:
--   - ppd_reference is inserted blank; the AFTER INSERT trigger
--     trg_project_product_descriptions_admin_display_id (v756b) assigns it (rule 16.2);
--   - "mandate not found" uses NOT FOUND (a RECORD compared IS NULL is unreliable).
-- The function still runs with the caller's rights (no SECURITY DEFINER), so the v1619 rules
-- apply: only the project's managers can create the description.
--
-- Safe to re-run.
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.create_ppd_from_mandate(p_mandate_id UUID, p_project_id UUID, p_user_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_ppd_id UUID;
    v_mandate RECORD;
    v_deliverable RECORD;
    v_item_number INTEGER := 1;
BEGIN
    SELECT * INTO v_mandate
    FROM public.project_mandates
    WHERE id = p_mandate_id
      AND is_deleted = false;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Mandate not found';
    END IF;

    -- ppd_reference blank: the Admin ID Generation trigger assigns it after insert (rule 16.2).
    INSERT INTO public.project_product_descriptions (
        project_id, ppd_reference, version_number, product_title, purpose, derivation,
        author_id, owner_id, created_by, updated_by, status
    ) VALUES (
        p_project_id,
        '',
        '1.0',
        v_mandate.mandate_title,
        COALESCE(v_mandate.mandate_description, ''),
        'Derived from Project Mandate: ' || v_mandate.mandate_title,
        p_user_id, p_user_id, p_user_id, p_user_id,
        'draft'
    ) RETURNING id INTO v_ppd_id;

    INSERT INTO public.ppd_derivations (
        ppd_id, derivation_type, derivation_title, derivation_description, mandate_id, display_order, created_by
    ) VALUES (
        v_ppd_id, 'project_mandate', v_mandate.mandate_title, v_mandate.mandate_description, p_mandate_id, 1, p_user_id
    );

    FOR v_deliverable IN
        SELECT * FROM public.mandate_deliverables
        WHERE mandate_id = p_mandate_id
          AND is_deleted = false
        ORDER BY display_order, id
    LOOP
        INSERT INTO public.ppd_composition_items (
            ppd_id, item_number, product_name, product_description, product_type, is_mandatory, created_by, updated_by
        ) VALUES (
            v_ppd_id,
            v_item_number,
            v_deliverable.deliverable_name,
            v_deliverable.deliverable_description,
            COALESCE(v_deliverable.deliverable_type, 'deliverable'),
            COALESCE(v_deliverable.is_in_scope, true),
            p_user_id,
            p_user_id
        );
        v_item_number := v_item_number + 1;
    END LOOP;

    RETURN v_ppd_id;
END;
$$;

COMMENT ON FUNCTION public.create_ppd_from_mandate(UUID, UUID, UUID) IS
  'Creates a Project Product Description pre-populated from the project mandate. v1620: ppd_reference left blank for the Admin ID Generation trigger (generate_ppd_reference() was dropped in v756b).';

GRANT EXECUTE ON FUNCTION public.create_ppd_from_mandate(UUID, UUID, UUID) TO authenticated;

-- Check (read-only): the function no longer mentions generate_ppd_reference.
SELECT proname,
       position('generate_ppd_reference' IN prosrc) = 0 AS no_dropped_call
FROM pg_proc
WHERE proname = 'create_ppd_from_mandate';
