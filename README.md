# Google Drive Actions

## Initial Setup

After you've cloned the repository to your local machine or codespace, you'll need to perform some initial setup steps.

1. :hammer_and_wrench: Install the dependencies

   ```bash
   npm install
   ```

1. :building_construction: Package the TypeScript for distribution

   ```bash
   npm run build
   ```

1. :white_check_mark: Run the unit tests

   ```bash
   npm test
   ```

   The tests live next to the code they cover, as `src/**/*.test.ts`. They use a stand-in for Google Drive, so they need
   no credentials.

   One of them, `src/bundle.test.ts`, runs the built actions in `dist/`. Run `npm run build` first if you have changed
   anything in `src/`.
