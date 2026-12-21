CREATE TABLE IF NOT EXISTS receivables(
 id INTEGER PRIMARY KEY AUTOINCREMENT,companyId INTEGER NOT NULL REFERENCES companies,contractId INTEGER REFERENCES contracts,
 ticketId INTEGER REFERENCES tickets,serviceId INTEGER REFERENCES catalog,kind TEXT NOT NULL,source TEXT UNIQUE,units TEXT NOT NULL DEFAULT '[]',
 description TEXT NOT NULL,competence TEXT NOT NULL,issued TEXT NOT NULL,due TEXT NOT NULL,
 original INTEGER NOT NULL CHECK(original>0),discount INTEGER NOT NULL CHECK(discount>=0),addition INTEGER NOT NULL CHECK(addition>=0),
 method TEXT NOT NULL,notes TEXT NOT NULL,cancelled INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1,createdAt INTEGER NOT NULL,
 createdBy INTEGER REFERENCES users,CHECK(original+addition>=discount)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS unique_contract_cycle ON receivables(contractId,competence) WHERE kind='Recorrente';
CREATE INDEX IF NOT EXISTS due_by_client ON receivables(companyId,due);
CREATE TABLE IF NOT EXISTS receipts(
 id INTEGER PRIMARY KEY AUTOINCREMENT,receivableId INTEGER NOT NULL REFERENCES receivables,day TEXT NOT NULL,
 cents INTEGER NOT NULL CHECK(cents>0),method TEXT NOT NULL,notes TEXT NOT NULL,userId INTEGER NOT NULL REFERENCES users,
 at INTEGER NOT NULL,reversedAt INTEGER,reversedBy INTEGER REFERENCES users,reason TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX IF NOT EXISTS receipts_due ON receipts(receivableId);
CREATE TABLE IF NOT EXISTS financial_discounts(
 id INTEGER PRIMARY KEY,receivableId INTEGER NOT NULL REFERENCES receivables,cents INTEGER NOT NULL,status TEXT NOT NULL,
 reason TEXT NOT NULL,userId INTEGER NOT NULL REFERENCES users,at INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS one_open_discount ON financial_discounts(receivableId) WHERE status='Pendente';
CREATE TABLE IF NOT EXISTS movements(
 id INTEGER PRIMARY KEY,receivableId INTEGER NOT NULL REFERENCES receivables,receiptId INTEGER REFERENCES receipts,
 at INTEGER NOT NULL,userId INTEGER REFERENCES users,event TEXT NOT NULL,cents INTEGER NOT NULL,detail TEXT NOT NULL
) STRICT;
