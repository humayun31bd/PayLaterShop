const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const dbPath = path.join(__dirname, '..', 'sqlite.db');
const db = new Database(dbPath);

console.log('Merging erp-schema.sql updates into local sqlite.db...');

const columnPatches = [
  {
    table: 'clients',
    column: 'vat_number',
    type: 'TEXT',
    copyFrom: 'vatNumber'
  },
  {
    table: 'tenants',
    column: 'vat_number',
    type: 'TEXT',
    copyFrom: 'vatNumber'
  },
  {
    table: 'invoices',
    column: 'invoice_type_code',
    type: 'TEXT',
    copyFrom: 'invoiceTypeCode'
  },
  {
    table: 'invoices',
    column: 'seller_vat',
    type: 'TEXT',
    copyFrom: 'sellerVat'
  },
  {
    table: 'invoices',
    column: 'buyer_vat',
    type: 'TEXT',
    copyFrom: 'buyerVat'
  },
  {
    table: 'invoices',
    column: 'currency_code',
    type: 'TEXT',
    copyFrom: 'currencyCode'
  },
  {
    table: 'invoices',
    column: 'invoice_hash',
    type: 'TEXT',
    copyFrom: 'invoiceHash'
  },
  {
    table: 'invoices',
    column: 'previous_hash',
    type: 'TEXT',
    copyFrom: 'previousHash'
  }
];

for (const patch of columnPatches) {
  const cols = db.prepare(`PRAGMA table_info("${patch.table}")`).all().map(c => c.name);
  if (!cols.includes(patch.column)) {
    console.log(`Adding column ${patch.column} to table ${patch.table}...`);
    db.exec(`ALTER TABLE "${patch.table}" ADD COLUMN "${patch.column}" ${patch.type};`);
  }
  if (patch.copyFrom && cols.includes(patch.copyFrom)) {
    console.log(`Syncing values from ${patch.copyFrom} to ${patch.column} in ${patch.table}...`);
    db.exec(`UPDATE "${patch.table}" SET "${patch.column}" = "${patch.copyFrom}" WHERE "${patch.column}" IS NULL AND "${patch.copyFrom}" IS NOT NULL;`);
  }
}

// Remove temp compare file if exists
const comparePath = path.join(__dirname, 'compare-db.js');
if (fs.existsSync(comparePath)) {
  fs.unlinkSync(comparePath);
}

console.log('Database merge completed successfully.');
