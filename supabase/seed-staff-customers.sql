-- Rootz Hair Co. — seed STAFF and CUSTOMER for Supabase SQL Editor
-- Column names match js/data.js / PROJECT_BRIEF.md (PascalCase).
-- CUSTOMER.IsArchived is a locally-added field (not on the team ERD).
-- If that column does not exist yet, drop IsArchived from the INSERT list.

INSERT INTO "STAFF" (
  "StaffID",
  "FirstName",
  "LastName",
  "Role",
  "Email",
  "Phone",
  "IsActive"
) VALUES
  ('STAFF-001', 'Rachel', 'Carey-Walker', 'Owner', 'rachel@rootzhairco.co.za', '0820001001', true),
  ('STAFF-002', 'Lindiwe', 'Sithole', 'Assistant', 'lindiwe@rootzhairco.co.za', '0820001002', true);

INSERT INTO "CUSTOMER" (
  "CustomerID",
  "FirstName",
  "LastName",
  "Email",
  "Phone",
  "DateRegistered",
  "Notes",
  "LoyaltyPoints",
  "IsArchived"
) VALUES
  (
    'CUST-001',
    'Nomsa',
    'Khumalo',
    'nomsa.khumalo@email.com',
    '0821234567',
    '2025-11-04',
    'Prefers early morning slots. Sensitive scalp.',
    35,
    false
  ),
  (
    'CUST-002',
    'Johan',
    'van der Merwe',
    'johan.vdm@email.com',
    '0834567890',
    '2026-01-18',
    'Regular 4-weekly cut.',
    18,
    false
  ),
  (
    'CUST-003',
    'Priya',
    'Naidoo',
    'priya.naidoo@email.com',
    '0718893344',
    '2025-08-22',
    'Bridal client — September wedding.',
    85,
    false
  ),
  (
    'CUST-004',
    'Zanele',
    'Dube',
    'zanele.dube@email.com',
    '0842210099',
    '2026-03-09',
    'Interested in balayage maintenance.',
    0,
    false
  ),
  (
    'CUST-005',
    'Michael',
    'Botha',
    'michael.botha@email.com',
    '0725567188',
    '2026-06-02',
    'Missed last appointment — follow up before rebooking.',
    0,
    false
  );
