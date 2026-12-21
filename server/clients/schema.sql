CREATE TABLE IF NOT EXISTS client_details(
 companyId INTEGER PRIMARY KEY REFERENCES companies,kind TEXT NOT NULL CHECK(kind IN ('PF','PJ')),alias TEXT NOT NULL,stateRegistration TEXT NOT NULL,
 municipalRegistration TEXT NOT NULL,whatsapp TEXT NOT NULL,website TEXT NOT NULL,sector TEXT NOT NULL,since TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('Ativo','Inativo','Suspenso')),notes TEXT NOT NULL,revision INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS unit_details(
 unitId INTEGER PRIMARY KEY REFERENCES units, headOffice INTEGER NOT NULL, contact TEXT NOT NULL, location TEXT NOT NULL, billing TEXT,service TEXT,revision INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS contacts(
 id INTEGER PRIMARY KEY,companyId INTEGER NOT NULL REFERENCES companies,unitId INTEGER REFERENCES units,userId INTEGER UNIQUE REFERENCES users,
 name TEXT NOT NULL,position TEXT NOT NULL,department TEXT NOT NULL,phone TEXT NOT NULL,whatsapp TEXT NOT NULL,email TEXT NOT NULL,
 financial INTEGER NOT NULL,technical INTEGER NOT NULL,approver INTEGER NOT NULL,canOpen INTEGER NOT NULL,revision INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS contact_company ON contacts(companyId,unitId);
CREATE TABLE IF NOT EXISTS business_files(
 id INTEGER PRIMARY KEY,domain TEXT NOT NULL CHECK(domain IN ('client','logo','contract','receipt')),ownerId INTEGER NOT NULL,companyId INTEGER NOT NULL REFERENCES companies,
 name TEXT NOT NULL,bytes INTEGER NOT NULL,content BLOB NOT NULL,createdAt INTEGER NOT NULL,userId INTEGER NOT NULL REFERENCES users,
 kind TEXT NOT NULL,priorId INTEGER UNIQUE REFERENCES business_files,version INTEGER NOT NULL DEFAULT 1,confidential INTEGER NOT NULL DEFAULT 0,
 units TEXT NOT NULL DEFAULT '[]',shared INTEGER NOT NULL DEFAULT 0,locked INTEGER NOT NULL DEFAULT 0,removed INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX IF NOT EXISTS domain_files ON business_files(domain,ownerId,removed);
CREATE TRIGGER IF NOT EXISTS no_delete_evidence BEFORE DELETE ON business_files BEGIN SELECT RAISE(ABORT,'Evidência protegida'); END;
CREATE TRIGGER IF NOT EXISTS keep_locked_files BEFORE UPDATE ON business_files WHEN OLD.locked=1 BEGIN SELECT RAISE(ABORT,'Documento formalizado'); END;
