-- 주택임대차보호법 시행령 제10조·제11조. 시행일은 판본 식별용이다.
-- 첨부본에는 부칙 본문이 없어 담보권별 경과규정 판단은 별도 확인이 필요하다.
CREATE TABLE IF NOT EXISTS courtai.housing_lease_priority_rules (
  effective_from date NOT NULL,
  decree_number integer NOT NULL,
  region_no smallint NOT NULL CHECK (region_no BETWEEN 1 AND 4),
  region_description text NOT NULL,
  deposit_limit_krw bigint NOT NULL CHECK (deposit_limit_krw > 0),
  priority_limit_krw bigint NOT NULL CHECK (priority_limit_krw BETWEEN 1 AND deposit_limit_krw),
  housing_value_cap_ratio numeric(5,4) NOT NULL CHECK (housing_value_cap_ratio > 0 AND housing_value_cap_ratio <= 1),
  prorate_if_over_cap boolean NOT NULL,
  combine_household_deposits boolean NOT NULL,
  source_file text NOT NULL,
  PRIMARY KEY (effective_from, region_no)
);
COMMENT ON COLUMN courtai.housing_lease_priority_rules.deposit_limit_krw IS '제11조 보증금 상한(이하)';
COMMENT ON COLUMN courtai.housing_lease_priority_rules.priority_limit_krw IS '제10조제1항 보증금 중 우선변제 한도';
COMMENT ON COLUMN courtai.housing_lease_priority_rules.housing_value_cap_ratio IS '제10조제2항·제3항 주택가액 대비 한도';
COMMENT ON COLUMN courtai.housing_lease_priority_rules.prorate_if_over_cap IS '제10조제3항 한도 초과 시 각 임차인의 보증금 중 일정액 비율로 안분';
COMMENT ON COLUMN courtai.housing_lease_priority_rules.combine_household_deposits IS '제10조제4항 같은 주택에서 가정공동생활을 하는 임차인은 1인으로 보고 보증금 합산';

WITH regions(no, description) AS (VALUES
  (1, '서울특별시'),
  (2, '「수도권정비계획법」에 따른 과밀억제권역(서울특별시는 제외한다), 세종특별자치시, 용인시, 화성시 및 김포시'),
  (3, '광역시(「수도권정비계획법」에 따른 과밀억제권역에 포함된 지역과 군지역은 제외한다), 안산시, 광주시, 파주시, 이천시 및 평택시'),
  (4, '그 밖의 지역')
), editions(start_date, decree, filename) AS (VALUES
  (DATE '2021-05-11', 31673, '주택임대차보호법 시행령(2021.5.11).pdf'),
  (DATE '2023-02-21', 33254, '주택임대차보호법 시행령(2023.2.21).pdf')
), amounts(decree, no, deposit, priority_amount) AS (VALUES
  (31673, 1, 150000000, 50000000),
  (31673, 2, 130000000, 43000000),
  (31673, 3,  70000000, 23000000),
  (31673, 4,  60000000, 20000000),
  (33254, 1, 165000000, 55000000),
  (33254, 2, 145000000, 48000000),
  (33254, 3,  85000000, 28000000),
  (33254, 4,  75000000, 25000000)
)
INSERT INTO courtai.housing_lease_priority_rules
  (effective_from, decree_number, region_no, region_description, deposit_limit_krw,
   priority_limit_krw, housing_value_cap_ratio, prorate_if_over_cap,
   combine_household_deposits, source_file)
SELECT start_date, decree, no, description, deposit, priority_amount, 0.5, true, true, filename
FROM amounts JOIN editions USING (decree) JOIN regions USING (no)
ON CONFLICT (effective_from, region_no) DO NOTHING;
