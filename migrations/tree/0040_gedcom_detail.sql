-- Standard structures with no editable equivalent in the tree. Each owner and each shared
-- record is a separate row, so a large GEDCOM need not fit in one D1 value.
CREATE TABLE gedcom_detail (
  batch TEXT NOT NULL,
  ref TEXT NOT NULL,
  person TEXT REFERENCES person(id) ON DELETE CASCADE,
  source TEXT REFERENCES source(id) ON DELETE CASCADE,
  partner TEXT REFERENCES partnership(id) ON DELETE CASCADE,
  payload TEXT NOT NULL,
  PRIMARY KEY (batch, ref)
);
CREATE INDEX gedcom_person ON gedcom_detail(person);
CREATE INDEX gedcom_source ON gedcom_detail(source);
CREATE INDEX gedcom_partner ON gedcom_detail(partner);

-- A shared note, repository or multimedia record can serve more than one person.
-- Drop the records no longer reachable after an owner goes away, including cycles.
CREATE TRIGGER gedcom_prune AFTER DELETE ON gedcom_detail
WHEN OLD.person IS NOT NULL OR OLD.source IS NOT NULL OR OLD.partner IS NOT NULL
BEGIN
  DELETE FROM gedcom_detail WHERE batch = OLD.batch AND person IS NULL AND source IS NULL AND partner IS NULL
    AND ref NOT IN (
      WITH RECURSIVE live(ref) AS (
        SELECT ref FROM gedcom_detail WHERE batch = OLD.batch AND (person IS NOT NULL OR source IS NOT NULL OR partner IS NOT NULL)
        UNION
        SELECT j.value FROM live JOIN gedcom_detail AS d ON d.batch = OLD.batch AND d.ref = live.ref,
          json_tree(d.payload) AS j WHERE j.key = 'value' AND j.type = 'text' AND j.value GLOB '@*@'
      )
      SELECT ref FROM live
    );
END;
