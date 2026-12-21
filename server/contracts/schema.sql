CREATE TABLE IF NOT EXISTS catalog(
 id INTEGER PRIMARY KEY,kind TEXT NOT NULL,name TEXT NOT NULL COLLATE NOCASE,description TEXT NOT NULL,data TEXT NOT NULL,active INTEGER NOT NULL,
 companyId INTEGER REFERENCES companies, revision INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS catalog_identity ON catalog(kind,name,ifnull(companyId,0));
CREATE UNIQUE INDEX IF NOT EXISTS default_pricing ON catalog(kind) WHERE kind='prices' AND active=1 AND companyId IS NULL AND json_extract(data,'$.standard')=1;
CREATE TABLE IF NOT EXISTS spot_terms(
 companyId INTEGER PRIMARY KEY REFERENCES companies,priceId INTEGER REFERENCES catalog,terms TEXT,revision INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS commercial_settings(
 name TEXT PRIMARY KEY,value TEXT NOT NULL,revision INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS contracts(
 id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL CHECK(kind IN ('contract','proposal')),companyId INTEGER NOT NULL REFERENCES companies,
 sourceId INTEGER UNIQUE REFERENCES contracts, state TEXT NOT NULL,terms TEXT NOT NULL CHECK(json_valid(terms)),revision INTEGER NOT NULL DEFAULT 1,
 version INTEGER NOT NULL DEFAULT 1,createdBy INTEGER NOT NULL REFERENCES users,createdAt INTEGER NOT NULL,updatedAt INTEGER NOT NULL,
 formal TEXT NOT NULL DEFAULT '{}',published INTEGER NOT NULL DEFAULT 0,scheduled INTEGER NOT NULL DEFAULT 0,discarded INTEGER NOT NULL DEFAULT 0,
 startedOn TEXT,finishedOn TEXT, termRevision INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX IF NOT EXISTS company_contracts ON contracts(companyId,state,kind);
CREATE TABLE IF NOT EXISTS terms_versions(
 id INTEGER PRIMARY KEY,contractId INTEGER NOT NULL REFERENCES contracts,version INTEGER NOT NULL,revision INTEGER NOT NULL,terms TEXT NOT NULL,
 state TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,userId INTEGER REFERENCES users,UNIQUE(contractId,revision)
) STRICT;
CREATE TABLE IF NOT EXISTS periods(
 id INTEGER PRIMARY KEY,contractId INTEGER NOT NULL REFERENCES contracts, start TEXT NOT NULL,end TEXT NOT NULL,terms TEXT NOT NULL,documentId INTEGER REFERENCES business_files,
 automatic INTEGER NOT NULL, UNIQUE(contractId,start)
) STRICT;
CREATE TABLE IF NOT EXISTS effects(
 id INTEGER PRIMARY KEY,contractId INTEGER NOT NULL REFERENCES contracts,day TEXT NOT NULL,state TEXT NOT NULL,terms TEXT NOT NULL,details TEXT NOT NULL,revision INTEGER NOT NULL,
 UNIQUE(contractId,revision)
) STRICT;
CREATE INDEX IF NOT EXISTS effect_at ON effects(contractId,day,id);
CREATE TABLE IF NOT EXISTS contract_changes(
 id INTEGER PRIMARY KEY AUTOINCREMENT,contractId INTEGER NOT NULL REFERENCES contracts,kind TEXT NOT NULL,state TEXT NOT NULL,
 baseRevision INTEGER NOT NULL,previous TEXT NOT NULL,terms TEXT NOT NULL,detail TEXT NOT NULL,effective TEXT NOT NULL,
 author INTEGER NOT NULL REFERENCES users,createdAt INTEGER NOT NULL,updatedAt INTEGER NOT NULL,revision INTEGER NOT NULL DEFAULT 1,
 signedOn TEXT NOT NULL DEFAULT '',documentId INTEGER REFERENCES business_files
) STRICT;
CREATE INDEX IF NOT EXISTS changes_states ON contract_changes(contractId,kind,state,effective);
CREATE TABLE IF NOT EXISTS usage_entries(
 id INTEGER PRIMARY KEY,contractId INTEGER NOT NULL REFERENCES contracts,kind TEXT NOT NULL,qty INTEGER NOT NULL,day TEXT NOT NULL,
 serviceId INTEGER REFERENCES catalog,units TEXT NOT NULL DEFAULT '[]',ticketId INTEGER REFERENCES tickets,detail TEXT NOT NULL,userId INTEGER NOT NULL REFERENCES users,createdAt INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS ticket_contracts(
 ticketId INTEGER NOT NULL REFERENCES tickets,contractId INTEGER NOT NULL REFERENCES contracts,serviceId INTEGER REFERENCES catalog,slaMinutes INTEGER NOT NULL,linkedAt INTEGER NOT NULL,PRIMARY KEY(ticketId,contractId)
) STRICT;
CREATE TABLE IF NOT EXISTS notices(
 id INTEGER PRIMARY KEY, contractId INTEGER NOT NULL REFERENCES contracts,topic TEXT NOT NULL,message TEXT NOT NULL,day TEXT NOT NULL,
 public INTEGER NOT NULL DEFAULT 0, UNIQUE(contractId,topic,day)
) STRICT;
CREATE TABLE IF NOT EXISTS job_runs(
 job TEXT NOT NULL,day TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(job,day)
) STRICT;
CREATE TRIGGER IF NOT EXISTS protect_contract BEFORE DELETE ON contracts BEGIN SELECT RAISE(ABORT,'Contrato protegido'); END;
CREATE TRIGGER IF NOT EXISTS protect_formal BEFORE UPDATE OF discarded ON contracts WHEN NEW.discarded=1 AND (OLD.state!='Rascunho' OR OLD.formal!='{}')
BEGIN SELECT RAISE(ABORT,'Apenas rascunhos sem formalização'); END;
-- Uma alteração feita após o processamento diário precisa ser reavaliada ainda no mesmo dia.
CREATE TABLE IF NOT EXISTS routine_queue (id INTEGER PRIMARY KEY CHECK(id=1)) STRICT;
CREATE TRIGGER IF NOT EXISTS dirty_contract AFTER UPDATE OF state,terms,scheduled ON contracts BEGIN
 INSERT OR IGNORE INTO routine_queue VALUES(1);
END;
CREATE TRIGGER IF NOT EXISTS dirty_change AFTER UPDATE OF state ON contract_changes WHEN NEW.state IN ('Aprovado','Assinado','Cancelado','Reprovado') BEGIN
 INSERT OR IGNORE INTO routine_queue VALUES(1);
END;
CREATE TRIGGER IF NOT EXISTS dirty_notice AFTER INSERT ON commercial_settings WHEN NEW.name='notices' BEGIN
 INSERT OR IGNORE INTO routine_queue VALUES(1);
END;
CREATE TRIGGER IF NOT EXISTS dirty_notice_update AFTER UPDATE ON commercial_settings WHEN NEW.name='notices' BEGIN
 INSERT OR IGNORE INTO routine_queue VALUES(1);
END;
CREATE TRIGGER IF NOT EXISTS dirty_customer AFTER UPDATE OF status ON client_details WHEN OLD.status<>NEW.status BEGIN
 INSERT OR IGNORE INTO routine_queue VALUES(1);
END;
