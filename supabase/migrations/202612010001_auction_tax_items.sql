CREATE SCHEMA IF NOT EXISTS courtai;
-- Manual II.7. A property-linked item still requires confirmation for this asset.
CREATE TABLE IF NOT EXISTS courtai.auction_tax_items (
  kind text NOT NULL CHECK (kind IN ('nationalTax','localTax')),
  item text NOT NULL CHECK (btrim(item) <> ''),
  property boolean NOT NULL,
  revision text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (kind,item,revision)
);
CREATE UNIQUE INDEX IF NOT EXISTS auction_tax_items_active ON courtai.auction_tax_items(kind,item) WHERE active;
ALTER TABLE courtai.auction_tax_items ENABLE ROW LEVEL SECURITY;
INSERT INTO courtai.auction_tax_items(kind,item,property,revision) VALUES
('nationalTax','상속세',true,'T1'),
('nationalTax','증여세',true,'T1'),
('nationalTax','종합부동산세',true,'T1'),
('nationalTax','소득세',false,'T1'),
('nationalTax','종합소득세',false,'T1'),
('nationalTax','양도소득세',false,'T1'),
('nationalTax','법인세',false,'T1'),
('nationalTax','부가가치세',false,'T1'),
('nationalTax','근로소득세',false,'T1'),
('localTax','재산세',true,'T1'),
('localTax','지역자원시설세(소방분)',true,'T2'),
('localTax','지방교육세(재산세분)',true,'T2'),
('localTax','취득세',false,'T1'),
('localTax','등록면허세',false,'T1'),
('localTax','지방소득세',false,'T1'),
('localTax','주민세',false,'T1'),
('localTax','지방소비세',false,'T1'),
('localTax','지역자원시설세(특정자원분)',false,'T2'),
('localTax','지역자원시설세(특정시설분)',false,'T2'),
('localTax','지방교육세(취득세분)',false,'T2'),
('localTax','지방교육세(등록면허세분)',false,'T2'),
('localTax','지방교육세(자동차세분)',false,'T2'),
('localTax','지방교육세(기타분)',false,'T2')
ON CONFLICT DO NOTHING;
