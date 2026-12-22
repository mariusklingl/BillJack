-- R-NUM-04 / R-NUM-05: the next number of a range can only grow – once the range has handed out
-- a number. Before that, the start value may be set freely (a move from another program begins
-- below the default). The count of handed-out numbers itself never goes back.
CREATE OR REPLACE FUNCTION billjack_number_sequences_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id OR NEW.type IS DISTINCT FROM OLD.type THEN
    RAISE EXCEPTION 'number_sequences: workspace and type cannot change' USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.issued_count < OLD.issued_count THEN
    RAISE EXCEPTION 'number_sequences: issued_count can only grow (R-NUM-04)' USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.next_value < OLD.next_value AND (OLD.issued_count > 0 OR NEW.issued_count > 0) THEN
    RAISE EXCEPTION 'number_sequences: next_value can only grow (R-NUM-04)' USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
