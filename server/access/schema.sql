CREATE TABLE IF NOT EXISTS access_profiles(
 id INTEGER PRIMARY KEY, code TEXT UNIQUE, name TEXT NOT NULL UNIQUE COLLATE NOCASE,permissions TEXT NOT NULL CHECK(json_valid(permissions)), revision INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS access_assignments(
 userId INTEGER PRIMARY KEY REFERENCES users, profiles TEXT NOT NULL,allow TEXT NOT NULL,deny TEXT NOT NULL,companies TEXT,units TEXT,revision INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS service_identities(
 name TEXT PRIMARY KEY, permissions TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS business_audit(
 id INTEGER PRIMARY KEY AUTOINCREMENT,at INTEGER NOT NULL,userId INTEGER REFERENCES users,profiles TEXT NOT NULL,permission TEXT NOT NULL,
 companyId INTEGER REFERENCES companies,contractId INTEGER,units TEXT NOT NULL,event TEXT NOT NULL,ip TEXT NOT NULL,
 previous TEXT,following TEXT,reason TEXT NOT NULL,requester INTEGER,approver INTEGER,result TEXT NOT NULL,origin TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS audit_target ON business_audit(contractId,companyId,at);
CREATE TRIGGER IF NOT EXISTS immutable_audit BEFORE UPDATE ON business_audit BEGIN SELECT RAISE(ABORT,'Auditoria imutável'); END;
CREATE TRIGGER IF NOT EXISTS keep_audit BEFORE DELETE ON business_audit BEGIN SELECT RAISE(ABORT,'Auditoria imutável'); END;
CREATE TABLE IF NOT EXISTS review_rules(
 category TEXT PRIMARY KEY,policy TEXT NOT NULL,revision INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS reviews(
 id INTEGER PRIMARY KEY,ref TEXT NOT NULL,category TEXT NOT NULL,requester INTEGER NOT NULL REFERENCES users, author INTEGER NOT NULL REFERENCES users,
 approverPermission TEXT NOT NULL,rule TEXT NOT NULL,status TEXT NOT NULL,votes TEXT NOT NULL DEFAULT '[]',at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS review_ref ON reviews(ref,status);
-- Autorização comercial explícita para outras unidades da mesma empresa. Não concede acesso operacional.
CREATE TABLE IF NOT EXISTS portal_contract_units(
 userId INTEGER NOT NULL REFERENCES users,unitId INTEGER NOT NULL REFERENCES units,PRIMARY KEY(userId,unitId)
) STRICT;
