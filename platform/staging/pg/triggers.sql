-- Activate only after importing historical transactions. Never reissue a welcome grant during import.
CREATE FUNCTION welcome_on_completion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO credits(player,id,amount,at)
    SELECT player,'welcome/first',100,NEW.at FROM participants
    WHERE player=NEW.player AND inviter IS NOT NULL AND linked<=NEW.at
      AND EXISTS(SELECT 1 FROM picks WHERE player=NEW.player AND id='world-'||substr(NEW.id,10)||'#0')
    ON CONFLICT(player,id) DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER welcome_on_completion AFTER INSERT ON credits FOR EACH ROW
  WHEN (NEW.id LIKE 'complete/%') EXECUTE FUNCTION welcome_on_completion();
CREATE FUNCTION record_first_visit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO ops_first VALUES(NEW.player,NEW.day) ON CONFLICT DO NOTHING;
  DELETE FROM ops_visits WHERE (day,player) IN
    (SELECT day,player FROM ops_visits WHERE day < (NEW.day::date-30)::text LIMIT 64);
  RETURN NEW;
END $$;
CREATE TRIGGER ops_on_visit AFTER INSERT ON ops_visits FOR EACH ROW EXECUTE FUNCTION record_first_visit();
