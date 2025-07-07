# Enable Assortment Filtering

Once the backend `allowed_assortment_id` field is working:

## Step 1: Update the API call
In `FreeIssueModal.tsx`, line ~120, change:
```typescript
fields: ['id', 'name', 'line_ids'], // Temporarily remove 'allowed_assortment_id'
```
to:
```typescript
fields: ['id', 'name', 'line_ids', 'allowed_assortment_id'],
```

## Step 2: Enable the filtering logic
In `FreeIssueModal.tsx`, around line ~145, uncomment the filtering logic:
- Remove the `/*` and `*/` comment blocks
- Remove the temporary console.log message

## Step 3: Re-enable the specific error messages
In `FreeIssueModal.tsx`, around line ~760, revert the error message to be specific about assortments.

## Current Status:
- ✅ Backend model updated with `allowed_assortment_id` field
- ✅ Frontend temporarily disabled to prevent errors
- ⏳ Waiting for Odoo module upgrade
- ⏳ Then re-enable frontend filtering
