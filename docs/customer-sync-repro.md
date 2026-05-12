# Customer sync repro

## Goal
Verify that customer address, location, and shop photo survive weak-signal / reconnect flows and are included in the backend payload.

## Steps
1. Turn on mobile data with very weak signal or enable airplane mode, then disable airplane mode after the record is created.
2. Open the app and log in.
3. Create a new customer with:
   - name
   - phone
   - address code
   - street
   - village
   - city
   - GPS/location
   - shop photo
4. Immediately create an order for that same customer before the connection fully stabilizes.
5. Reconnect / wait for sync.
6. Check the backend customer record and verify that:
   - address fields are present
   - `google_location` is present
   - photo is present
   - the order points to the real customer ID, not a temporary ID

## Expected behavior
- The customer is first saved into the durable local queue.
- The customer payload is retried until Odoo accepts it.
- The order waits for the customer mapping and syncs with the real customer ID.
- No fields are lost when the network is unstable.

## Notes
- The sync code now uses a durable per-customer queue and restores the photo from a dedicated local key before sending.
- Logs include `client_id` so backend logs can be correlated with the app-side create action.
