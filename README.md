This is a new [**React Native**](https://reactnative.dev) project, bootstrapped using [`@react-native-community/cli`](https://github.com/react-native-community/cli).

# Getting Started

> **Note**: Make sure you have completed the [Set Up Your Environment](https://reactnative.dev/docs/set-up-your-environment) guide before proceeding.

## Step 1: Start Metro

First, you will need to run **Metro**, the JavaScript build tool for React Native.

To start the Metro dev server, run the following command from the root of your React Native project:

```sh
# Using npm
npm start

# OR using Yarn
yarn start
```

## Step 2: Build and run your app

With Metro running, open a new terminal window/pane from the root of your React Native project, and use one of the following commands to build and run your Android or iOS app:

### Android

```sh
# Using npm
npm run android

# OR using Yarn
yarn android
```

### iOS

For iOS, remember to install CocoaPods dependencies (this only needs to be run on first clone or after updating native deps).

The first time you create a new project, run the Ruby bundler to install CocoaPods itself:

```sh
bundle install
```

Then, and every time you update your native dependencies, run:

```sh
bundle exec pod install
```

For more information, please visit [CocoaPods Getting Started guide](https://guides.cocoapods.org/using/getting-started.html).

```sh
# Using npm
npm run ios

# OR using Yarn
yarn ios
```

If everything is set up correctly, you should see your new app running in the Android Emulator, iOS Simulator, or your connected device.

This is one way to run your app — you can also build it directly from Android Studio or Xcode.

## Step 3: Modify your app

Now that you have successfully run the app, let's make changes!

Open `App.tsx` in your text editor of choice and make some changes. When you save, your app will automatically update and reflect these changes — this is powered by [Fast Refresh](https://reactnative.dev/docs/fast-refresh).

When you want to forcefully reload, for example to reset the state of your app, you can perform a full reload:

- **Android**: Press the <kbd>R</kbd> key twice or select **"Reload"** from the **Dev Menu**, accessed via <kbd>Ctrl</kbd> + <kbd>M</kbd> (Windows/Linux) or <kbd>Cmd ⌘</kbd> + <kbd>M</kbd> (macOS).
- **iOS**: Press <kbd>R</kbd> in iOS Simulator.

## Congratulations! :tada:

You've successfully run and modified your React Native App. :partying_face:

### Now what?

- If you want to add this new React Native code to an existing application, check out the [Integration guide](https://reactnative.dev/docs/integration-with-existing-apps).
- If you're curious to learn more about React Native, check out the [docs](https://reactnative.dev/docs/getting-started).

# Troubleshooting

If you're having issues getting the above steps to work, see the [Troubleshooting](https://reactnative.dev/docs/troubleshooting) page.

# Learn More

To learn more about React Native, take a look at the following resources:

- [React Native Website](https://reactnative.dev) - learn more about React Native.
- [Getting Started](https://reactnative.dev/docs/environment-setup) - an **overview** of React Native and how setup your environment.
- [Learn the Basics](https://reactnative.dev/docs/getting-started) - a **guided tour** of the React Native **basics**.
- [Blog](https://reactnative.dev/blog) - read the latest official React Native **Blog** posts.
- [`@facebook/react-native`](https://github.com/facebook/react-native) - the Open Source; GitHub **repository** for React Native.



## Odoo side requirements

1. Employee manager required for the user previlage
2. User need to have accounting previlege to create payments otherwise it's not
3. Journals need to allow for the app to perform payments
4. Need to install * phonenumbers * library inside the vps or server

## GitHub-Only APK Update Flow (No Play Store)

This project supports automatic APK release from GitHub tags.

### 1. Add GitHub repository secrets

In your GitHub repo: Settings -> Secrets and variables -> Actions -> New repository secret

- `ANDROID_KEYSTORE_BASE64`: Base64 of your release keystore file
- `ANDROID_KEYSTORE_PASSWORD`: Keystore password
- `ANDROID_KEY_ALIAS`: Key alias
- `ANDROID_KEY_PASSWORD`: Key password

Generate base64 on Windows PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("D:\path\to\your\release.keystore"))
```

Important:
- Use the SAME keystore used by your already-installed client app.
- If signature changes, Android will not install as update (it will ask uninstall first).

### 2. Create and push release tag

Each time you want to send an update:

```bash
git add .
git commit -m "release: v4.1.0"
git push
git tag v4.1.0
git push origin v4.1.0
```

### 3. What happens automatically

GitHub Actions workflow `android-release.yml` will:

1. Install dependencies
2. Build signed release APK
3. Publish APK in GitHub Releases

Your APK will be available in:

- Releases page: `https://github.com/<owner>/<repo>/releases`

### 4. Send update to client

Share the latest release link with the client. They download and install the APK.

If they already have your app installed with the same signing key, Android upgrades the app in-place (data is preserved).

### 5. In-app update check (implemented)

On Dashboard open, the app checks latest GitHub release and shows a top banner if a newer APK is available.

Files:
- `src/config/updateConfig.ts` (GitHub owner/repo)
- `src/services/AppUpdateService.ts` (version check + latest APK URL)
- `src/screens/DashboardScreen.tsx` (top update banner + Update button)

If needed, change repo target in `src/config/updateConfig.ts`:

```ts
export const UPDATE_CONFIG = {
  owner: 'CygnusRND',
  repo: 'Richi-POS-App',
  allowPrerelease: false,
};
```

When user taps `Update`, app opens the latest APK download URL from GitHub Releases.
