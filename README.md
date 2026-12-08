# Knowledge Announcement

This React app stores announcements and knowledge entries in Cloud Firestore.

## Connect Firebase

1. In the [Firebase Console](https://console.firebase.google.com/), open the `knowledge-announcement` project.
2. Confirm the Firebase web-app configuration in `src/pages/firebase/firebase.js` matches that project.
3. In Firebase Console, open **Build > Firestore Database**, create a database, and choose a location.
4. Start the app with `npm start`. The app creates the `announcements` and `knowledge` collections when the first entry is added.

## WALASTIK AI documents and search

The Knowledge panel uses Firebase Authentication and Firestore for administrator access and document records. Document files and their private search index use Supabase Storage and the `walastik-rag` Edge Function. The function extracts PDF, TXT, Markdown, and CSV text, creates Gemini embeddings, and answers questions with document citations; it uses Google Search for general questions. Uploads are limited to 50 MiB, extracted text to 750,000 characters, and each document to 500 chunks.

## Configure and deploy document services

1. Confirm the Firebase project configuration in `src/pages/firebase/firebase.js` and set `FIREBASE_PROJECT_ID` in the Supabase project's Edge Function secrets.
2. Set `GEMINI_API_KEY` in the Supabase project's Edge Function secrets. Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to its Edge Functions.
3. For administrator account deletion, create a dedicated Google service account for the Firebase project. Grant it Firebase Authentication Admin and Cloud Datastore User roles on the project. Store the full service-account JSON as the `FIREBASE_SERVICE_ACCOUNT_JSON` secret in Supabase Edge Function secrets. Never put this private key in frontend variables, source control, or Vercel.
4. Configure the frontend build environment (including any GitHub-connected deployment) with `REACT_APP_SUPABASE_URL` and the project's public `REACT_APP_SUPABASE_ANON_KEY`. Do not put the Supabase service-role key in the frontend.
5. Link this folder to the Supabase project and deploy the checked-in migration and Edge Functions:

   ```powershell
   supabase link --project-ref ceeubxsyqvabxfdfxzom
   supabase db push
   supabase functions deploy walastik-rag
   supabase functions deploy delete-user-account
   ```

The migration creates the private `walastik-documents` bucket and the document search index. The frontend sends Firebase ID tokens to the Edge Functions. They verify the token and check the administrator's Firestore profile server-side before signing uploads, indexing, deleting documents, answering questions, or deleting a user account. After setting secrets and frontend environment variables, deploy the functions and rebuild/redeploy the site. Sign in as an administrator to test these features.

## Deploy the website to Vercel

Import this repository into Vercel with this folder as the project root. `vercel.json` configures the Create React App build output and routes client-side pages back to `index.html`. Add `REACT_APP_SUPABASE_URL` and `REACT_APP_SUPABASE_ANON_KEY` to the Vercel environment for each deployment target you use (Production, Preview, and Development), then redeploy. The Firebase web-app configuration is in `src/pages/firebase/firebase.js`; add the Vercel domain to Firebase Authentication's authorized domains.

Vercel deploys the frontend only. Account deletion runs in the Supabase `delete-user-account` Edge Function, so deploy it separately with the Supabase CLI after configuring its Firebase service-account secret.

## Available Scripts

This project was bootstrapped with [Create React App](https://github.com/facebook/create-react-app).

## Available Scripts

In the project directory, you can run:

### `npm start`

Runs the app in the development mode.\
Open [http://localhost:3000](http://localhost:3000) to view it in your browser.

The page will reload when you make changes.\
You may also see any lint errors in the console.

### `npm test`

Launches the test runner in the interactive watch mode.\
See the section about [running tests](https://facebook.github.io/create-react-app/docs/running-tests) for more information.

### `npm run build`

Builds the app for production to the `build` folder.\
It correctly bundles React in production mode and optimizes the build for the best performance.

The build is minified and the filenames include the hashes.\
Your app is ready to be deployed!

See the section about [deployment](https://facebook.github.io/create-react-app/docs/deployment) for more information.

### `npm run eject`

**Note: this is a one-way operation. Once you `eject`, you can't go back!**

If you aren't satisfied with the build tool and configuration choices, you can `eject` at any time. This command will remove the single build dependency from your project.

Instead, it will copy all the configuration files and the transitive dependencies (webpack, Babel, ESLint, etc) right into your project so you have full control over them. All of the commands except `eject` will still work, but they will point to the copied scripts so you can tweak them. At this point you're on your own.

You don't have to ever use `eject`. The curated feature set is suitable for small and middle deployments, and you shouldn't feel obligated to use this feature. However we understand that this tool wouldn't be useful if you couldn't customize it when you are ready for it.

## Learn More

You can learn more in the [Create React App documentation](https://facebook.github.io/create-react-app/docs/getting-started).

To learn React, check out the [React documentation](https://reactjs.org/).

### Code Splitting

This section has moved here: [https://facebook.github.io/create-react-app/docs/code-splitting](https://facebook.github.io/create-react-app/docs/code-splitting)

### Analyzing the Bundle Size

This section has moved here: [https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size](https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size)

### Making a Progressive Web App

This section has moved here: [https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app](https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app)

### Advanced Configuration

This section has moved here: [https://facebook.github.io/create-react-app/docs/advanced-configuration](https://facebook.github.io/create-react-app/docs/advanced-configuration)

### Deployment

This section has moved here: [https://facebook.github.io/create-react-app/docs/deployment](https://facebook.github.io/create-react-app/docs/deployment)

### `npm run build` fails to minify

This section has moved here: [https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify](https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify)
