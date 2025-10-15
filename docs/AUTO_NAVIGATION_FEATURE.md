# Auto-Navigation Feature

## Overview
The auto-navigation feature automatically detects opened POS sessions and navigates users directly to the ProductScreen when appropriate conditions are met. This eliminates the need for manual session continuation in most scenarios.

## How It Works

### Detection Logic
The auto-navigation runs automatically when the dashboard loads and uses different strategies based on network status:

#### Online Mode
1. **Register Check**: Scans fetched registers for any with `current_session_state === 'opened'`
2. **Data Availability**: Uses `DataAvailabilityService.hasMinimumData()` to verify essential data exists locally
3. **Auto-Navigate**: If both session and data are available

#### Offline Mode
1. **Saved Session Check**: Looks for saved session info in Redux state or AsyncStorage
2. **Data Availability**: Checks if minimum required data exists locally
3. **Auto-Navigate**: If saved session exists and data is available

### Navigation Conditions

#### Online Auto-Navigation
The system will auto-navigate to ProductScreen when:
- ✅ Online connection available AND
- ✅ An opened session is found from server AND
- ✅ Local data is available (products, customers, payment methods, etc.)

#### Offline Auto-Navigation  
The system will auto-navigate to ProductScreen when:
- ❌ No internet connection AND
- ✅ Saved session exists (from Redux or AsyncStorage) AND
- ✅ Local data is available

#### Manual Continue Options
If conditions aren't met for auto-navigation:
- 🔄 Session info is stored in Redux (if found)
- 👤 User can manually click "Continue Selling" to attempt continuation
- ⚠️ System will handle data loading or show appropriate warnings

## Technical Implementation

### File: `src/screens/DashboardScreen.tsx`
- **Location**: useEffect hook near line 780
- **Dependencies**: NetInfo, DataAvailabilityService, Redux store, AsyncStorage
- **Triggers**: Runs after dashboard load when `!loading && !refreshing`

### Key Components
1. **Network Detection**: Uses NetInfo.fetch() to determine online/offline status
2. **Session Storage**: Integrates with Redux sessionInfo and AsyncStorage fallback
3. **Data Validation**: Leverages DataAvailabilityService for minimum data requirements
4. **Navigation**: Uses React Navigation to route to ProductScreen with session context

## User Experience

### Successful Auto-Navigation
- User opens app → Dashboard loads → Automatically navigates to ProductScreen
- Works both online (server session check) and offline (saved session check)
- Seamless continuation of previous work session

### Fallback Scenarios
- No opened session: User sees normal dashboard to start new session
- Session found but no data: User can manually continue (with data loading)
- Offline with session but no data: User gets warning about missing data

## Benefits

1. **Improved UX**: Eliminates extra taps for session continuation
2. **Offline Support**: Works even without internet connection
3. **Smart Detection**: Only navigates when data is actually available
4. **Fallback Friendly**: Gracefully handles edge cases with manual options

## Debugging

Console logs are prefixed with `AUTO-NAVIGATION:` for easy filtering:
- 🔍 Session detection attempts
- ✅ Successful session/data discovery  
- 🚀 Navigation execution
- ⚠️ Fallback scenarios
- ❌ Error conditions

Example log flow:
```
🔍 AUTO-NAVIGATION: Checking for opened session...
🌐 AUTO-NAVIGATION: Network status: { isOnline: false }
📱 AUTO-NAVIGATION: Offline - checking saved session info
✅ AUTO-NAVIGATION: Found saved session in Redux: { sessionId: "123", registerName: "POS-001" }
📊 AUTO-NAVIGATION: Offline status check: { hasSession: true, hasLocalData: true, sessionId: "123" }
🚀 AUTO-NAVIGATION: Offline + Local data available - navigating directly
```