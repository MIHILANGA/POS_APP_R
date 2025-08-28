/**
 * Debug script to verify journal filtering
 * Run this in your app's debug console or Metro bundler
 */

// You can run these commands in the React Native debug console
console.log(`
🔍 JOURNAL DEBUG COMMANDS:

1. Test journal sync:
   const { JournalService } = require('./src/services/JournalService');
   JournalService.syncAllPaymentData().then(result => console.log('Sync result:', result));

2. Check Odoo journals:
   const { JournalService } = require('./src/services/JournalService');
   JournalService.debugJournalField().then(result => console.log('Odoo journals:', result));

3. Check local journals:
   const { JournalService } = require('./src/services/JournalService');
   JournalService.checkLocalJournals().then(result => console.log('Local journals:', result));

4. Test DirectPaymentService:
   const { DirectPaymentService } = require('./src/services/DirectPaymentService');
   DirectPaymentService.getAvailableJournals().then(journals => 
     console.log('Available journals:', journals.map(j => ({
       id: j.odooId,
       name: j.name,
       isAllowForApp: j.isAllowForApp
     })))
   );

5. Full comparison:
   const { JournalService } = require('./src/services/JournalService');
   Promise.all([
     JournalService.debugJournalField(),
     JournalService.checkLocalJournals()
   ]).then(([odoo, local]) => {
     console.log('COMPARISON:');
     console.log('Odoo allowed journals:', odoo.allowed);
     console.log('Local stored journals:', local.count);
     console.log('Match expected?', odoo.allowed === local.count);
   });
`);
